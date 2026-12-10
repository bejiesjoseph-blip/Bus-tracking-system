// ============ CONFIG ============
// Pages opened straight from disk (file://) have the origin "null", so fall
// back to the default backend address in that case.
const API_BASE = window.location.protocol === "file:" ? "http://localhost:4000" : window.location.origin;
const ANIMATION_MS = 1800;

// ============ STATE ============
let routes = [];
let allStops = [];
let busMarkers = {};
let busAnimState = {};
let routeLayers = {};
let busLastData = {};
let selectedRouteId = "all";
let selectedStop = null;
let notifiedBuses = new Set();

// ============ MAP SETUP ============
const map = L.map("map").setView([13.0, 79.95], 10);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors"
}).addTo(map);

function makeBusIcon() {
  const busSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/>' +
    '<path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/>' +
    '<circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/></svg>';
  return L.divIcon({
    className: "bus-div-icon",
    html: `<span class="bus-marker">${busSvg}</span>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -14]
  });
}

// ============ UTILS ============
function distanceKm(a, b) {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const lat1 = (a[0] * Math.PI) / 180;
  const lat2 = (b[0] * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(h));
}

function estimateEtaMinutes(bus, stop) {
  const d = distanceKm([bus.lat, bus.lng], [stop.lat, stop.lng]);
  const speed = bus.speedKmph && bus.speedKmph > 3 ? bus.speedKmph : 20;
  return { distanceKm: d, minutes: (d / speed) * 60 };
}

function toast(message, ms = 3000) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), ms);
}

function occupancyPill(level) {
  const lvl = ["low", "medium", "high"].includes(level) ? level : "low";
  const labelMap = { low: "Low", medium: "Medium", high: "Full" };
  return `<span class="occupancy-pill occupancy-${lvl}">${labelMap[lvl]}</span>`;
}

// Add minutes (e.g. 12) to a "HH:MM" time string, return "HH:MM"
function addMinutesToTime(hhmm, minutesToAdd) {
  const [h, m] = hhmm.split(":").map(Number);
  const total = h * 60 + m + minutesToAdd;
  const wrapped = ((total % 1440) + 1440) % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, "0");
  const mm = String(wrapped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

// ============ LOAD ROUTES ============
async function loadRoutes() {
  let res;
  try {
    res = await fetch(`${API_BASE}/api/routes`);
    if (!res.ok) throw new Error(`Server responded ${res.status}`);
    routes = await res.json();
  } catch (err) {
    console.error("Could not load routes:", err);
    toast("Could not load routes. Is the backend running?");
    return;
  }

  const select = document.getElementById("routeSelect");
  document.getElementById("statRouteCount").textContent = routes.length;

  routes.forEach((route) => {
    const opt = document.createElement("option");
    opt.value = route.id;
    opt.textContent = route.name;
    select.appendChild(opt);

    const line = L.polyline(route.path, { color: route.color, weight: 4, opacity: 0.65 }).addTo(map);
    const stopMarkers = route.stops.map((stop) => {
      allStops.push({ ...stop, routeId: route.id, routeName: route.name, routeColor: route.color });
      return L.circleMarker([stop.lat, stop.lng], {
        radius: 6, color: route.color, fillColor: "#fff", fillOpacity: 1, weight: 2
      }).bindPopup(`<strong>${escapeHtml(stop.name)}</strong><br/>Stop on ${escapeHtml(route.name)}`)
        .on("click", () => selectStop(stop, route));
    });
    routeLayers[route.id] = L.layerGroup([line, ...stopMarkers]).addTo(map);
  });

  select.addEventListener("change", (e) => {
    selectedRouteId = e.target.value;
    applyRouteFilter();
    renderSchedulePanel();
  });
}

function applyRouteFilter() {
  Object.entries(routeLayers).forEach(([routeId, layer]) => {
    if (selectedRouteId === "all" || routeId === selectedRouteId) map.addLayer(layer);
    else map.removeLayer(layer);
  });
  Object.values(busMarkers).forEach((m) => {
    const matches = selectedRouteId === "all" || m._routeId === selectedRouteId;
    if (matches) { if (!map.hasLayer(m)) m.addTo(map); }
    else map.removeLayer(m);
  });
  renderBusList();
}

// ============ SCHEDULE FALLBACK (when no live bus on selected route) ============
function renderSchedulePanel() {
  const panel = document.getElementById("schedulePanel");
  if (selectedRouteId === "all") { panel.innerHTML = ""; return; }

  const route = routes.find((r) => r.id === selectedRouteId);
  if (!route) { panel.innerHTML = ""; return; }

  const hasLiveBus = Object.values(busLastData).some((b) => b.routeId === selectedRouteId);
  if (hasLiveBus) { panel.innerHTML = ""; return; }

  const rows = route.scheduleTimes
    .map((departureTime) => {
      const stopCells = route.stops
        .map((s) => `<td>${addMinutesToTime(departureTime, s.offsetMinutes)}</td>`)
        .join("");
      return `<tr><td><strong>${escapeHtml(departureTime)}</strong></td>${stopCells}</tr>`;
    })
    .join("");

  const headerCells = route.stops.map((s) => `<th>${escapeHtml(s.name)}</th>`).join("");

  panel.innerHTML = `
    <div class="nearest-panel">
      <strong data-i18n="scheduleTitle">Scheduled Departure Times</strong>
      <p class="muted" data-i18n="noLiveBusSchedule">No live bus on this route right now — here's the timetable:</p>
      <div style="overflow-x:auto;">
        <table class="schedule-table">
          <thead><tr><th>Departs</th>${headerCells}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
  if (typeof applyLanguage === "function") {
    applyLanguage(localStorage.getItem("bus-tracker-lang") || "en");
  }
}

// ============ STOP SEARCH & SELECTION ============
function selectStop(stop, route) {
  selectedStop = { ...stop, routeId: route.id, routeName: route.name };
  document.getElementById("stopSearch").value = `${stop.name} (${route.name})`;
  map.flyTo([stop.lat, stop.lng], 14, { duration: 0.6 });
  notifiedBuses.clear();
  renderNearestPanel();
  renderBusList();

  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission();
  }
}

document.getElementById("stopSearch").addEventListener("input", (e) => {
  const q = e.target.value.trim().toLowerCase();
  const existing = document.getElementById("searchResults");
  if (existing) existing.remove();
  if (!q) return;

  const matches = allStops.filter((s) => s.name.toLowerCase().includes(q)).slice(0, 6);
  if (matches.length === 0) return;

  const box = document.createElement("div");
  box.id = "searchResults";
  box.style.cssText = "background:var(--card-bg);border:1px solid var(--border);border-radius:10px;margin-top:6px;overflow:hidden;box-shadow:var(--shadow);";
  matches.forEach((stop) => {
    const item = document.createElement("div");
    item.textContent = `${stop.name} — ${stop.routeName}`;
    item.style.cssText = "padding:10px 14px;cursor:pointer;border-bottom:1px solid var(--border);font-size:0.9rem;";
    item.addEventListener("click", () => {
      const route = routes.find((r) => r.id === stop.routeId);
      selectStop(stop, route);
      box.remove();
    });
    box.appendChild(item);
  });
  e.target.closest(".controls-row").after(box);
});

function renderNearestPanel() {
  const panel = document.getElementById("nearestPanel");
  if (!selectedStop) { panel.innerHTML = ""; return; }

  const busesOnRoute = Object.values(busLastData).filter((b) => b.routeId === selectedStop.routeId);
  if (busesOnRoute.length === 0) {
    panel.innerHTML = `<div class="nearest-panel">${rbtIcon("map-pin")} Watching <strong>${escapeHtml(selectedStop.name)}</strong> — no buses on ${escapeHtml(selectedStop.routeName)} are online right now.</div>`;
    return;
  }

  const withEta = busesOnRoute.map((bus) => ({ bus, ...estimateEtaMinutes(bus, selectedStop) })).sort((a, b) => a.minutes - b.minutes);
  const closest = withEta[0];
  panel.innerHTML = `
    <div class="nearest-panel">
      ${rbtIcon("map-pin")} Watching <strong>${escapeHtml(selectedStop.name)}</strong><br/>
      Closest bus: <strong>${escapeHtml(closest.bus.busId)}</strong> — 
      <span class="eta-pill">~${Math.max(1, Math.round(closest.minutes))} min</span>
      (${closest.distanceKm.toFixed(1)} km away)
    </div>
  `;

  if (closest.minutes <= 1.5 && !notifiedBuses.has(closest.bus.busId)) {
    notifiedBuses.add(closest.bus.busId);
    toast(`${closest.bus.busId} is arriving at ${selectedStop.name} soon!`);
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("Bus arriving soon", {
        body: `${closest.bus.busId} is about ${Math.round(closest.minutes)} min from ${selectedStop.name}`
      });
    }
  }
}

// ============ BUS MARKERS ============
function animateMarker(busId) {
  const state = busAnimState[busId];
  const marker = busMarkers[busId];
  if (!state || !marker) return;

  const elapsed = performance.now() - state.startTime;
  const t = Math.min(1, elapsed / ANIMATION_MS);
  const lat = state.from[0] + (state.to[0] - state.from[0]) * t;
  const lng = state.from[1] + (state.to[1] - state.from[1]) * t;
  marker.setLatLng([lat, lng]);

  if (t < 1) requestAnimationFrame(() => animateMarker(busId));
}

function upsertBusMarker(bus) {
  const routeName = routes.find((r) => r.id === bus.routeId)?.name || bus.routeId || "Unknown route";

  if (busMarkers[bus.busId]) {
    const marker = busMarkers[bus.busId];
    const currentPos = marker.getLatLng();
    busAnimState[bus.busId] = { from: [currentPos.lat, currentPos.lng], to: [bus.lat, bus.lng], startTime: performance.now() };
    marker.setIcon(makeBusIcon(bus.heading));
    marker._routeId = bus.routeId;
    marker.setPopupContent(popupHtml(bus, routeName));
    requestAnimationFrame(() => animateMarker(bus.busId));
  } else {
    const marker = L.marker([bus.lat, bus.lng], { icon: makeBusIcon(bus.heading) }).bindPopup(popupHtml(bus, routeName));
    marker._routeId = bus.routeId;
    if (selectedRouteId === "all" || bus.routeId === selectedRouteId) marker.addTo(map);
    busMarkers[bus.busId] = marker;
  }

  busLastData[bus.busId] = bus;
  renderBusList();
  renderStats();
  if (selectedStop) renderNearestPanel();
  renderSchedulePanel();
}

function popupHtml(bus, routeName) {
  const time = new Date(bus.lastUpdate).toLocaleTimeString();
  return `<strong>${escapeHtml(bus.busId)}</strong><br/>${escapeHtml(routeName)}<br/>Driver: ${escapeHtml(bus.driverName)}<br/>Speed: ${escapeHtml(bus.speedKmph)} km/h<br/>${occupancyPill(bus.occupancy)}<br/><span class="muted">Updated: ${escapeHtml(time)}</span>`;
}

function removeBus(busId) {
  if (busMarkers[busId]) { map.removeLayer(busMarkers[busId]); delete busMarkers[busId]; }
  delete busLastData[busId];
  delete busAnimState[busId];
  renderBusList();
  renderStats();
  renderSchedulePanel();
}

// Apply a complete list of live buses, removing any that are no longer live.
// Needed for the polling fallback (and reconnects), where there may be no
// busTripEnded event to tell us a marker should disappear.
function syncBuses(buses) {
  const liveIds = new Set(buses.map((b) => b.busId));
  Object.keys(busLastData).forEach((busId) => {
    if (!liveIds.has(busId)) removeBus(busId);
  });
  buses.forEach(upsertBusMarker);
}

function renderBusList() {
  const container = document.getElementById("busList");
  const buses = Object.values(busLastData).filter((b) => selectedRouteId === "all" || b.routeId === selectedRouteId);

  if (buses.length === 0) {
    container.innerHTML = `<p class="muted" data-i18n="noBusesOnline">No buses are online right now. Please check back in a few minutes.</p>`;
    if (typeof applyLanguage === "function") applyLanguage(localStorage.getItem("bus-tracker-lang") || "en");
    return;
  }

  container.innerHTML = buses.map((bus) => {
    const routeName = routes.find((r) => r.id === bus.routeId)?.name || bus.routeId;
    const time = new Date(bus.lastUpdate).toLocaleTimeString();
    let etaHtml = "";
    if (selectedStop && selectedStop.routeId === bus.routeId) {
      const eta = estimateEtaMinutes(bus, selectedStop);
      etaHtml = `<span class="eta-pill">~${Math.max(1, Math.round(eta.minutes))} min to ${escapeHtml(selectedStop.name)}</span>`;
    }
    return `
      <div class="bus-item">
        <div class="bus-info">
          <span class="bus-badge"></span><strong>${escapeHtml(bus.busId)}</strong> &mdash; ${escapeHtml(routeName)}
          <div class="bus-meta">${escapeHtml(bus.driverName)} &bull; ${escapeHtml(bus.speedKmph)} km/h &bull; ${escapeHtml(time)} &bull; ${occupancyPill(bus.occupancy)}</div>
        </div>
        ${etaHtml}
      </div>
    `;
  }).join("");
}

function renderStats() {
  const buses = Object.values(busLastData);
  document.getElementById("statBusCount").textContent = buses.length;
  const avg = buses.length ? Math.round(buses.reduce((sum, b) => sum + (b.speedKmph || 0), 0) / buses.length) : 0;
  document.getElementById("statAvgSpeed").textContent = avg;
}

// ============ SOCKET.IO ============
const statusEl = document.getElementById("connectionStatus");

function setConnectionStatus(text, connected) {
  statusEl.textContent = text;
  statusEl.classList.toggle("connected", !!connected);
}

// If the Socket.IO client failed to load entirely (blocked/offline network),
// `io` is undefined. Keep the page working via the /api/buses polling below
// instead of throwing and leaving the badge stuck on "Connecting".
const socket = typeof io === "function" ? io(API_BASE) : null;

if (socket) {
  socket.on("connect", () => setConnectionStatus("Live", true));
  socket.on("disconnect", () => setConnectionStatus("Reconnecting", false));
  socket.on("connect_error", () => setConnectionStatus("Reconnecting", false));
  socket.on("initialBuses", (buses) => syncBuses(buses));
  socket.on("busLocationUpdate", (bus) => upsertBusMarker(bus));
  socket.on("busTripEnded", ({ busId }) => { toast(`Bus ${busId} ended its trip.`); removeBus(busId); });
  socket.on("shiftHandoff", ({ busId, fromDriver, toDriver }) => {
    toast(`${busId}: shift handed off from ${fromDriver} to ${toDriver}`);
  });
} else {
  console.warn("Socket.IO client unavailable - falling back to 10s polling.");
  setConnectionStatus("Polling", false);
}

// ============ INIT ============
loadRoutes();

setInterval(async () => {
  try {
    const res = await fetch(`${API_BASE}/api/buses`);
    const buses = await res.json();
    syncBuses(buses);
  } catch (err) {
    console.error("Polling failed:", err);
  }
}, 10000);
