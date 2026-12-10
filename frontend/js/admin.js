const API_BASE = window.location.protocol === "file:" ? "http://localhost:4000" : window.location.origin;

let authToken = localStorage.getItem("bus-tracker-admin-token") || null;
let adminName = localStorage.getItem("bus-tracker-admin-name") || null;
let overviewTimer = null;

const authCard = document.getElementById("authCard");
const dashboard = document.getElementById("dashboard");
const authError = document.getElementById("authError");
const statusEl = document.getElementById("connectionStatus");

document.getElementById("loginBtn").addEventListener("click", async () => {
  const username = document.getElementById("loginUsername").value.trim();
  const password = document.getElementById("loginPassword").value;
  authError.textContent = "";

  try {
    const res = await fetch(`${API_BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (!res.ok) { authError.textContent = data.error || "Login failed."; return; }
    if (data.role !== "admin") { authError.textContent = "This account does not have admin access."; return; }

    authToken = data.token;
    adminName = data.fullName;
    localStorage.setItem("bus-tracker-admin-token", authToken);
    localStorage.setItem("bus-tracker-admin-name", adminName);
    showDashboard();
  } catch (err) {
    authError.textContent = "Could not reach the server. Is it running?";
  }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  try {
    await fetch(`${API_BASE}/api/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${authToken}` } });
  } catch {}
  authToken = null;
  localStorage.removeItem("bus-tracker-admin-token");
  localStorage.removeItem("bus-tracker-admin-name");
  if (overviewTimer) { clearInterval(overviewTimer); overviewTimer = null; }
  dashboard.style.display = "none";
  authCard.style.display = "block";
  statusEl.textContent = "Idle";
  statusEl.classList.remove("connected");
});

function showDashboard() {
  authCard.style.display = "none";
  dashboard.style.display = "block";
  document.getElementById("sessionName").textContent = adminName || "Admin";
  fetchOverview();
  if (overviewTimer) clearInterval(overviewTimer);
  overviewTimer = setInterval(fetchOverview, 5000);
}

function occupancyPill(level) {
  const lvl = ["low", "medium", "high"].includes(level) ? level : "low";
  const labelMap = { low: "Low", medium: "Medium", high: "Full" };
  return `<span class="occupancy-pill occupancy-${lvl}">${labelMap[lvl]}</span>`;
}

function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

async function fetchOverview() {
  try {
    const res = await fetch(`${API_BASE}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (res.status === 401 || res.status === 403) {
      authToken = null;
      adminName = null;
      localStorage.removeItem("bus-tracker-admin-token");
      localStorage.removeItem("bus-tracker-admin-name");
      if (overviewTimer) { clearInterval(overviewTimer); overviewTimer = null; }
      dashboard.style.display = "none";
      authCard.style.display = "block";
      authError.textContent = "Session expired. Please log in again.";
      statusEl.textContent = "Idle";
      statusEl.classList.remove("connected");
      return;
    }
    const data = await res.json();
    statusEl.textContent = "Live";
    statusEl.classList.add("connected");
    renderOverview(data);
  } catch (err) {
    statusEl.textContent = "Connection error";
    statusEl.classList.remove("connected");
  }
}

function renderOverview(data) {
  document.getElementById("statActiveBuses").textContent = data.health.activeBuses;
  document.getElementById("statConnectedClients").textContent = data.health.connectedClients;
  document.getElementById("statUptime").textContent = formatUptime(data.health.uptimeSeconds);
  document.getElementById("statTotalDrivers").textContent = data.drivers.length;

  document.querySelector("#busTable tbody").innerHTML =
    data.buses.length === 0
      ? `<tr><td colspan="6" class="muted">No buses live right now.</td></tr>`
      : data.buses
          .map((b) => {
            const routeName = data.routes.find((r) => r.id === b.routeId)?.name || b.routeId || "-";
            const time = new Date(b.lastUpdate).toLocaleTimeString();
            return `<tr><td><strong>${escapeHtml(b.busId)}</strong></td><td>${escapeHtml(b.driverName)}</td><td>${escapeHtml(routeName)}</td><td>${escapeHtml(b.speedKmph)} km/h</td><td>${occupancyPill(b.occupancy)}</td><td>${escapeHtml(time)}</td></tr>`;
          })
          .join("");

  document.querySelector("#routeTable tbody").innerHTML = data.routes
    .map((r) => `<tr><td>${escapeHtml(r.name)}</td><td>${escapeHtml(r.stopCount)}</td></tr>`)
    .join("");

  document.querySelector("#driverTable tbody").innerHTML = data.drivers
    .map((d) => {
      const joined = new Date(d.createdAt).toLocaleDateString();
      return `<tr><td>${escapeHtml(d.fullName)}</td><td>${escapeHtml(d.username)}</td><td>${escapeHtml(d.role)}</td><td>${escapeHtml(joined)}</td></tr>`;
    })
    .join("");

  document.querySelector("#handoffTable tbody").innerHTML =
    data.handoffs.length === 0
      ? `<tr><td colspan="4" class="muted">No handoffs yet.</td></tr>`
      : data.handoffs
          .map((h) => `<tr><td>${escapeHtml(h.busId)}</td><td>${escapeHtml(h.fromDriver)}</td><td>${escapeHtml(h.toDriver)}</td><td>${escapeHtml(new Date(h.time).toLocaleString())}</td></tr>`)
          .join("");

  document.querySelector("#tripTable tbody").innerHTML =
    data.trips.length === 0
      ? `<tr><td colspan="6" class="muted">No trips recorded yet.</td></tr>`
      : data.trips
          .map((t) => {
            const routeName = data.routes.find((r) => r.id === t.routeId)?.name || t.routeId || "-";
            const started = new Date(t.startTime).toLocaleString();
            const ended = t.endTime ? escapeHtml(new Date(t.endTime).toLocaleString()) : "<em>In progress</em>";
            return `<tr><td>${escapeHtml(t.busId)}</td><td>${escapeHtml(t.driverUsername)}</td><td>${escapeHtml(routeName)}</td><td>${escapeHtml(started)}</td><td>${ended}</td><td>${escapeHtml(t.distanceKm)} km</td></tr>`;
          })
          .join("");
}

if (authToken && adminName) {
  showDashboard();
}
