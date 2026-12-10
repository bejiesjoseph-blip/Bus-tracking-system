/**
 * sms.js — SMS/offline fallback logic
 * --------------------------------------
 * Lets a passenger without a smartphone get bus info via plain text
 * messages. This module only builds the reply text from a message body —
 * it doesn't care whether the message came from a real phone (via Twilio)
 * or the in-browser SMS page. That keeps both modes in sync with exactly
 * the same commands and answers.
 *
 * Supported commands (case-insensitive):
 *   BUS <busId>          -> live status of that bus
 *   STOP <stop name>     -> ETA of the closest bus to that stop, or the
 *                           scheduled timetable if none is live
 *   ROUTES               -> list of all routes and their IDs
 *   HELP                 -> list of commands
 */

function haversineKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(h));
}

function addMinutesToTime(hhmm, minutesToAdd) {
  const [h, m] = hhmm.split(":").map(Number);
  const total = h * 60 + m + minutesToAdd;
  const wrapped = ((total % 1440) + 1440) % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, "0");
  const mm = String(wrapped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function findStopByName(routes, query) {
  const q = query.trim().toLowerCase();
  for (const route of routes) {
    for (const stop of route.stops) {
      if (stop.name.toLowerCase().includes(q)) {
        return { stop, route };
      }
    }
  }
  return null;
}

function nextScheduledTime(route, stop) {
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  for (const departure of route.scheduleTimes) {
    const [h, m] = departure.split(":").map(Number);
    const arrivalMinutes = (h * 60 + m + stop.offsetMinutes) % 1440;
    if (arrivalMinutes >= nowMinutes) {
      return addMinutesToTime(departure, stop.offsetMinutes);
    }
  }
  // all departures for today have passed - show the first one for tomorrow
  return `${addMinutesToTime(route.scheduleTimes[0], stop.offsetMinutes)} (tomorrow)`;
}

/**
 * Build a reply for an incoming SMS body.
 * @param {string} body - raw text message content
 * @param {object[]} routes - route data (same shape as routes.json)
 * @param {object} busPositions - live bus positions, busId -> {lat,lng,speedKmph,routeId,...}
 * @returns {string} reply text (kept short - real SMS is billed per ~160 chars)
 */
function buildReply(body, routes, busPositions) {
  const trimmed = (body || "").trim();
  const [commandRaw, ...rest] = trimmed.split(/\s+/);
  const command = (commandRaw || "").toUpperCase();
  const argument = rest.join(" ");

  if (!trimmed || command === "HELP") {
    return (
      "Rural Bus Tracker SMS commands:\n" +
      "BUS <id> - live bus status\n" +
      "STOP <name> - ETA at a stop\n" +
      "ROUTES - list all routes"
    );
  }

  if (command === "ROUTES") {
    return routes.map((r) => `${r.id.toUpperCase()}: ${r.name}`).join("\n").slice(0, 480);
  }

  if (command === "BUS") {
    if (!argument) return "Please text: BUS <bus id>. Example: BUS TN-BUS-101";
    const bus = Object.values(busPositions).find(
      (b) => b.busId.toLowerCase() === argument.toLowerCase()
    );
    if (!bus) return `Bus ${argument} is not currently live. It may not have started its trip yet.`;
    const route = routes.find((r) => r.id === bus.routeId);
    const occupancyLabel = { low: "not crowded", medium: "moderately crowded", high: "full" }[bus.occupancy] || "unknown";
    return (
      `${bus.busId} (${route ? route.name : bus.routeId})\n` +
      `Speed: ${bus.speedKmph} km/h\n` +
      `Occupancy: ${occupancyLabel}\n` +
      `Driver: ${bus.driverName}\n` +
      `Updated: ${new Date(bus.lastUpdate).toLocaleTimeString()}`
    );
  }

  if (command === "STOP") {
    if (!argument) return "Please text: STOP <stop name>. Example: STOP Ponneri";
    const found = findStopByName(routes, argument);
    if (!found) return `No stop matching "${argument}" was found. Text ROUTES to see all routes.`;
    const { stop, route } = found;

    const busesOnRoute = Object.values(busPositions).filter((b) => b.routeId === route.id);
    if (busesOnRoute.length === 0) {
      const nextTime = nextScheduledTime(route, stop);
      return `${stop.name} (${route.name})\nNo live bus right now.\nNext scheduled arrival: ${nextTime}`;
    }

    const withEta = busesOnRoute
      .map((bus) => {
        const d = haversineKm(bus, stop);
        const speed = bus.speedKmph > 3 ? bus.speedKmph : 20;
        return { bus, distanceKm: d, minutes: (d / speed) * 60 };
      })
      .sort((a, b) => a.minutes - b.minutes);

    const closest = withEta[0];
    return (
      `${stop.name} (${route.name})\n` +
      `Closest bus: ${closest.bus.busId}\n` +
      `ETA: ~${Math.max(1, Math.round(closest.minutes))} min (${closest.distanceKm.toFixed(1)} km away)`
    );
  }

  return `Unrecognized command "${command}". Text HELP for a list of commands.`;
}

module.exports = { buildReply, haversineKm, addMinutesToTime, findStopByName };
