/**
 * Rural Bus Tracking System - Backend Server (v2)
 * --------------------------------------------------
 * New in this version:
 *  - Driver/admin authentication (register/login), token-protected location posts
 *  - Persistent storage via db.js (drivers, trip history, handoffs, last known positions)
 *  - Automatic shift handoff: if a different authenticated driver starts posting
 *    for a busId that's already active, the previous driver's trip is cleanly
 *    ended and a handoff event is logged - no manual step required.
 *  - Admin dashboard data endpoint: live buses, routes, drivers, recent trips,
 *    recent handoffs, and basic server health.
 */

const express = require("express");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const db = require("./db");
const auth = require("./auth");
const sms = require("./sms");

const PORT = Number(process.env.PORT) || 4000;
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";
const SERVER_START_TIME = new Date();

const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false, limit: "100kb" })); // Twilio webhooks send form-encoded data
app.use(express.static(path.join(__dirname, "..", "frontend")));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: CORS_ORIGIN } });

// ---- Load route data (static reference data, not user-editable at runtime) ----
const routesPath = path.join(__dirname, "data", "routes.json");
const routes = JSON.parse(fs.readFileSync(routesPath, "utf-8"));

// ---- Create default driver/admin accounts on first run ----
auth.seedDefaultAccounts();

// ---- Live bus positions ----
// Restored from the last known positions so a quick restart keeps an
// actively-posting bus alive; buses that go quiet are swept out below.
// 2 minutes tolerates normal GPS gaps (tunnels, long red lights, weak signal)
// without leaving crashed/closed driver apps on the map forever.
const STALE_MS = Number(process.env.BUS_STALE_MS) || 2 * 60 * 1000;
const busPositions = { ...db.getLastKnownPositions() };
// busId -> current driver username actively posting for that bus
const activeDriverByBus = {};
// busId -> current open trip id
const activeTripByBus = {};

function isLive(bus) {
  return !!bus && Date.now() - new Date(bus.lastUpdate).getTime() < STALE_MS;
}
function liveBusEntries() {
  return Object.entries(busPositions).filter(([, bus]) => isLive(bus));
}
function liveBuses() {
  return liveBusEntries().map(([, bus]) => bus);
}

// Bus IDs are shown across the UI/SMS, so keep them short and boring.
const BUS_ID_RE = /^[A-Za-z0-9 ._-]{1,40}$/;
function cleanBusId(value) {
  return typeof value === "string" ? value.trim() : "";
}
function isValidBusId(busId) {
  return BUS_ID_RE.test(busId);
}

// Close any trips left open by a previous run — their live state is gone
// after a restart, so they would otherwise show as "In progress" forever.
db.getTrips()
  .filter((t) => !t.endTime)
  .forEach((t) => db.endTrip(t.id, new Date().toISOString()));

// ================= AUTH ROUTES =================

app.post("/api/auth/register", (req, res) => {
  const { username, password, fullName } = req.body;
  const result = auth.register(username, password, fullName, "driver");
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body;
  const result = auth.login(username, password);
  if (result.error) return res.status(401).json(result);
  res.json(result);
});

app.post("/api/auth/logout", auth.requireAuth(), (req, res) => {
  const header = req.headers.authorization || "";
  const token = header.slice(7);
  auth.logout(token);
  res.json({ success: true });
});

// Lets the driver/admin pages verify a saved token is still valid on page
// refresh (tokens live in memory, so a server restart invalidates them).
app.get("/api/auth/me", auth.requireAuth(), (req, res) => {
  res.json({
    username: req.session.username,
    role: req.session.role,
    fullName: req.session.fullName
  });
});

// ================= ROUTES API =================

app.get("/api/routes", (req, res) => {
  res.json(routes);
});

app.get("/api/routes/:id", (req, res) => {
  const route = routes.find((r) => r.id === req.params.id);
  if (!route) return res.status(404).json({ error: "Route not found" });
  res.json(route);
});

// Lightweight liveness/readiness probe for hosting platforms (no auth needed).
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    uptimeSeconds: Math.floor((Date.now() - SERVER_START_TIME.getTime()) / 1000),
    activeBuses: liveBusEntries().length,
    connectedClients: io.engine.clientsCount,
    time: new Date().toISOString()
  });
});

// ================= SMS / OFFLINE FALLBACK =================
// Two ways in:
//  1) /api/sms/query - used by the in-browser SMS page, no phone company
//     or account needed. Returns plain JSON { reply }.
//  2) /api/sms/webhook - a real Twilio "incoming message" webhook. Point a
//     Twilio phone number's webhook URL here and texting the number will
//     get real replies. Requires a free Twilio trial account - see README.

app.post("/api/sms/query", (req, res) => {
  const { body } = req.body;
  const reply = sms.buildReply(body, routes, Object.fromEntries(liveBusEntries()));
  res.json({ reply });
});

app.post("/api/sms/webhook", (req, res) => {
  // Twilio posts form-encoded fields: Body (message text), From (sender number)
  const incomingBody = req.body.Body || "";
  const reply = sms.buildReply(incomingBody, routes, Object.fromEntries(liveBusEntries()));

  // Reply using TwiML (Twilio's response XML format) - no SDK needed
  const escaped = reply
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  res.set("Content-Type", "text/xml");
  res.send(`<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escaped}</Message></Response>`);
});

// ================= BUS LOCATION API (protected) =================

app.get("/api/buses", (req, res) => {
  res.json(liveBuses());
});

function haversineKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(h));
}

// Driver posts a location update. Requires a valid driver/admin session token.
app.post("/api/buses/:busId/location", auth.requireAuth(), (req, res) => {
  const busId = cleanBusId(req.params.busId);
  const { routeId, lat, lng, speedKmph, heading, occupancy } = req.body || {};
  const driverUsername = req.session.username;
  const driverFullName = req.session.fullName;

  if (!isValidBusId(busId)) {
    return res.status(400).json({ error: "Invalid bus ID." });
  }
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: "lat and lng must be numbers" });
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: "lat/lng are out of range" });
  }
  const validRouteId = routes.some((r) => r.id === routeId) ? routeId : null;
  const validOccupancy = ["low", "medium", "high"].includes(occupancy) ? occupancy : "low";
  const cleanSpeed = Number.isFinite(speedKmph) ? Math.min(Math.max(speedKmph, 0), 200) : 0;
  const cleanHeading = Number.isFinite(heading) ? ((heading % 360) + 360) % 360 : 0;

  // ---- Automatic shift handoff detection ----
  const previousDriver = activeDriverByBus[busId];
  if (previousDriver && previousDriver !== driverUsername) {
    const oldTripId = activeTripByBus[busId];
    if (oldTripId) {
      db.endTrip(oldTripId, new Date().toISOString());
    }
    db.logHandoff({
      busId,
      fromDriver: previousDriver,
      toDriver: driverUsername,
      time: new Date().toISOString()
    });
    io.emit("shiftHandoff", { busId, fromDriver: previousDriver, toDriver: driverUsername });
    activeTripByBus[busId] = null;
  }
  activeDriverByBus[busId] = driverUsername;

  // ---- Trip history: start a new trip record if none is open for this bus ----
  if (!activeTripByBus[busId]) {
    const trip = {
      id: crypto.randomUUID(),
      busId,
      routeId: validRouteId,
      driverUsername,
      startTime: new Date().toISOString(),
      endTime: null,
      distanceKm: 0
    };
    db.startTrip(trip);
    activeTripByBus[busId] = trip.id;
  } else {
    // Accumulate distance traveled since the last ping
    const prev = busPositions[busId];
    if (prev) {
      const km = haversineKm(prev, { lat, lng });
      if (km < 2) db.addTripDistance(activeTripByBus[busId], km); // ignore GPS jump artifacts
    }
  }

  const update = {
    busId,
    routeId: validRouteId,
    lat,
    lng,
    speedKmph: cleanSpeed,
    heading: cleanHeading,
    driverName: driverFullName || driverUsername,
    occupancy: validOccupancy,
    lastUpdate: new Date().toISOString()
  };

  busPositions[busId] = update;
  db.saveLastKnownPosition(busId, update);
  io.emit("busLocationUpdate", update);

  res.json({ success: true, data: update });
});

// Driver ends their trip (manual, or auto-detected stop on the client)
app.post("/api/buses/:busId/end-trip", auth.requireAuth(), (req, res) => {
  const busId = cleanBusId(req.params.busId);
  if (!isValidBusId(busId)) {
    return res.status(400).json({ error: "Invalid bus ID." });
  }

  const assignedDriver = activeDriverByBus[busId];
  if (assignedDriver && assignedDriver !== req.session.username && req.session.role !== "admin") {
    return res.status(403).json({
      error: "Only the driver currently assigned to this bus (or an admin) can end its trip."
    });
  }

  const tripId = activeTripByBus[busId];
  if (tripId) {
    db.endTrip(tripId, new Date().toISOString());
    activeTripByBus[busId] = null;
  }
  delete activeDriverByBus[busId];
  delete busPositions[busId];
  db.clearLastKnownPosition(busId);
  io.emit("busTripEnded", { busId });
  res.json({ success: true });
});

// ================= ADMIN DASHBOARD API =================

app.get("/api/admin/overview", auth.requireAuth("admin"), (req, res) => {
  const drivers = db
    .getDrivers()
    .filter((d) => d.role === "driver")
    .map((d) => ({
      username: d.username,
      fullName: d.fullName,
      role: d.role,
      createdAt: d.createdAt
    }));

  const trips = db
    .getTrips()
    .slice(-25)
    .reverse()
    .map((t) => ({ ...t, distanceKm: Math.round((t.distanceKm || 0) * 10) / 10 }));

  const handoffs = db.getHandoffs().slice(-15).reverse();

  res.json({
    buses: liveBuses(),
    routes: routes.map((r) => ({ id: r.id, name: r.name, stopCount: r.stops.length })),
    drivers,
    trips,
    handoffs,
    health: {
      uptimeSeconds: Math.floor((Date.now() - SERVER_START_TIME.getTime()) / 1000),
      startedAt: SERVER_START_TIME.toISOString(),
      connectedClients: io.engine.clientsCount,
      activeBuses: liveBusEntries().length
    }
  });
});

// ================= Socket.io =================

io.on("connection", (socket) => {
  socket.emit("initialBuses", liveBuses());
  socket.on("disconnect", () => {});
});

// ---- Sweep buses that stopped posting (crashed driver app, dead phone, etc.) ----
// Keeps ghosts from lingering on the passenger map and admin dashboard.
function sweepStaleBuses() {
  Object.keys(busPositions).forEach((busId) => {
    if (isLive(busPositions[busId])) return;

    const tripId = activeTripByBus[busId];
    if (tripId) {
      db.endTrip(tripId, new Date().toISOString());
      activeTripByBus[busId] = null;
    }
    delete activeDriverByBus[busId];
    delete busPositions[busId];
    db.clearLastKnownPosition(busId);
    io.emit("busTripEnded", { busId });
  });
}
setInterval(sweepStaleBuses, 15000);

// ---- API 404 + error handling: always JSON, never an HTML stack trace ----
app.use("/api", (req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((err, req, res, next) => {
  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON body." });
  }
  if (err && err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body too large." });
  }
  console.error("Unhandled request error:", err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: "Internal server error." });
});

// Persist state on shutdown too (hosting platforms usually send SIGTERM).
function shutdown(signal) {
  console.log(`\n${signal} received — saving data and shutting down.`);
  db.saveStoreNow();
  process.exit(0);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

server.listen(PORT, () => {
  console.log(`Rural Bus Tracker backend running on http://localhost:${PORT}`);
  console.log(`Passenger view: http://localhost:${PORT}/passenger.html`);
  console.log(`Driver view:    http://localhost:${PORT}/driver.html`);
  console.log(`Admin view:     http://localhost:${PORT}/admin.html`);
  console.log(`SMS view:       http://localhost:${PORT}/sms.html`);
});
