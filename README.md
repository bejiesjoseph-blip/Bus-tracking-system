# 🚌 Rural Bus Tracking System

A full-stack, real-time bus tracking web app built for rural bus routes:
authentication, persistent trip history, an admin dashboard, automatic trip
detection, shift handoffs, timetables, SMS fallback, and multi-language support.

The backend also serves the frontend, so the whole app runs as **one Node.js
service** — no separate build step or static host needed.

## ✨ Features

**Passenger side**
- Live map with smoothly animated bus icons, dark/light theme
- ETA calculator + stop search + "arriving soon" alerts
- Bus occupancy shown live (Low / Medium / Full)
- **Schedule/timetable view** — if no bus is live on a route, passengers see
  the scheduled departures and computed arrival time at every stop
- English / Tamil / Hindi language switcher

**Driver side**
- **Login required** — drivers register/log in; their name comes from their
  account, not free text, so nobody can post fake locations for a real bus
- **Automatic trip start/stop** — once GPS detects movement, sharing starts;
  after a few minutes stationary it ends (manual Start/Stop still work)
- **Automatic shift handoff** — if a second driver starts posting for a bus
  another driver was driving, the first trip is ended and the handoff logged
- Live trip timer, distance traveled, occupancy selector

**Offline / non-smartphone access**
- **SMS fallback** — text `BUS <id>`, `STOP <name>`, or `ROUTES` and get a
  plain-text reply with live status or the timetable
- An **SMS page** (`sms.html`) shows exactly what a real text returns — no
  phone company account needed to try it
- Optional: wire it to a real number via a free Twilio trial (see below)

**Admin dashboard** (`admin.html`, admin login only)
- Live table of every bus currently on the road
- All registered drivers, routes, recent trips, recent handoffs
- Server health: uptime, connected clients, active bus count
- Auto-refreshes every 5 seconds

**Data persistence**
- Drivers, trip history, handoffs and last-known positions are saved to
  `backend/data/store.json` (or `$DATA_DIR/store.json`) so they survive restarts
- Writes are atomic (temp file + rename), so a crash can't corrupt the store

---

## Default accounts (created automatically on first run)

| Role | Username | Password |
|---|---|---|
| Admin | `admin` | `admin123` |
| Driver | `murugan` | `driver123` |
| Driver | `saravanan` | `driver123` |

> ⚠️ **Change the admin password before a public deployment.** Set the
> `ADMIN_PASSWORD` environment variable *before the first run* (it is only used
> while the store is empty), or register a new admin and remove the default one.
> New driver accounts can be created from the driver page.

---

## Tech stack

- **Backend:** Node.js 18+, Express, Socket.IO, built-in `crypto` (scrypt)
- **Storage:** embedded JSON file store (no database server to install)
- **Frontend:** plain HTML/CSS/JS, Leaflet + OpenStreetMap tiles, Socket.IO client
- **SMS:** TwiML webhook, no Twilio SDK required

---

## Project structure

```
rural-bus-tracker/
├── package.json            # Workspace root: npm install / npm start / npm run simulate
├── Dockerfile              # Optional container deployment
├── .env.example            # Documented environment variables
├── backend/
│   ├── server.js           # Express API + Socket.IO + static frontend
│   ├── auth.js             # Register/login, scrypt hashing, expiring sessions
│   ├── db.js               # Atomic file-based persistence (DATA_DIR aware)
│   ├── sms.js              # SMS reply logic (shared by page + Twilio)
│   ├── simulator.js        # Moves 2 sample buses for local testing
│   └── data/
│       ├── routes.json     # 5 sample routes with stops, paths, timetables
│       └── store.json      # auto-created at runtime — gitignored
├── frontend/
│   ├── index.html
│   ├── driver.html         # Login/register + trip controls
│   ├── passenger.html      # Live map + schedule fallback
│   ├── admin.html          # Admin-only dashboard
│   ├── sms.html            # SMS fallback page
│   ├── css/style.css
│   └── js/
│       ├── theme.js
│       ├── i18n.js
│       ├── icons.js
│       ├── utils.js        # HTML escaping helper (XSS protection)
│       ├── driver.js
│       ├── passenger.js
│       └── admin.js
└── README.md
```

---

## Setup & running it

**Requirements:** [Node.js](https://nodejs.org/) v18 or newer.

From the project root:

```bash
npm install
npm start
```

Or run the backend folder directly:

```bash
cd backend
npm install
npm start
```

You should see:

```
Rural Bus Tracker backend running on http://localhost:4000
Passenger view: http://localhost:4000/passenger.html
Driver view:    http://localhost:4000/driver.html
Admin view:     http://localhost:4000/admin.html
SMS view:       http://localhost:4000/sms.html
```

Open <http://localhost:4000>. For development with auto-restart, use
`npm run dev`.

### Try it with the simulator (no vehicles needed)

In a second terminal, from the project root:

```bash
npm run simulate
```

The simulator logs in as `murugan` and `saravanan` automatically, then moves two
buses along their routes. Open `passenger.html` to watch them, or `admin.html`
(login as `admin` / `admin123`) to see the live dashboard.

### Try automatic trip detection & handoff yourself

1. Open `driver.html`, log in as `murugan` / `driver123`.
2. Enter a Bus ID (e.g. `TN-BUS-999`), pick a route, leave **Auto-detect** on.
3. Click **Start Sharing** once (standing in for "the bus started moving") — or
   just wait, since real GPS movement triggers it on a phone.
4. In another browser/incognito window, log in as `saravanan` / `driver123` and
   start sharing for the **same Bus ID**. Murugan's trip is automatically ended
   and a handoff is logged.

### Try it with a real phone

Use the same Wi-Fi network and your laptop's local IP. Some mobile browsers
require HTTPS for GPS — if `http://` is refused, use
[ngrok](https://ngrok.com/) (`ngrok http 4000`) for a temporary HTTPS URL.

---

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | Port the HTTP server listens on |
| `DATA_DIR` | `backend/data` | Directory for `store.json` (point at a persistent disk in production) |
| `CORS_ORIGIN` | `*` | Allowed origin for API / Socket.IO (set to your public URL) |
| `ADMIN_PASSWORD` | `admin123` | Admin password used **only** when first seeding an empty store |
| `BUS_STALE_MS` | `120000` | How long after its last ping a bus still counts as live |
| `TZ` | host default | Timezone for timetable / SMS "next arrival" math (e.g. `Asia/Kolkata`) |

Copy `.env.example` if you want a local reference. The app reads plain
environment variables, so on a host just set them in its dashboard.

---

## Deploying

The repo is set up so a single service serves both the API and the static
frontend.

### Render / Railway / Fly / Heroku-style hosts

1. Create a **Web Service** from your GitHub repo.
2. Build command: `npm install`
3. Start command: `npm start`
4. Set environment variables:
   - `NODE_ENV=production`
   - `ADMIN_PASSWORD=<a strong password>` (before first run)
   - `TZ=Asia/Kolkata` (so timetable/SMS times match local time)
   - optionally `CORS_ORIGIN=https://your-app.example.com`
5. Add a **persistent disk** mounted somewhere (e.g. `/var/data`) and set
   `DATA_DIR=/var/data` — otherwise the JSON store resets on each deploy.
6. Health check path: `/api/health`

### Docker

```bash
docker build -t rural-bus-tracker .
docker run -p 4000:4000 \
  -e ADMIN_PASSWORD=change-me \
  -e DATA_DIR=/data \
  -v rural-bus-data:/data \
  rural-bus-tracker
```

### Push this to GitHub

```bash
git init
git add .
git commit -m "Initial commit: rural bus tracker"
git branch -M main
git remote add origin https://github.com/<your-username>/<repo-name>.git
git push -u origin main
```

`node_modules/` and `backend/data/store.json` are already gitignored, so no
secrets, hashed passwords, or trip history get published.

---

## Customizing routes & schedules

Edit `backend/data/routes.json`. Each route includes:
- `scheduleTimes`: departure times from the first stop (e.g. `"06:30"`)
- Each stop has `offsetMinutes`: minutes after departure the bus is expected to
  reach that stop — used to build the timetable shown when no bus is live

---

## SMS / offline fallback

### Try it now (no setup)

Open <http://localhost:4000/sms.html>. It uses the exact reply logic
(`backend/sms.js`) a real text message would. Commands:

| Command | Example | Reply |
|---|---|---|
| `BUS <id>` | `BUS TN-BUS-101` | Live speed, occupancy, driver, last update |
| `STOP <name>` | `STOP Ponneri` | ETA of the closest live bus, or the scheduled time |
| `ROUTES` | `ROUTES` | List of all routes and their IDs |
| `HELP` | `HELP` | List of commands |

### Real SMS with Twilio (optional)

1. Create a free [Twilio](https://www.twilio.com/try-twilio) account and get a
   Twilio phone number.
2. Note the **Account SID**, **Auth Token**, and your Twilio number.
3. Set that number's **"A message comes in"** webhook to:
   ```
   https://<your-public-server-address>/api/sms/webhook
   ```
4. That's it — `/api/sms/webhook` already replies in TwiML, using the same
   `sms.js` logic. No Twilio SDK or extra npm package is required for receiving
   and replying. (Proactive outbound texts would need the Twilio API + creds.)

---

## API reference

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | — | Create a driver account |
| POST | `/api/auth/login` | — | Log in, returns a session token (valid 24h) |
| POST | `/api/auth/logout` | driver/admin | Invalidate a token |
| GET | `/api/auth/me` | driver/admin | Verify a saved token |
| GET | `/api/routes` | — | List all routes with stops, paths, schedules |
| GET | `/api/routes/:id` | — | One route |
| GET | `/api/buses` | — | Current position of all active buses |
| GET | `/api/health` | — | Liveness probe / uptime stats |
| POST | `/api/buses/:busId/location` | driver/admin | Post a location update (auto-detects handoffs) |
| POST | `/api/buses/:busId/end-trip` | assigned driver/admin | End the current trip for a bus |
| GET | `/api/admin/overview` | admin only | Buses, routes, drivers, trips, handoffs, health |
| POST | `/api/sms/query` | — | Body: `{ body }` text command → `{ reply }` |
| POST | `/api/sms/webhook` | — | Twilio incoming-message webhook (TwiML reply) |

**Socket.io events:** `initialBuses`, `busLocationUpdate`, `busTripEnded`,
`shiftHandoff`

---

## About the "database"

This project uses a lightweight **embedded file-based store** (`db.js` writing
JSON) instead of requiring a separate MongoDB or PostgreSQL server — data still
survives restarts without extra setup.

To swap in MongoDB/PostgreSQL later, `db.js` is the only file that touches
storage. Replace its functions with real DB queries and nothing in `server.js`
needs to change, since it only calls `db.getDrivers()`, `db.startTrip()`, etc.

---

## Security notes

- Passwords are hashed with Node's `scrypt`; comparisons are timing-safe.
- Tokens are random 24-byte values held in memory, expiring after 24 hours.
  A server restart requires drivers/admins to log in again.
- Location posts require a valid driver/admin token; ending a trip is limited to
  the assigned driver (or an admin).
- All user-controlled values rendered in the browser are HTML-escaped to prevent
  stored XSS.
- `backend/data/store.json` is gitignored and should never be committed.
- This is a demo/course project: for real production use, put it behind HTTPS,
  restrict `CORS_ORIGIN`, add login rate limiting, and consider a real database.

---

## What to build next

- **Route-aware ETA** — currently straight-line distance; distance-along-path is
  more accurate on winding rural roads
- **Passenger delay/crowding reports** — crowdsourced tags on top of GPS
- **PWA support** — installable home-screen icon for the passenger view
- **QR codes at physical bus stops** linking to that stop's live view
