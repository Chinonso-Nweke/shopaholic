require("dotenv").config();
const express = require("express");
const path = require("path");
if (!process.env.DATABASE_URL) { console.error("DATABASE_URL is not set. Copy .env.example to .env and fill it in."); process.exit(1); }
const { init } = require("./db");
const { router } = require("./api");

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

// A copy of the pages on Vercel may call this API. No cookies are used; sign-in is a bearer token.
app.use("/api", (req, res, next) => {
  const origin = req.headers.origin;
  const allowed = (process.env.EXTRA_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (origin && (allowed.includes(origin) || /^https:\/\/(oja|shopaholic)[a-z0-9-]*\.vercel\.app$/.test(origin) || origin === "https://localhost")) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    if (req.method === "OPTIONS") return res.sendStatus(204);
  }
  next();
});
app.use(express.json({ limit: "600kb", verify: (req, res, buf) => { if (req.originalUrl.startsWith("/api/paystack/")) req.rawBody = buf; } }));
app.use((req, res, next) => { res.set("X-Content-Type-Options", "nosniff"); res.set("Referrer-Policy", "no-referrer"); next(); });
app.use("/api", router);
app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));
app.use(express.static(path.join(__dirname, "..", "public"), { maxAge: "5m" }));
app.use((err, req, res, next) => {
  if (!err.status || err.status >= 500) console.error(err);
  if (res.headersSent) return next(err);
  const body = { error: err.status && err.status < 500 ? err.message : "Something went wrong. Please try again." };
  if (err.problems) body.problems = err.problems;
  res.status(err.status || 500).json(body);
});
const port = process.env.PORT || 3000;
init().then(() => require("./demo").run()).then(() => app.listen(port, () => console.log(`Shopaholic running on http://localhost:${port}`))).catch((e) => { console.error("Could not start:", e.message); process.exit(1); });
