/**
 * auth.js — Driver & admin authentication
 * -----------------------------------------
 * Prevents random people from posting fake locations for a real bus ID:
 * drivers must register/log in, and every location update must carry a
 * valid session token. The driver's name shown to passengers comes from
 * their authenticated account, not free text.
 *
 * Passwords are hashed with Node's built-in crypto (scrypt) — no extra
 * dependency needed. Session tokens are kept in memory (logging in again
 * after a server restart simply requires signing in once more).
 */

const crypto = require("crypto");
const db = require("./db");

// token -> { username, role, fullName, loginTime, expiresAt }
const activeSessions = {};

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 128;
const USERNAME_RE = /^[A-Za-z0-9._-]{3,32}$/;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}

function verifyPassword(password, salt, hash) {
  try {
    const attempt = crypto.scryptSync(password, salt, 64).toString("hex");
    // timing-safe comparison
    const a = Buffer.from(attempt, "hex");
    const b = Buffer.from(hash, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    // Corrupt/malformed stored hash: treat as a failed login, never a crash.
    return false;
  }
}

function createToken() {
  return crypto.randomBytes(24).toString("hex");
}

function register(username, password, fullName, role = "driver") {
  const cleanUsername = typeof username === "string" ? username.trim() : "";
  const cleanFullName = typeof fullName === "string" ? fullName.trim() : "";

  if (!cleanUsername || typeof password !== "string" || !password) {
    return { error: "Username and password are required." };
  }
  if (!USERNAME_RE.test(cleanUsername)) {
    return {
      error: "Username must be 3-32 characters and use only letters, numbers, dot, dash or underscore."
    };
  }
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return { error: `Password must be ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} characters long.` };
  }
  if (cleanFullName.length > 60) {
    return { error: "Full name must be 60 characters or fewer." };
  }
  if (db.findDriver(cleanUsername)) {
    return { error: "That username is already taken." };
  }

  const { salt, hash } = hashPassword(password);
  const driver = {
    username: cleanUsername,
    salt,
    hash,
    role,
    fullName: cleanFullName || cleanUsername,
    createdAt: new Date().toISOString()
  };
  db.addDriver(driver);
  return { success: true };
}

function pruneExpiredSessions() {
  const now = Date.now();
  Object.keys(activeSessions).forEach((token) => {
    if (activeSessions[token].expiresAt && activeSessions[token].expiresAt <= now) {
      delete activeSessions[token];
    }
  });
}

function login(username, password) {
  if (typeof username !== "string" || typeof password !== "string") {
    return { error: "Invalid username or password." };
  }
  pruneExpiredSessions();

  const driver = db.findDriver(username.trim());
  if (!driver || !verifyPassword(password, driver.salt, driver.hash)) {
    return { error: "Invalid username or password." };
  }
  const token = createToken();
  activeSessions[token] = {
    username: driver.username,
    role: driver.role,
    fullName: driver.fullName,
    loginTime: new Date().toISOString(),
    expiresAt: Date.now() + SESSION_TTL_MS
  };
  return { success: true, token, role: driver.role, fullName: driver.fullName, username: driver.username };
}

function logout(token) {
  delete activeSessions[token];
}

function getSession(token) {
  const session = token && activeSessions[token];
  if (!session) return undefined;
  if (session.expiresAt && session.expiresAt <= Date.now()) {
    delete activeSessions[token];
    return undefined;
  }
  return session;
}

// Express middleware: requires a valid Bearer token, optionally a specific role
function requireAuth(role) {
  return (req, res, next) => {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    const session = getSession(token);

    if (!session) {
      return res.status(401).json({ error: "Not authenticated. Please log in." });
    }
    if (role && session.role !== role) {
      return res.status(403).json({ error: `Requires ${role} access.` });
    }
    req.session = session;
    next();
  };
}

// Create the default accounts on first run so the system is usable out of the box
function seedDefaultAccounts() {
  if (db.getDrivers().length > 0) return;

  let adminPassword = process.env.ADMIN_PASSWORD || "admin123";
  if (adminPassword.length < MIN_PASSWORD_LENGTH) {
    console.warn(
      `ADMIN_PASSWORD is shorter than ${MIN_PASSWORD_LENGTH} characters — falling back to the default admin password.`
    );
    adminPassword = "admin123";
  }
  register("admin", adminPassword, "Transport Authority Admin", "admin");
  register("murugan", "driver123", "Murugan", "driver");
  register("saravanan", "driver123", "Saravanan", "driver");

  console.log(
    "Created default accounts: admin, murugan/driver123, saravanan/driver123"
  );
  if (adminPassword === "admin123") {
    console.warn(
      "WARNING: using the default admin password (admin123). Set ADMIN_PASSWORD before deploying to production."
    );
  } else {
    console.log("Admin account seeded with the password from ADMIN_PASSWORD.");
  }
}

module.exports = {
  register,
  login,
  logout,
  getSession,
  requireAuth,
  seedDefaultAccounts
};
