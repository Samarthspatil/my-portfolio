require("dotenv").config();

const express = require("express");
const path = require("path");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");
const session = require("express-session");
const MySQLStoreFactory = require("express-mysql-session");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");

const app = express();
const isProduction = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT || 3000);

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET must be set to a random value of at least 32 characters.");
}
for (const key of ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"]) {
  if (!process.env[key]) throw new Error(`${key} must be configured.`);
}

if (isProduction) app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: isProduction ? [] : null
    }
  }
}));
app.use(express.json({ limit: "10kb" }));

const dbConfig = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: true } : undefined
};
const pool = mysql.createPool(dbConfig);

const MySQLStore = MySQLStoreFactory(session);
const sessionStore = new MySQLStore({
  host: dbConfig.host,
  port: dbConfig.port,
  user: dbConfig.user,
  password: dbConfig.password,
  database: dbConfig.database,
  clearExpired: true,
  checkExpirationInterval: 15 * 60 * 1000,
  expiration: 24 * 60 * 60 * 1000,
  createDatabaseTable: true,
  schema: { tableName: "sessions" }
});

app.use(session({
  name: "portfolio.sid",
  secret: process.env.SESSION_SECRET,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    maxAge: 24 * 60 * 60 * 1000
  }
}));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many attempts. Please try again in 15 minutes." }
});

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "error", database: "unavailable" });
  }
});

app.get("/api/csrf-token", (req, res) => {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString("hex");
  res.json({ csrfToken: req.session.csrfToken });
});

function requireCsrf(req, res, next) {
  const token = req.get("X-CSRF-Token");
  if (!token || !req.session.csrfToken ||
      token.length !== req.session.csrfToken.length ||
      !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(req.session.csrfToken))) {
    return res.status(403).json({ error: "Security token expired. Refresh the page and try again." });
  }
  next();
}

function validateEmail(email) {
  return typeof email === "string" && email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

app.post("/api/auth/register", authLimiter, requireCsrf, async (req, res) => {
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = req.body.password;

  if (!name || name.length > 100) return res.status(400).json({ error: "Enter a name (maximum 100 characters)." });
  if (!validateEmail(email)) return res.status(400).json({ error: "Enter a valid email address." });
  if (typeof password !== "string" || password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({ error: "Password must be at least 8 characters and no more than 72 bytes." });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await pool.execute(
      "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
      [name, email, passwordHash]
    );
    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ error: "Could not create a secure session." });
      req.session.user = { id: result.insertId, name, email };
      req.session.csrfToken = crypto.randomBytes(32).toString("hex");
      req.session.save((saveErr) => {
        if (saveErr) return res.status(500).json({ error: "Account created, but session could not be saved. Please log in." });
        res.status(201).json({ message: "Account created.", user: req.session.user });
      });
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "An account with this email already exists." });
    console.error("Registration failed:", error.message);
    res.status(500).json({ error: "Could not create account. Please try again." });
  }
});

app.post("/api/auth/login", authLimiter, requireCsrf, async (req, res) => {
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = req.body.password;
  if (!validateEmail(email) || typeof password !== "string" || password.length > 72) {
    return res.status(400).json({ error: "Enter a valid email and password." });
  }

  try {
    const [rows] = await pool.execute(
      "SELECT id, name, email, password_hash FROM users WHERE email = ? LIMIT 1", [email]
    );
    const user = rows[0];
    const valid = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!valid) return res.status(401).json({ error: "Invalid email or password." });

    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ error: "Could not create a secure session." });
      req.session.user = { id: user.id, name: user.name, email: user.email };
      req.session.csrfToken = crypto.randomBytes(32).toString("hex");
      req.session.save((saveErr) => {
        if (saveErr) return res.status(500).json({ error: "Could not save login session." });
        res.json({ message: "Login successful.", user: req.session.user });
      });
    });
  } catch (error) {
    console.error("Login failed:", error.message);
    res.status(500).json({ error: "Could not log in. Please try again." });
  }
});

app.get("/api/auth/me", (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: "Not logged in." });
  res.json({ user: req.session.user });
});

app.post("/api/auth/logout", requireCsrf, (req, res) => {
  req.session.destroy((err) => {
    if (err) return res.status(500).json({ error: "Could not log out." });
    res.clearCookie("portfolio.sid", { httpOnly: true, secure: isProduction, sameSite: "lax" });
    res.json({ message: "Logged out." });
  });
});

app.use(express.static(path.join(__dirname, "public"), { index: "index.html" }));
app.use((req, res) => res.status(404).send("Not found"));

app.listen(port, "0.0.0.0", () => {
  console.log(`Portfolio server listening on port ${port}`);
});
