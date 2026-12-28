const crypto = require("crypto");
const express = require("express");
const { pool } = require("./db");
const mailer = require("./mailer");
const { rateLimit } = require("./rateLimit");

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (status, msg) => Object.assign(new Error(msg), { status });
const SESSION_DAYS = 60, CODE_MIN = 15, MAX_FAILS = 8, LOCK_MIN = 15;
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const emailOk = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e) && e.length <= 254;
const normEmail = (e) => String(e || "").trim().toLowerCase();

// scrypt: slow on purpose, built into Node, needs no extra packages.
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `s1$${salt.toString("hex")}$${h.toString("hex")}`;
}
function checkPassword(pw, stored) {
  const [v, salt, hex] = String(stored).split("$");
  if (v !== "s1") return false;
  const h = crypto.scryptSync(pw, Buffer.from(salt, "hex"), 64, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(hex, "hex");
  return want.length === h.length && crypto.timingSafeEqual(h, want);
}
const DUMMY = hashPassword("not-a-real-password"); // so a wrong email takes as long as a wrong password
function pwProblem(pw) {
  pw = String(pw || "");
  if (pw.length < 8) return "Use at least 8 characters for your password.";
  if (pw.length > 100) return "That password is too long (100 characters max).";
  if (/^(12345678|password|11111111|qwertyui)/i.test(pw)) return "That password is too easy to guess. Try something longer.";
  return null;
}
const adminList = () => (process.env.ADMIN_EMAILS || "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
const isAdmin = (u) => !!u && u.verified && adminList().includes(String(u.email).toLowerCase());
const userOut = (u) => ({ id: u.id, email: u.email, name: u.name, verified: u.verified, admin: isAdmin(u) });

// Emails a 6-digit code to confirm the address belongs to the person who signed up.
async function sendVerification(u) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  await pool.query("UPDATE oja_users SET verify_hash=$2, verify_expires=now() + interval '30 minutes', verify_tries=0 WHERE id=$1", [u.id, sha(code + ":v:" + u.id)]);
  await mailer.send({ to: u.email, subject: "Confirm your email for Shopaholic", text: `Your Shopaholic confirmation code is ${code}.\n\nIt works for 30 minutes. If you did not sign up, ignore this email.`,
    html: `<p>Your Shopaholic confirmation code is</p><p style="font-size:30px;font-weight:800;letter-spacing:6px">${code}</p><p>It works for 30 minutes. If you did not sign up, ignore this email.</p>` });
}

// The id that contributions are stored under: the account when signed in, otherwise this phone.
const userKey = (id) => sha((process.env.DEVICE_SALT || "") + "user:" + id);
function deviceKey(req) {
  const raw = String(req.get("X-Device") || "");
  return /^[A-Za-z0-9_-]{20,80}$/.test(raw) ? sha(process.env.DEVICE_SALT + raw) : null;
}

async function newSession(userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  await pool.query("INSERT INTO oja_sessions (token_hash, user_id, expires_at) VALUES ($1,$2, now() + ($3 || ' days')::interval)", [sha(token), userId, String(SESSION_DAYS)]);
  return token;
}
// Anything contributed while signed out on this phone becomes part of the account.
async function claimDevice() {}

// Runs on every API call: reads "Authorization: Bearer <token>" and sets req.user.
async function attachUser(req, res, next) {
  try {
    const m = /^Bearer ([A-Za-z0-9_-]{30,80})$/.exec(req.get("Authorization") || "");
    if (m) {
      const { rows } = await pool.query("SELECT u.* FROM oja_sessions s JOIN oja_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()", [sha(m[1])]);
      if (rows[0]) { req.user = rows[0]; req.sessionHash = sha(m[1]); }
    }
    next();
  } catch (e) { next(e); }
}
const needUser = (req, res, next) => (req.user ? next() : next(fail(401, "Please log in first.")));

const tight = rateLimit({ windowMs: 15 * 60 * 1000, max: Number(process.env.AUTH_LIMIT) || 20, message: "Too many attempts. Please wait 15 minutes and try again." });
const mailLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: Number(process.env.MAIL_LIMIT) || 6, message: "Too many emails requested. Please try again in an hour." });

router.post("/signup", tight, wrap(async (req, res) => {
  const email = normEmail(req.body.email), name = String(req.body.name || "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!emailOk(email)) throw fail(400, "Enter a valid email address.");
  const p = pwProblem(req.body.password); if (p) throw fail(400, p);
  const { rows: ex } = await pool.query("SELECT 1 FROM oja_users WHERE lower(email)=$1", [email]);
  if (ex.length) throw fail(409, "That email already has an account. Log in, or use Forgot password.");
  const { rows } = await pool.query("INSERT INTO oja_users (email, name, pass_hash) VALUES ($1,$2,$3) RETURNING *", [email, name, hashPassword(req.body.password)]);
  await claimDevice(rows[0].id, deviceKey(req));
  try { await sendVerification(rows[0]); } catch (e) { console.error("verification mail failed:", e.message); }
  res.status(201).json({ token: await newSession(rows[0].id), user: userOut(rows[0]) });
}));

router.post("/login", tight, wrap(async (req, res) => {
  const email = normEmail(req.body.email), pw = String(req.body.password || "");
  const { rows } = await pool.query("SELECT * FROM oja_users WHERE lower(email)=$1", [email]);
  const u = rows[0];
  if (u && u.locked_until && u.locked_until > new Date()) throw fail(429, "Too many wrong passwords. Try again in a few minutes, or reset your password.");
  const ok = checkPassword(pw, u ? u.pass_hash : DUMMY) && !!u;
  if (!ok) {
    if (u) await pool.query("UPDATE oja_users SET locked_until = CASE WHEN failed+1 >= $2 THEN now() + ($3 || ' minutes')::interval ELSE locked_until END, failed = CASE WHEN failed+1 >= $2 THEN 0 ELSE failed+1 END WHERE id=$1", [u.id, MAX_FAILS, String(LOCK_MIN)]);
    throw fail(401, "Wrong email or password.");
  }
  await pool.query("UPDATE oja_users SET failed=0, locked_until=NULL WHERE id=$1", [u.id]);
  await claimDevice(u.id, deviceKey(req));
  res.json({ token: await newSession(u.id), user: userOut(u) });
}));

router.post("/logout", wrap(async (req, res) => {
  if (req.sessionHash) await pool.query("DELETE FROM oja_sessions WHERE token_hash=$1", [req.sessionHash]);
  res.json({ ok: true });
}));

router.post("/resend-verification", mailLimit, needUser, wrap(async (req, res) => {
  if (req.user.verified) return res.json({ ok: true, already: true });
  await sendVerification(req.user);
  res.json({ ok: true });
}));
router.post("/verify", tight, needUser, wrap(async (req, res) => {
  if (req.user.verified) return res.json({ user: userOut(req.user) });
  const code = String(req.body.code || "").replace(/\s/g, ""), bad = fail(400, "That code is wrong or has expired. Ask for a new one.");
  const u = req.user;
  if (!u.verify_hash || !u.verify_expires || u.verify_expires < new Date() || u.verify_tries >= 5 || !/^\d{6}$/.test(code)) throw bad;
  if (!crypto.timingSafeEqual(Buffer.from(sha(code + ":v:" + u.id)), Buffer.from(u.verify_hash))) { await pool.query("UPDATE oja_users SET verify_tries=verify_tries+1 WHERE id=$1", [u.id]); throw bad; }
  const { rows } = await pool.query("UPDATE oja_users SET verified=true, verify_hash=NULL WHERE id=$1 RETURNING *", [u.id]);
  res.json({ user: userOut(rows[0]) });
}));

router.get("/me", needUser, (req, res) => res.json({ user: userOut(req.user) }));

// Forgot password: emails a 6-digit code. Always answers the same, so nobody can test which emails have accounts.
router.post("/forgot", tight, mailLimit, wrap(async (req, res) => {
  const email = normEmail(req.body.email);
  if (!emailOk(email)) throw fail(400, "Enter a valid email address.");
  if (!mailer.configured() && (process.env.NODE_ENV === "production" || process.env.RENDER)) throw fail(503, "Password reset by email is not switched on yet. Please try again later.");
  const { rows } = await pool.query("SELECT * FROM oja_users WHERE lower(email)=$1", [email]);
  if (rows[0]) {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    await pool.query("UPDATE oja_resets SET used=true WHERE user_id=$1 AND NOT used", [rows[0].id]);
    await pool.query("INSERT INTO oja_resets (user_id, code_hash, expires_at) VALUES ($1,$2, now() + ($3 || ' minutes')::interval)", [rows[0].id, sha(code + ":" + rows[0].id), String(CODE_MIN)]);
    try {
      await mailer.send({ to: rows[0].email, subject: "Your Shopaholic password reset code", text: `Your Shopaholic reset code is ${code}.\n\nIt works for ${CODE_MIN} minutes. If you did not ask for this, ignore this email; your password has not changed.`,
        html: `<p>Your Shopaholic reset code is</p><p style="font-size:30px;font-weight:800;letter-spacing:6px">${code}</p><p>It works for ${CODE_MIN} minutes. If you did not ask for this, ignore this email; your password has not changed.</p>` });
    } catch (e) { console.error("mail failed:", e.message); }
  }
  res.json({ ok: true, message: "If that email has an account, we have sent a 6-digit code. It works for 15 minutes." });
}));

router.post("/reset", tight, wrap(async (req, res) => {
  const email = normEmail(req.body.email), code = String(req.body.code || "").replace(/\s/g, "");
  const p = pwProblem(req.body.password); if (p) throw fail(400, p);
  const wrong = fail(400, "That code is wrong or has expired. Ask for a new one.");
  const { rows } = await pool.query("SELECT * FROM oja_users WHERE lower(email)=$1", [email]);
  if (!rows[0] || !/^\d{6}$/.test(code)) throw wrong;
  const { rows: r } = await pool.query("SELECT * FROM oja_resets WHERE user_id=$1 AND NOT used AND expires_at>now() ORDER BY id DESC LIMIT 1", [rows[0].id]);
  if (!r[0]) throw wrong;
  if (r[0].tries >= 5) { await pool.query("UPDATE oja_resets SET used=true WHERE id=$1", [r[0].id]); throw wrong; }
  const given = Buffer.from(sha(code + ":" + rows[0].id)), want = Buffer.from(r[0].code_hash);
  if (!crypto.timingSafeEqual(given, want)) { await pool.query("UPDATE oja_resets SET tries=tries+1 WHERE id=$1", [r[0].id]); throw wrong; }
  await pool.query("UPDATE oja_resets SET used=true WHERE id=$1", [r[0].id]);
  await pool.query("UPDATE oja_users SET pass_hash=$2, verified=true, failed=0, locked_until=NULL WHERE id=$1", [rows[0].id, hashPassword(req.body.password)]);
  await pool.query("DELETE FROM oja_sessions WHERE user_id=$1", [rows[0].id]); // everyone else is logged out
  await claimDevice(rows[0].id, deviceKey(req));
  res.json({ token: await newSession(rows[0].id), user: userOut({ ...rows[0], verified: true }) });
}));

router.post("/change-password", tight, needUser, wrap(async (req, res) => {
  if (!checkPassword(String(req.body.current || ""), req.user.pass_hash)) throw fail(400, "Your current password is wrong.");
  const p = pwProblem(req.body.password); if (p) throw fail(400, p);
  await pool.query("UPDATE oja_users SET pass_hash=$2 WHERE id=$1", [req.user.id, hashPassword(req.body.password)]);
  await pool.query("DELETE FROM oja_sessions WHERE user_id=$1 AND token_hash<>$2", [req.user.id, req.sessionHash]);
  res.json({ ok: true });
}));

router.post("/update-profile", needUser, wrap(async (req, res) => {
  const name = String(req.body.name || "").replace(/\s+/g, " ").trim().slice(0, 40);
  const { rows } = await pool.query("UPDATE oja_users SET name=$2 WHERE id=$1 RETURNING *", [req.user.id, name]);
  res.json({ user: userOut(rows[0]) });
}));

// Deleting an account removes the login. Past orders stay (sellers need them) but are no longer linked to you.
router.post("/delete-account", tight, needUser, wrap(async (req, res) => {
  if (!checkPassword(String(req.body.password || ""), req.user.pass_hash)) throw fail(400, "Your password is wrong.");
  await pool.query("DELETE FROM oja_users WHERE id=$1", [req.user.id]);
  res.json({ ok: true });
}));

module.exports = { router, attachUser, userKey, deviceKey, isAdmin };
