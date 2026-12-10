/**
 * Bus Simulator (v2 - authenticated)
 * ------------------------------------
 * Logs in as a sample driver account first (since location posts require
 * a valid session token), then moves buses along their routes so the live
 * map can be exercised without real vehicles.
 *
 * Run with: npm run simulate   (make sure `npm start` server is already running)
 */

const http = require("http");
const routes = require("./data/routes.json");

const SERVER_URL =
  process.env.SERVER_URL || `http://localhost:${process.env.PORT || 4000}`;
const TICK_MS = 2000;
const STEP_FRACTION = 0.02;

function httpRequest(method, urlPath, body, token) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    if (data) headers["Content-Length"] = Buffer.byteLength(data);

    const req = http.request(`${SERVER_URL}${urlPath}`, { method, headers }, (res) => {
      let raw = "";
      res.on("data", (chunk) => (raw += chunk));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(raw) });
        } catch {
          resolve({ status: res.statusCode, body: {} });
        }
      });
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

function interpolate(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function bearing(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const [lat1, lon1] = a.map(toRad);
  const [lat2, lon2] = b.map(toRad);
  const dLon = lon2 - lon1;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

class SimulatedBus {
  constructor(busId, routeId, username, password) {
    this.busId = busId;
    this.routeId = routeId;
    this.username = username;
    this.password = password;
    this.token = null;
    const route = routes.find((r) => r.id === routeId);
    this.path = route.path;
    this.segmentIndex = 0;
    this.t = 0;
    this.direction = 1;
    this.occupancy = "low";
    this.ticksUntilOccupancyChange = 5;
  }

  async login() {
    const res = await httpRequest("POST", "/api/auth/login", {
      username: this.username,
      password: this.password
    });
    if (res.status === 200) {
      this.token = res.body.token;
      console.log(`[${this.busId}] Logged in as ${this.username}`);
    } else {
      console.error(`[${this.busId}] Login failed:`, res.body.error);
    }
  }

  maybeChangeOccupancy() {
    this.ticksUntilOccupancyChange -= 1;
    if (this.ticksUntilOccupancyChange <= 0) {
      const levels = ["low", "medium", "high"];
      this.occupancy = levels[Math.floor(Math.random() * levels.length)];
      this.ticksUntilOccupancyChange = 5 + Math.floor(Math.random() * 5);
    }
  }

  async tick() {
    if (!this.token) {
      await this.login();
      if (!this.token) return;
    }

    const path = this.path;
    let a = path[this.segmentIndex];
    let b = path[this.segmentIndex + this.direction];

    if (!b) {
      this.direction *= -1;
      b = path[this.segmentIndex + this.direction];
    }

    this.t += STEP_FRACTION;
    if (this.t >= 1) {
      this.t = 0;
      this.segmentIndex += this.direction;
      a = path[this.segmentIndex];
      b = path[this.segmentIndex + this.direction] || a;
    }

    const [lat, lng] = interpolate(a, b, this.t);
    const heading = bearing(a, b);
    const speedKmph = 25 + Math.round(Math.random() * 15);
    this.maybeChangeOccupancy();

    const res = await httpRequest(
      "POST",
      `/api/buses/${this.busId}/location`,
      { routeId: this.routeId, lat, lng, speedKmph, heading, occupancy: this.occupancy },
      this.token
    );

    if (res.status === 401) {
      // token expired or server restarted - log in again next tick
      this.token = null;
      return;
    }

    console.log(
      `[${this.busId}] ${this.username} -> lat:${lat.toFixed(5)} lng:${lng.toFixed(
        5
      )} speed:${speedKmph}km/h occupancy:${this.occupancy}`
    );
  }
}

const buses = [
  new SimulatedBus("TN-BUS-101", "route1", "murugan", "driver123"),
  new SimulatedBus("TN-BUS-202", "route2", "saravanan", "driver123")
];

console.log("Starting bus simulator... (Ctrl+C to stop)");
console.log("Using sample driver accounts created by the server: murugan / saravanan");

setInterval(() => {
  buses.forEach((bus) => bus.tick());
}, TICK_MS);
