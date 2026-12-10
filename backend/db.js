/**
 * db.js — Embedded persistent storage
 * -------------------------------------
 * A lightweight file-based database: all data lives in memory for speed
 * and is written to backend/data/store.json on every change, so it
 * survives server restarts. This avoids requiring a separate MongoDB or
 * PostgreSQL server to be installed just to run the tracker.
 *
 * To swap in real MongoDB/PostgreSQL later: replace the functions below
 * (load/save/getters/setters) with actual DB queries — nothing else in
 * server.js needs to know the difference, since it only calls these
 * functions.
 */

const fs = require("fs");
const path = require("path");

// Where the JSON store lives. On hosts with an ephemeral filesystem (Render,
// Railway, Fly, Heroku, ...) point DATA_DIR at a mounted persistent disk so
// trips/drivers survive redeploys.
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, "data");
const STORE_PATH = path.join(DATA_DIR, "store.json");

const DEFAULT_STORE = {
  drivers: [], // { username, salt, hash, role: 'driver'|'admin', fullName, createdAt }
  trips: [], // { id, busId, routeId, driverUsername, startTime, endTime, distanceKm }
  handoffs: [], // { busId, fromDriver, toDriver, time }
  lastKnownBusPositions: {} // busId -> last posted location, so admin/history survives restarts
};

let store = loadStore();
let saveTimer = null;

function loadStore() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, "utf-8");
      const parsed = JSON.parse(raw);
      // Normalise the shape so a hand-edited/partially corrupt file can't
      // crash the server with e.g. "trips.filter is not a function".
      return {
        ...DEFAULT_STORE,
        ...parsed,
        drivers: Array.isArray(parsed.drivers) ? parsed.drivers : [],
        trips: Array.isArray(parsed.trips) ? parsed.trips : [],
        handoffs: Array.isArray(parsed.handoffs) ? parsed.handoffs : [],
        lastKnownBusPositions:
          parsed.lastKnownBusPositions && typeof parsed.lastKnownBusPositions === "object"
            ? parsed.lastKnownBusPositions
            : {}
      };
    }
  } catch (err) {
    console.error("Failed to load store.json, starting fresh:", err.message);
  }
  return JSON.parse(JSON.stringify(DEFAULT_STORE));
}

function saveStoreNow() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // Write to a temp file first, then rename, so a crash mid-write can never
    // leave a half-written/corrupted store.json behind.
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), "utf-8");
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.error("Failed to save store.json:", err.message);
  }
}

// Debounce writes slightly so rapid location updates don't hammer the disk
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveStoreNow();
    saveTimer = null;
  }, 500);
}

// ================= Drivers =================
function getDrivers() {
  return store.drivers;
}

function findDriver(username) {
  return store.drivers.find((d) => d.username.toLowerCase() === username.toLowerCase());
}

function addDriver(driver) {
  store.drivers.push(driver);
  scheduleSave();
}

// ================= Trips =================
function getTrips() {
  return store.trips;
}

function getActiveTrip(busId) {
  return store.trips.find((t) => t.busId === busId && !t.endTime);
}

function startTrip(trip) {
  store.trips.push(trip);
  scheduleSave();
  return trip;
}

function endTrip(tripId, endTime) {
  const trip = store.trips.find((t) => t.id === tripId);
  if (trip) {
    trip.endTime = endTime;
    scheduleSave();
  }
  return trip;
}

function addTripDistance(tripId, km) {
  const trip = store.trips.find((t) => t.id === tripId);
  if (trip) {
    trip.distanceKm = (trip.distanceKm || 0) + km;
    scheduleSave();
  }
}

// ================= Handoffs =================
function getHandoffs() {
  return store.handoffs;
}

function logHandoff(handoff) {
  store.handoffs.push(handoff);
  scheduleSave();
}

// ================= Last known bus positions (for restart survival) =================
function getLastKnownPositions() {
  return store.lastKnownBusPositions;
}

function saveLastKnownPosition(busId, position) {
  store.lastKnownBusPositions[busId] = position;
  scheduleSave();
}

function clearLastKnownPosition(busId) {
  delete store.lastKnownBusPositions[busId];
  scheduleSave();
}

module.exports = {
  getDrivers,
  findDriver,
  addDriver,
  getTrips,
  getActiveTrip,
  startTrip,
  endTrip,
  addTripDistance,
  getHandoffs,
  logHandoff,
  getLastKnownPositions,
  saveLastKnownPosition,
  clearLastKnownPosition,
  saveStoreNow
};
