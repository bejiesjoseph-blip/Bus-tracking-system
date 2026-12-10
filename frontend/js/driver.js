// Pages opened straight from disk (file://) have no usable origin, so fall
// back to the default backend address in that case.
const API_BASE = window.location.protocol === "file:" ? "http://localhost:4000" : window.location.origin;

// ============ AUTH STATE ============
let authToken = localStorage.getItem("bus-tracker-token") || null;
let sessionInfo = null; // { username, fullName, role }

const authCard = document.getElementById("authCard");
const tripSection = document.getElementById("tripSection");
const authError = document.getElementById("authError");

document.getElementById("tabLogin").addEventListener("click", () => switchAuthTab("login"));
document.getElementById("tabRegister").addEventListener("click", () => switchAuthTab("register"));

function switchAuthTab(tab) {
  document.getElementById("tabLogin").classList.toggle("active", tab === "login");
  document.getElementById("tabRegister").classList.toggle("active", tab === "register");
  document.getElementById("loginForm").style.display = tab === "login" ? "block" : "none";
  document.getElementById("registerForm").style.display = tab === "register" ? "block" : "none";
  authError.textContent = "";
  authError.style.color = "";
}

document.getElementById("loginBtn").addEventListener("click", async () => {
  const username = document.getElementById("loginUsername").value.trim();
  const password = document.getElementById("loginPassword").value;
  authError.textContent = "";
  authError.style.color = "";

  try {
    const res = await fetch(`${API_BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (!res.ok) { authError.textContent = data.error || "Login failed."; return; }

    authToken = data.token;
    localStorage.setItem("bus-tracker-token", authToken);
    sessionInfo = { username: data.username, fullName: data.fullName, role: data.role };
    onAuthenticated();
  } catch (err) {
    authError.textContent = "Could not reach the server. Is it running?";
  }
});

document.getElementById("registerBtn").addEventListener("click", async () => {
  const fullName = document.getElementById("regFullName").value.trim();
  const username = document.getElementById("regUsername").value.trim();
  const password = document.getElementById("regPassword").value;
  authError.textContent = "";

  try {
    const res = await fetch(`${API_BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, fullName })
    });
    const data = await res.json();
    if (!res.ok) { authError.textContent = data.error || "Registration failed."; return; }

    authError.style.color = "var(--success)";
    authError.textContent = "Account created! Please log in above.";
    switchAuthTab("login");
    document.getElementById("loginUsername").value = username;
  } catch (err) {
    authError.textContent = "Could not reach the server. Is it running?";
  }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  // Let the end-trip request finish before the logout call invalidates the token.
  await stopSharing();
  stopWatching();
  try {
    await fetch(`${API_BASE}/api/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${authToken}` }
    });
  } catch {}
  authToken = null;
  sessionInfo = null;
  localStorage.removeItem("bus-tracker-token");
  localStorage.removeItem("bus-tracker-name");
  localStorage.removeItem("bus-tracker-role");
  localStorage.removeItem("bus-tracker-username");
  tripSection.style.display = "none";
  authCard.style.display = "block";
});

function onAuthenticated() {
  authCard.style.display = "none";
  tripSection.style.display = "block";
  document.getElementById("sessionName").textContent = sessionInfo.fullName || sessionInfo.username;
  document.getElementById("sessionRole").textContent = sessionInfo.role;
  loadRoutes();
}

// Try to resume a session from a saved token (skip re-login on page refresh)
async function tryResumeSession() {
  if (!authToken) return;
  try {
    const res = await fetch(`${API_BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (!res.ok) throw new Error("stale token");
    const me = await res.json();
    sessionInfo = { username: me.username, fullName: me.fullName, role: me.role };
    onAuthenticated();
  } catch {
    // Token no longer valid (e.g. server restarted) — clear it and show login.
    authToken = null;
    localStorage.removeItem("bus-tracker-token");
    localStorage.removeItem("bus-tracker-name");
    localStorage.removeItem("bus-tracker-role");
    localStorage.removeItem("bus-tracker-username");
  }
}

// Persist session display info alongside the token for resume-on-refresh
const originalOnAuth = onAuthenticated;
onAuthenticated = function () {
  localStorage.setItem("bus-tracker-name", sessionInfo.fullName || "");
  localStorage.setItem("bus-tracker-role", sessionInfo.role || "");
  localStorage.setItem("bus-tracker-username", sessionInfo.username || "");
  originalOnAuth();
};

tryResumeSession();

// ============ TRIP STATE ============
let watchId = null;
let currentBusId = null;
let currentOccupancy = "low";
let tripStartTime = null;
let tripTimerInterval = null;
let totalDistanceKm = 0;
let lastCoords = null;
let lastPosition = null; // for the keep-alive heartbeat while sharing
let heartbeatInterval = null;
let isSharing = false;

// Auto-detect state machine
let recentSpeeds = []; // last few speed readings, for smoothing
let stationarySince = null;
const AUTO_START_SPEED_KMPH = 5;
const AUTO_STOP_SPEED_KMPH = 2;
const AUTO_STOP_AFTER_MS = 3 * 60 * 1000; // 3 minutes stationary -> auto end trip
const HEARTBEAT_MS = 20 * 1000; // re-send last position so a stopped bus stays "live"

const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const statusEl = document.getElementById("connectionStatus");
const locationEl = document.getElementById("currentLocation");
const logEl = document.getElementById("log");
const routeSelect = document.getElementById("routeSelect");
const autoDetectToggle = document.getElementById("autoDetectToggle");

function log(message) {
  const time = new Date().toLocaleTimeString();
  logEl.innerHTML = `[${time}] ${escapeHtml(message)}<br/>` + logEl.innerHTML;
}

function distanceKm(a, b) {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const lat1 = (a[0] * Math.PI) / 180;
  const lat2 = (b[0] * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(h));
}

// ---- Occupancy selector ----
document.querySelectorAll(".occ-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".occ-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentOccupancy = btn.dataset.value;
    log(`Occupancy set to ${currentOccupancy}`);
  });
});

// ---- Load routes into dropdown ----
async function loadRoutes() {
  try {
    const res = await fetch(`${API_BASE}/api/routes`);
    const routes = await res.json();
    routeSelect.innerHTML = "";
    routes.forEach((route) => {
      const opt = document.createElement("option");
      opt.value = route.id;
      opt.textContent = route.name;
      routeSelect.appendChild(opt);
    });
  } catch (err) {
    log("Could not load routes from server. Is the backend running?");
  }
}

// ---- Trip timer ----
function formatDuration(ms) {
  const totalSec = Math.floor(ms / 1000);
  const min = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const sec = String(totalSec % 60).padStart(2, "0");
  return `${min}:${sec}`;
}

function startTripTimer() {
  tripStartTime = Date.now();
  tripTimerInterval = setInterval(() => {
    document.getElementById("tripTime").textContent = formatDuration(Date.now() - tripStartTime);
  }, 1000);
}

function stopTripTimer() {
  clearInterval(tripTimerInterval);
  tripTimerInterval = null;
}

// ---- Send location to backend (authenticated) ----
async function sendLocation(lat, lng, speedKmph, heading) {
  const routeId = routeSelect.value;
  try {
    const res = await fetch(`${API_BASE}/api/buses/${currentBusId}/location`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ routeId, lat, lng, speedKmph, heading, occupancy: currentOccupancy })
    });
    if (res.status === 401) {
      log("Session expired. Please log in again.");
      stopSharing();
      return;
    }
    if (!res.ok) throw new Error(`Server responded ${res.status}`);
    statusEl.textContent = "Live";
    statusEl.classList.add("connected");
  } catch (err) {
    statusEl.textContent = "Error sending location";
    statusEl.classList.remove("connected");
    log(`Failed to send location: ${err.message}`);
  }
}

function handlePosition(position) {
  const { latitude, longitude, speed, heading } = position.coords;
  const speedKmph = speed ? Math.round(speed * 3.6) : 0;

  recentSpeeds.push(speedKmph);
  if (recentSpeeds.length > 3) recentSpeeds.shift();
  const smoothedSpeed = recentSpeeds.reduce((a, b) => a + b, 0) / recentSpeeds.length;

  document.getElementById("tripSpeed").textContent = `${speedKmph} km/h`;
  locationEl.textContent = `Lat: ${latitude.toFixed(5)}, Lng: ${longitude.toFixed(5)}`;

  if (autoDetectToggle.checked) {
    if (!isSharing && smoothedSpeed >= AUTO_START_SPEED_KMPH) {
      log("Movement detected — auto-starting trip.");
      beginSharing();
    } else if (isSharing && smoothedSpeed <= AUTO_STOP_SPEED_KMPH) {
      if (!stationarySince) stationarySince = Date.now();
      else if (Date.now() - stationarySince > AUTO_STOP_AFTER_MS) {
        log("Stationary for a while — auto-ending trip.");
        stopSharing();
        return;
      }
    } else {
      stationarySince = null;
    }
  }

  if (!isSharing) return;

  if (lastCoords) {
    totalDistanceKm += distanceKm(lastCoords, [latitude, longitude]);
    document.getElementById("tripDistance").textContent = `${totalDistanceKm.toFixed(1)} km`;
  }
  lastCoords = [latitude, longitude];
  lastPosition = { lat: latitude, lng: longitude, speedKmph, heading: heading || 0 };

  log(`Location sent: ${latitude.toFixed(5)}, ${longitude.toFixed(5)} (${speedKmph} km/h)`);
  sendLocation(latitude, longitude, speedKmph, heading || 0);
}

function handleError(err) {
  log(`Geolocation error: ${err.message}`);
  statusEl.textContent = "Location error";
  statusEl.classList.remove("connected");
}

// ---- Geolocation watch runs continuously once a Bus ID is set, so auto-detect can work ----
function ensureWatching() {
  if (watchId !== null) return;
  if (!navigator.geolocation) { alert("Geolocation is not supported in this browser."); return; }
  watchId = navigator.geolocation.watchPosition(handlePosition, handleError, {
    enableHighAccuracy: true, maximumAge: 5000, timeout: 15000
  });
}

function beginSharing() {
  if (isSharing) return;
  if (!currentBusId) {
    log("Enter a Bus ID before sharing your location.");
    return;
  }
  isSharing = true;
  totalDistanceKm = 0;
  lastCoords = null;
  lastPosition = null;
  stationarySince = null;
  recentSpeeds = [];
  document.getElementById("tripDistance").textContent = "0.0 km";
  startTripTimer();
  startBtn.disabled = true;
  stopBtn.disabled = false;
  document.getElementById("busId").disabled = true;
  routeSelect.disabled = true;

  clearInterval(heartbeatInterval);
  heartbeatInterval = setInterval(() => {
    if (!isSharing || !lastPosition) return;
    sendLocation(lastPosition.lat, lastPosition.lng, lastPosition.speedKmph, lastPosition.heading);
  }, HEARTBEAT_MS);

  log(`Started sharing location for bus ${currentBusId}`);
}

// Stop the underlying GPS watch entirely (used on logout). Called separately
// from stopSharing so that auto-detect can keep listening after a trip ends.
function stopWatching() {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }
  recentSpeeds = [];
  stationarySince = null;
}

function stopSharing() {
  if (!isSharing && watchId === null) return Promise.resolve();

  let endTripPromise = Promise.resolve();
  if (isSharing && currentBusId) {
    endTripPromise = fetch(`${API_BASE}/api/buses/${currentBusId}/end-trip`, {
      method: "POST",
      headers: { Authorization: `Bearer ${authToken}` }
    }).catch(() => {});
    log(`Stopped sharing location for bus ${currentBusId}. Total distance: ${totalDistanceKm.toFixed(1)} km`);
  }

  isSharing = false;
  lastPosition = null;
  clearInterval(heartbeatInterval);
  heartbeatInterval = null;
  stopTripTimer();
  startBtn.disabled = false;
  stopBtn.disabled = true;
  document.getElementById("busId").disabled = false;
  routeSelect.disabled = false;
  statusEl.textContent = "Idle";
  statusEl.classList.remove("connected");
  locationEl.textContent = "Not sharing yet.";
  return endTripPromise;
}

startBtn.addEventListener("click", () => {
  const busId = document.getElementById("busId").value.trim();
  if (!busId) { alert("Please enter a Bus ID."); return; }
  currentBusId = busId;
  ensureWatching();
  beginSharing();
});

stopBtn.addEventListener("click", () => stopSharing());

// Pressing Enter in any login/register field submits that form.
["loginUsername", "loginPassword"].forEach((id) => {
  document.getElementById(id).addEventListener("keydown", (e) => {
    if (e.key === "Enter") document.getElementById("loginBtn").click();
  });
});
["regFullName", "regUsername", "regPassword"].forEach((id) => {
  document.getElementById(id).addEventListener("keydown", (e) => {
    if (e.key === "Enter") document.getElementById("registerBtn").click();
  });
});

// Start watching position as soon as a bus ID is present, so auto-detect
// can kick in even before the driver taps Start (when auto-detect is on).
document.getElementById("busId").addEventListener("change", (e) => {
  currentBusId = e.target.value.trim();
  if (currentBusId && autoDetectToggle.checked) ensureWatching();
});
