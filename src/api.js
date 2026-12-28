const crypto = require("crypto");
const express = require("express");
const { pool } = require("./db");
const auth = require("./auth");
const shop = require("./shop");
const paystack = require("./paystack");
const flutterwave = require("./flutterwave");
const { rateLimit } = require("./rateLimit");

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (status, msg) => Object.assign(new Error(msg), { status });
const bad = (msg) => fail(400, msg);
const clean = (s, max) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const cleanBlock = (s, max) => String(s ?? "").replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
const intIn = (v, lo, hi, msg) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw bad(msg); return n; };
const naira = (k) => "₦" + (k / 100).toLocaleString("en-NG");
const slow = rateLimit({ windowMs: 60 * 60 * 1000, max: 120, message: "You are doing that very fast. Please try again in a while." });
const orderLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: Number(process.env.ORDER_LIMIT) || 20, message: "Too many orders in a short time. Please try again later." });

router.use(auth.attachUser);
router.use("/auth", auth.router);
const needUser = (req, res, next) => (req.user ? next() : next(fail(401, "Please log in first.")));
const needAdmin = (req, res, next) => (req.user && auth.isAdmin(req.user) ? next() : next(fail(403, "Not allowed.")));
const needSeller = wrap(async (req, res, next) => {
  if (!req.user) throw fail(401, "Please log in first.");
  const { rows } = await pool.query("SELECT * FROM oja_shops WHERE user_id=$1", [req.user.id]);
  if (!rows[0]) throw fail(403, "Open your shop first.");
  if (!rows[0].active) throw fail(403, "This shop has been switched off. Please contact support.");
  req.shop = rows[0]; next();
});

router.get("/health", (req, res) => res.json({ ok: true, card: paystack.configured() || flutterwave.configured() }));
router.get("/meta", (req, res) => res.json({ categories: shop.CATEGORIES.map(([id, name, icon]) => ({ id, name, icon })), states: shop.STATES, freeShippingOver: shop.FREE_SHIPPING_OVER, card: paystack.configured() || flutterwave.configured(), providers: { paystack: paystack.configured(), flutterwave: flutterwave.configured() }, commission: shop.COMMISSION }));

// ---------- images (stored in the database, resized on the phone before upload) ----------
const MAGIC = { "image/jpeg": [0xff, 0xd8, 0xff], "image/png": [0x89, 0x50, 0x4e, 0x47], "image/webp": [0x52, 0x49, 0x46, 0x46] };
router.get("/img/:id", wrap(async (req, res) => {
  const { rows } = await pool.query("SELECT mime, data FROM oja_images WHERE id=$1", [Number(req.params.id) || 0]);
  if (!rows[0]) return res.status(404).end();
  res.set({ "Content-Type": rows[0].mime, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "cross-origin" });
  res.send(rows[0].data);
}));
router.post("/seller/images", needSeller, slow, wrap(async (req, res) => {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.dataUrl || ""));
  if (!m) throw bad("Choose a JPEG, PNG or WebP photo.");
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 300 * 1024) throw bad("That photo is too big. Try a smaller one.");
  if (!MAGIC[m[1]].every((b, i) => buf[i] === b)) throw bad("That file is not a real photo.");
  const { rows: c } = await pool.query("SELECT count(*)::int n FROM oja_images WHERE shop_id=$1", [req.shop.id]);
  if (c[0].n >= 300) throw bad("You have reached the photo limit for a shop.");
  const { rows } = await pool.query("INSERT INTO oja_images (shop_id, mime, data) VALUES ($1,$2,$3) RETURNING id", [req.shop.id, m[1], buf]);
  res.status(201).json({ id: rows[0].id });
}));

// ---------- browsing ----------
const card = (p, buyerState) => {
  const pr = shop.priceNow(p);
  const sh = buyerState ? shop.shipping(p.shop_state, buyerState, p.price) : null;
  return { eta: sh ? { min: sh.daysMin, max: sh.daysMax, tier: sh.tier } : null, id: p.id, title: p.title, price: pr.price, was: pr.was, deal: pr.deal, dealEnds: pr.dealEnds, image: (p.images || [])[0] || null, stock: p.stock, sold: p.sold,
    rating: p.rating_count ? Math.round((p.rating_sum / p.rating_count) * 10) / 10 : null, ratings: p.rating_count, category: p.category,
    shop: { id: p.shop_id, name: p.shop_name, state: p.shop_state, verified: p.shop_verified, slug: p.shop_slug } };
};
const SELECT = `SELECT p.*, s.name shop_name, s.state shop_state, s.verified shop_verified, s.slug shop_slug FROM oja_products p JOIN oja_shops s ON s.id = p.shop_id`;
const LIVE = `p.active AND NOT p.hidden AND s.active`;

router.get("/products", wrap(async (req, res) => {
  const where = [LIVE, "p.stock > 0"], args = [];
  const q = clean(req.query.q, 60).toLowerCase().replace(/[%_\\]/g, "");
  if (q) { args.push("%" + q + "%"); where.push(`(lower(p.title) LIKE $${args.length} OR lower(p.description) LIKE $${args.length} OR lower(p.category) LIKE $${args.length})`); }
  if (shop.CATEGORY_IDS.includes(req.query.cat)) { args.push(req.query.cat); where.push(`p.category = $${args.length}`); }
  if (req.query.deal) where.push("p.deal_price IS NOT NULL AND p.deal_ends > now() AND p.deal_price < p.price");
  if (shop.STATES.includes(req.query.state)) { args.push(req.query.state); where.push(`s.state = $${args.length}`); }
  if (Number(req.query.shop)) { args.push(Number(req.query.shop)); where.push(`p.shop_id = $${args.length}`); }
  const lo = Number(req.query.min), hi = Number(req.query.max);
  if (Number.isFinite(lo) && lo > 0) { args.push(Math.round(lo * 100)); where.push(`p.price >= $${args.length}`); }
  if (Number.isFinite(hi) && hi > 0) { args.push(Math.round(hi * 100)); where.push(`p.price <= $${args.length}`); }
  const sorts = { new: "p.created_at DESC", price_asc: "(CASE WHEN p.deal_price IS NOT NULL AND p.deal_ends > now() THEN p.deal_price ELSE p.price END) ASC", price_desc: "(CASE WHEN p.deal_price IS NOT NULL AND p.deal_ends > now() THEN p.deal_price ELSE p.price END) DESC", rating: "(p.rating_sum::float / GREATEST(p.rating_count,1)) DESC, p.rating_count DESC", popular: "p.sold DESC, p.created_at DESC" };
  const page = Math.max(0, Math.min(200, Number(req.query.page) || 0)), size = 24;
  let orderBy = sorts[req.query.sort] || sorts.popular;
  if (q && !sorts[req.query.sort]) { args.push(q + "%"); orderBy = `(lower(p.title) LIKE $${args.length}) DESC, ` + sorts.popular; }
  const sql = `${SELECT} WHERE ${where.join(" AND ")} ORDER BY ${orderBy} OFFSET ${page * size} LIMIT ${size + 1}`;
  const { rows } = await pool.query(sql, args);
  res.json({ products: rows.slice(0, size).map((r) => card(r, shop.STATES.includes(req.query.ship) ? req.query.ship : null)), more: rows.length > size });
}));

router.get("/suggest", wrap(async (req, res) => {
  const q = clean(req.query.q, 40).toLowerCase().replace(/[%_\\]/g, "");
  if (q.length < 1) return res.json({ products: [], categories: [], shops: [] });
  const { rows } = await pool.query(`SELECT DISTINCT ON (lower(p.title)) p.id, p.title, p.category FROM oja_products p JOIN oja_shops s ON s.id=p.shop_id WHERE ${LIVE} AND p.stock > 0 AND lower(p.title) LIKE $1 ORDER BY lower(p.title), p.sold DESC LIMIT 12`, [q.length < 3 ? q + "%" : "%" + q + "%"]);
  const { rows: sh } = await pool.query("SELECT name, slug FROM oja_shops WHERE active AND lower(name) LIKE $1 AND EXISTS (SELECT 1 FROM oja_products p WHERE p.shop_id=oja_shops.id AND p.active AND NOT p.hidden) LIMIT 3", ["%" + q + "%"]);
  res.json({ products: rows.sort((a, b) => (a.title.toLowerCase().startsWith(q) ? 0 : 1) - (b.title.toLowerCase().startsWith(q) ? 0 : 1)).slice(0, 6).map((r) => ({ id: r.id, title: r.title })),
    categories: shop.CATEGORIES.filter(([id, name]) => name.toLowerCase().includes(q)).slice(0, 3).map(([id, name, icon]) => ({ id, name, icon })), shops: sh });
}));
router.get("/products/:id", wrap(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const { rows } = await pool.query(`${SELECT} WHERE p.id=$1 AND ${LIVE}`, [id]);
  if (!rows[0]) return res.status(404).json({ error: "This product is not available." });
  const p = rows[0];
  const { rows: rev } = await pool.query("SELECT name, rating, text, created_at FROM oja_reviews WHERE product_id=$1 ORDER BY created_at DESC LIMIT 20", [id]);
  const { rows: sc } = await pool.query("SELECT count(*)::int n FROM oja_products WHERE shop_id=$1 AND active AND NOT hidden", [p.shop_id]);
  const state = shop.STATES.includes(req.query.state) ? req.query.state : null;
  let canReview = false;
  if (req.user) { const { rows: d } = await pool.query("SELECT 1 FROM oja_order_items i JOIN oja_orders o ON o.id=i.order_id WHERE o.user_id=$1 AND i.product_id=$2 AND i.fulfilment='delivered' LIMIT 1", [req.user.id, id]); canReview = d.length > 0; }
  res.json({ product: { ...card(p), description: p.description, images: p.images }, shop: { id: p.shop_id, name: p.shop_name, state: p.shop_state, verified: p.shop_verified, slug: p.shop_slug, products: sc[0].n },
    delivery: state ? shop.shipping(p.shop_state, state, p.price) : null, reviews: rev.map((r) => ({ name: r.name || "Buyer", rating: r.rating, text: r.text, date: r.created_at })), canReview });
}));

router.get("/shops", wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT s.id, s.name, s.slug, s.city, s.state, s.about, s.verified, count(p.id)::int products FROM oja_shops s JOIN oja_products p ON p.shop_id=s.id AND p.active AND NOT p.hidden AND p.stock > 0 WHERE s.active GROUP BY s.id ORDER BY s.verified DESC, count(p.id) DESC, s.created_at DESC LIMIT 60`);
  res.json({ shops: rows });
}));
router.get("/shops/:slug", wrap(async (req, res) => {
  const { rows } = await pool.query("SELECT id, name, slug, city, state, about, verified, created_at FROM oja_shops WHERE slug=$1 AND active", [String(req.params.slug)]);
  if (!rows[0]) return res.status(404).json({ error: "Shop not found." });
  res.json({ shop: rows[0] });
}));

// ---------- pricing a basket (never trusts prices from the phone) ----------
async function priceBasket(db, items, state, couponCode, { lock = false } = {}) {
  if (!Array.isArray(items) || !items.length) throw bad("Your cart is empty.");
  if (items.length > 40) throw bad("That is too many different items in one order.");
  const want = new Map();
  for (const it of items) { const id = Number(it.id), qty = Number(it.qty); if (!Number.isInteger(id) || !Number.isInteger(qty) || qty < 1 || qty > 20) throw bad("One of the quantities is not valid."); want.set(id, (want.get(id) || 0) + qty); }
  const { rows } = await db.query(`${SELECT} WHERE p.id = ANY($1) ${lock ? "ORDER BY p.id FOR UPDATE OF p" : ""}`, [[...want.keys()]]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const lines = [], problems = [];
  for (const [id, qty] of want) {
    const p = byId.get(id);
    if (!p || !p.active || p.hidden) { problems.push({ id, error: "This item is no longer available." }); continue; }
    const pr = shop.priceNow(p);
    const ok = p.stock >= qty;
    if (!ok) problems.push({ id, error: p.stock ? `Only ${p.stock} left.` : "Sold out." });
    lines.push({ id, title: p.title, price: pr.price, qty, image: (p.images || [])[0] || null, shopId: p.shop_id, shopName: p.shop_name, shopState: p.shop_state, stock: p.stock, ok, deal: pr.deal });
  }
  const perShop = new Map();
  for (const l of lines) { const s = perShop.get(l.shopId) || { shopId: l.shopId, name: l.shopName, state: l.shopState, subtotal: 0 }; s.subtotal += l.price * l.qty; perShop.set(l.shopId, s); }
  const shops = [...perShop.values()].map((s) => ({ ...s, ...shop.shipping(s.state, state, s.subtotal) }));
  const subtotal = shops.reduce((a, s) => a + s.subtotal, 0), shippingTotal = shops.reduce((a, s) => a + s.fee, 0);
  let discount = 0, coupon = null;
  const code = clean(couponCode, 30).toUpperCase();
  if (code) {
    const { rows: c } = await db.query("SELECT * FROM oja_coupons WHERE code=$1", [code]);
    const r = shop.couponDiscount(c[0], subtotal);
    if (r.error) coupon = { code, ok: false, error: r.error }; else { discount = r.discount; coupon = { code, ok: true, discount }; }
  }
  return { lines, shops, subtotal, shipping: shippingTotal, discount, total: subtotal + shippingTotal - discount, coupon, problems };
}

router.post("/checkout/quote", wrap(async (req, res) => {
  const state = shop.STATES.includes(req.body.state) ? req.body.state : null;
  res.json(await priceBasket(pool, req.body.items, state, req.body.coupon));
}));

// ---------- orders ----------
async function restock(db, orderId) {
  const { rows } = await db.query("SELECT product_id, qty FROM oja_order_items WHERE order_id=$1 AND fulfilment <> 'cancelled' AND product_id IS NOT NULL", [orderId]);
  for (const r of rows) await db.query("UPDATE oja_products SET stock = stock + $2 WHERE id=$1", [r.product_id, r.qty]);
  await db.query("UPDATE oja_order_items SET fulfilment='cancelled' WHERE order_id=$1", [orderId]);
  await db.query("UPDATE oja_orders SET status='cancelled' WHERE id=$1", [orderId]);
}
// Card orders nobody paid for within 30 minutes give their stock back.
async function expireUnpaid() {
  const { rows } = await pool.query("SELECT id FROM oja_orders WHERE status='pending_payment' AND created_at < now() - interval '30 minutes'");
  for (const o of rows) { const c = await pool.connect(); try { await c.query("BEGIN"); await restock(c, o.id); await c.query("COMMIT"); } catch (e) { await c.query("ROLLBACK"); } finally { c.release(); } }
}

router.post("/orders", needUser, orderLimit, wrap(async (req, res) => {
  if (!req.user.verified) throw fail(403, "Please confirm your email first. Open the Me tab and enter the code we sent.");
  const a = req.body.address || {};
  const addr = { name: clean(a.name, 80), phone: clean(a.phone, 20), street: clean(a.street, 160), city: clean(a.city, 60), state: String(a.state || "") };
  if (addr.name.length < 2) throw bad("Enter the name of the person receiving the order.");
  if (!/^\+?[0-9 ]{10,16}$/.test(addr.phone)) throw bad("Enter a phone number the rider can call.");
  if (addr.street.length < 5) throw bad("Enter the street address.");
  if (addr.city.length < 2) throw bad("Enter the town or city.");
  if (!shop.STATES.includes(addr.state)) throw bad("Choose your state.");
  const pick = String(req.body.method || "");
  const provider = pick === "flutterwave" ? "flutterwave" : pick === "card" || pick === "paystack" ? "paystack" : null;
  const method = provider ? "card" : pick === "cod" ? "cod" : null;
  if (!method) throw bad("Choose how you want to pay.");
  const gate = provider === "flutterwave" ? flutterwave : paystack;
  if (method === "card" && !gate.configured()) throw fail(503, "That payment option is not switched on yet. Please choose another way to pay.");
  await expireUnpaid();
  const c = await pool.connect();
  let order;
  try {
    await c.query("BEGIN");
    const q = await priceBasket(c, req.body.items, addr.state, req.body.coupon, { lock: true });
    if (q.problems.length) { await c.query("ROLLBACK"); throw Object.assign(bad("Some items changed. Please check your cart."), { problems: q.problems }); }
    if (q.coupon && !q.coupon.ok) throw bad(q.coupon.error);
    if (q.coupon) { const { rowCount } = await c.query("UPDATE oja_coupons SET used = used + 1 WHERE code=$1 AND (max_uses IS NULL OR used < max_uses)", [q.coupon.code]); if (!rowCount) throw bad("That code has been used up."); }
    const ref = method === "card" ? (provider === "flutterwave" ? "flw_" : "pst_") + crypto.randomBytes(9).toString("base64url") : null;
    const { rows } = await c.query(`INSERT INTO oja_orders (user_id, status, method, ref, subtotal, shipping, discount, total, coupon, ship_name, ship_phone, ship_street, ship_city, ship_state, email)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [req.user.id, method === "card" ? "pending_payment" : "placed", method, ref, q.subtotal, q.shipping, q.discount, q.total, q.coupon ? q.coupon.code : null, addr.name, addr.phone, addr.street, addr.city, addr.state, req.user.email]);
    order = rows[0];
    for (const l of q.lines) {
      await c.query("UPDATE oja_products SET stock = stock - $2 WHERE id=$1", [l.id, l.qty]);
      await c.query("INSERT INTO oja_order_items (order_id, product_id, shop_id, title, price, qty, image) VALUES ($1,$2,$3,$4,$5,$6,$7)", [order.id, l.id, l.shopId, l.title, l.price, l.qty, l.image]);
    }
    await c.query("COMMIT");
  } catch (e) { try { await c.query("ROLLBACK"); } catch {} throw e; } finally { c.release(); }
  if (method === "card") {
    try {
      const base = process.env.PUBLIC_URL || req.get("Origin") || "";
      const init = await gate.initialize({ email: req.user.email, name: addr.name, amount: order.total, reference: order.ref, callback: `${base}/#/pay/${order.id}` });
      return res.status(201).json({ id: order.id, pay: init.authorization_url });
    } catch (e) {
      const c2 = await pool.connect(); try { await c2.query("BEGIN"); await restock(c2, order.id); await c2.query("COMMIT"); } catch { await c2.query("ROLLBACK"); } finally { c2.release(); }
      throw fail(502, "Could not start the payment. Nothing was charged. Please try again.");
    }
  }
  res.status(201).json({ id: order.id });
}));

async function markPaid(orderId, amountKobo) {
  const { rows } = await pool.query("UPDATE oja_orders SET status='placed', paid=true WHERE id=$1 AND status='pending_payment' AND total=$2 RETURNING id", [orderId, amountKobo]);
  return rows.length > 0;
}
router.post("/orders/:id/verify", needUser, wrap(async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM oja_orders WHERE id=$1 AND user_id=$2", [Number(req.params.id) || 0, req.user.id]);
  const o = rows[0]; if (!o) return res.status(404).json({ error: "Order not found." });
  if (o.status === "pending_payment" && o.ref) {
    const t = await (o.ref.startsWith("flw_") ? flutterwave : paystack).verify(o.ref, o.total);
    if (t.status === "success" && Number(t.amount) === o.total) await markPaid(o.id, o.total);
  }
  const { rows: now } = await pool.query("SELECT status, paid FROM oja_orders WHERE id=$1", [o.id]);
  res.json({ status: now[0].status, paid: now[0].paid });
}));
// Paystack tells us itself when a payment succeeds, even if the buyer closed the page.
router.post("/flutterwave/webhook", wrap(async (req, res) => {
  if (!flutterwave.validSignature(req.get("verif-hash"))) return res.sendStatus(401);
  const d = (req.body || {}).data || {};
  if (d.tx_ref && String(d.tx_ref).startsWith("flw_")) {
    const { rows } = await pool.query("SELECT id, total, ref FROM oja_orders WHERE ref=$1", [String(d.tx_ref)]);
    if (rows[0]) { const t = await flutterwave.verify(rows[0].ref, rows[0].total); if (t.status === "success" && t.amount === rows[0].total) await markPaid(rows[0].id, rows[0].total); }
  }
  res.sendStatus(200);
}));
router.post("/paystack/webhook", wrap(async (req, res) => {
  if (!paystack.validSignature(req.rawBody, req.get("x-paystack-signature"))) return res.sendStatus(401);
  const ev = req.body || {};
  if (ev.event === "charge.success" && ev.data && ev.data.reference) {
    const { rows } = await pool.query("SELECT id, total FROM oja_orders WHERE ref=$1", [String(ev.data.reference)]);
    if (rows[0] && Number(ev.data.amount) === rows[0].total) await markPaid(rows[0].id, rows[0].total);
  }
  res.sendStatus(200);
}));

async function orderOut(o, items, extra = {}) {
  return { id: o.id, status: shop.orderStatus(o, items), rawStatus: o.status, method: o.method, paid: o.paid, subtotal: o.subtotal, shipping: o.shipping, discount: o.discount, total: o.total, coupon: o.coupon, createdAt: o.created_at,
    address: { name: o.ship_name, phone: o.ship_phone, street: o.ship_street, city: o.ship_city, state: o.ship_state },
    items: items.map((i) => ({ id: i.id, productId: i.product_id, title: i.title, price: i.price, qty: i.qty, image: i.image, fulfilment: i.fulfilment })), ...extra };
}
router.get("/orders", needUser, wrap(async (req, res) => {
  await expireUnpaid();
  const { rows } = await pool.query("SELECT * FROM oja_orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50", [req.user.id]);
  const { rows: items } = await pool.query("SELECT * FROM oja_order_items WHERE order_id = ANY($1) ORDER BY id", [rows.map((o) => o.id)]);
  res.json({ orders: await Promise.all(rows.map((o) => orderOut(o, items.filter((i) => i.order_id === o.id)))) });
}));
router.get("/orders/:id", needUser, wrap(async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM oja_orders WHERE id=$1 AND user_id=$2", [Number(req.params.id) || 0, req.user.id]);
  if (!rows[0]) return res.status(404).json({ error: "Order not found." });
  const { rows: items } = await pool.query("SELECT * FROM oja_order_items WHERE order_id=$1 ORDER BY id", [rows[0].id]);
  res.json({ order: await orderOut(rows[0], items) });
}));
router.post("/orders/:id/cancel", needUser, wrap(async (req, res) => {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query("SELECT * FROM oja_orders WHERE id=$1 AND user_id=$2 FOR UPDATE", [Number(req.params.id) || 0, req.user.id]);
    const o = rows[0]; if (!o) { await c.query("ROLLBACK"); return res.status(404).json({ error: "Order not found." }); }
    const { rows: items } = await c.query("SELECT fulfilment FROM oja_order_items WHERE order_id=$1", [o.id]);
    if (o.status === "cancelled") throw bad("This order is already cancelled.");
    if (items.some((i) => i.fulfilment !== "placed")) throw bad("A seller has already shipped part of this order, so it cannot be cancelled here.");
    if (o.paid) throw bad("This order is already paid for. Please contact support to cancel and get a refund.");
    await restock(c, o.id); await c.query("COMMIT");
    res.json({ ok: true });
  } catch (e) { try { await c.query("ROLLBACK"); } catch {} throw e; } finally { c.release(); }
}));

// ---------- reviews and reports ----------
router.post("/products/:id/reviews", needUser, slow, wrap(async (req, res) => {
  const id = Number(req.params.id) || 0, rating = intIn(req.body.rating, 1, 5, "Choose 1 to 5 stars.");
  const { rows: d } = await pool.query("SELECT 1 FROM oja_order_items i JOIN oja_orders o ON o.id=i.order_id WHERE o.user_id=$1 AND i.product_id=$2 AND i.fulfilment='delivered' LIMIT 1", [req.user.id, id]);
  if (!d.length) throw fail(403, "Only people who received this item can review it.");
  await pool.query(`INSERT INTO oja_reviews (product_id, user_id, name, rating, text) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (product_id, user_id) DO UPDATE SET rating=EXCLUDED.rating, text=EXCLUDED.text, name=EXCLUDED.name`, [id, req.user.id, clean(req.user.name, 30).split(" ")[0] || "Buyer", rating, cleanBlock(req.body.text, 600)]);
  await pool.query("UPDATE oja_products SET rating_sum=(SELECT COALESCE(sum(rating),0) FROM oja_reviews WHERE product_id=$1), rating_count=(SELECT count(*) FROM oja_reviews WHERE product_id=$1) WHERE id=$1", [id]);
  res.json({ ok: true });
}));
router.post("/products/:id/report", needUser, slow, wrap(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const { rows } = await pool.query("SELECT id FROM oja_products WHERE id=$1", [id]);
  if (!rows.length) return res.status(404).json({ error: "Not found." });
  const who = "u" + req.user.id;
  const { rows: dup } = await pool.query("SELECT 1 FROM oja_reports WHERE product_id=$1 AND reporter=$2 AND NOT resolved", [id, who]);
  if (!dup.length) await pool.query("INSERT INTO oja_reports (product_id, reporter, reason) VALUES ($1,$2,$3)", [id, who, clean(req.body.reason, 140)]);
  const { rows: c } = await pool.query("SELECT count(DISTINCT reporter)::int n FROM oja_reports WHERE product_id=$1 AND NOT resolved", [id]);
  if (c[0].n >= 3) await pool.query("UPDATE oja_products SET hidden=true WHERE id=$1", [id]);
  res.json({ ok: true });
}));

// ---------- selling ----------
const slugify = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "shop";
router.post("/seller/shop", needUser, slow, wrap(async (req, res) => {
  if (!req.user.verified) throw fail(403, "Please confirm your email first. Open the Me tab and enter the code we sent.");
  const name = clean(req.body.name, 50), city = clean(req.body.city, 50), state = String(req.body.state || ""), phone = clean(req.body.phone, 20);
  if (name.length < 3) throw bad("Give your shop a name of at least 3 letters.");
  if (city.length < 2) throw bad("Enter the town or city you ship from.");
  if (!shop.STATES.includes(state)) throw bad("Choose the state you ship from.");
  if (!/^\+?[0-9 ]{10,16}$/.test(phone)) throw bad("Enter a phone number buyers and riders can call.");
  const { rows: ex } = await pool.query("SELECT id FROM oja_shops WHERE user_id=$1", [req.user.id]);
  if (ex.length) throw bad("You already have a shop.");
  let slug = slugify(name);
  for (let i = 0; ; i++) { const s = i ? slug + "-" + (i + 1) : slug; const { rows } = await pool.query("SELECT 1 FROM oja_shops WHERE slug=$1", [s]); if (!rows.length) { slug = s; break; } }
  const { rows } = await pool.query("INSERT INTO oja_shops (user_id, name, slug, city, state, phone, about) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *", [req.user.id, name, slug, city, state, phone, cleanBlock(req.body.about, 300)]);
  res.status(201).json({ shop: rows[0] });
}));
router.get("/seller/me", needUser, wrap(async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM oja_shops WHERE user_id=$1", [req.user.id]);
  if (!rows[0]) return res.json({ shop: null });
  const s = rows[0];
  const { rows: st } = await pool.query(`SELECT
    count(*) FILTER (WHERE i.fulfilment='placed' AND o.status='placed')::int to_ship,
    COALESCE(sum(i.price*i.qty) FILTER (WHERE i.fulfilment='delivered'),0)::bigint delivered,
    COALESCE(sum(i.price*i.qty) FILTER (WHERE i.fulfilment IN ('placed','shipped') AND o.status='placed'),0)::bigint pending
    FROM oja_order_items i JOIN oja_orders o ON o.id=i.order_id WHERE i.shop_id=$1`, [s.id]);
  const { rows: pc } = await pool.query("SELECT count(*)::int n FROM oja_products WHERE shop_id=$1 AND active", [s.id]);
  const gross = Number(st[0].delivered), fee = Math.round(gross * shop.COMMISSION);
  res.json({ shop: s, stats: { toShip: st[0].to_ship, products: pc[0].n, delivered: gross, commission: fee, earned: gross - fee, pending: Number(st[0].pending) } });
}));
router.get("/seller/products", needSeller, wrap(async (req, res) => {
  const { rows } = await pool.query(`${SELECT} WHERE p.shop_id=$1 AND p.active ORDER BY p.created_at DESC`, [req.shop.id]);
  res.json({ products: rows.map((p) => ({ ...card(p), description: p.description, images: p.images, hidden: p.hidden, basePrice: p.price, wasPrice: p.was_price, dealPrice: p.deal_price })) });
}));
async function productFields(req) {
  const b = req.body, title = clean(b.title, 120);
  if (title.length < 3) throw bad("Give the product a title of at least 3 letters.");
  if (!shop.CATEGORY_IDS.includes(b.category)) throw bad("Choose a category.");
  const price = intIn(b.price, 50, 100000000, "Enter a price in naira (at least ₦50).") * 100;
  const was = b.wasPrice ? intIn(b.wasPrice, 51, 100000000, "The old price must be a whole number of naira.") * 100 : null;
  if (was != null && was <= price) throw bad("The old price must be higher than the price.");
  let deal = null, dealEnds = null;
  if (b.dealPrice) { deal = intIn(b.dealPrice, 50, 100000000, "Enter the deal price in naira.") * 100; if (deal >= price) throw bad("The deal price must be lower than the normal price."); dealEnds = new Date(Date.now() + intIn(b.dealHours || 24, 1, 168, "A deal can last 1 to 168 hours.") * 3600000); }
  const stock = intIn(b.stock, 0, 100000, "Enter how many you have in stock.");
  const imgs = (Array.isArray(b.images) ? b.images : []).map(Number).filter(Number.isInteger).slice(0, 6);
  if (imgs.length) { const { rows } = await pool.query("SELECT id FROM oja_images WHERE id = ANY($1) AND shop_id=$2", [imgs, req.shop.id]); if (rows.length !== new Set(imgs).size) throw bad("One of the photos is not yours."); }
  if (!imgs.length) throw bad("Add at least one photo. Buyers do not trust listings without photos.");
  return { title, description: cleanBlock(b.description, 2000), category: b.category, price, was, deal, dealEnds, stock, imgs: [...new Set(imgs)] };
}
router.post("/seller/products", needSeller, slow, wrap(async (req, res) => {
  const f = await productFields(req);
  const { rows } = await pool.query("INSERT INTO oja_products (shop_id,title,description,category,price,was_price,deal_price,deal_ends,stock,images) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id", [req.shop.id, f.title, f.description, f.category, f.price, f.was, f.deal, f.dealEnds, f.stock, f.imgs]);
  res.status(201).json({ id: rows[0].id });
}));
router.put("/seller/products/:id", needSeller, wrap(async (req, res) => {
  const f = await productFields(req), id = Number(req.params.id) || 0;
  const { rowCount } = await pool.query("UPDATE oja_products SET title=$3,description=$4,category=$5,price=$6,was_price=$7,deal_price=$8,deal_ends=$9,stock=$10,images=$11 WHERE id=$1 AND shop_id=$2 AND active", [id, req.shop.id, f.title, f.description, f.category, f.price, f.was, f.deal, f.dealEnds, f.stock, f.imgs]);
  if (!rowCount) return res.status(404).json({ error: "Product not found." });
  res.json({ ok: true });
}));
router.delete("/seller/products/:id", needSeller, wrap(async (req, res) => {
  await pool.query("UPDATE oja_products SET active=false WHERE id=$1 AND shop_id=$2", [Number(req.params.id) || 0, req.shop.id]);
  res.json({ ok: true });
}));
router.get("/seller/orders", needSeller, wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT i.*, o.ship_name, o.ship_phone, o.ship_street, o.ship_city, o.ship_state, o.method, o.paid, o.created_at order_date
    FROM oja_order_items i JOIN oja_orders o ON o.id=i.order_id WHERE i.shop_id=$1 AND o.status='placed' ORDER BY (i.fulfilment='placed') DESC, o.created_at DESC LIMIT 200`, [req.shop.id]);
  res.json({ items: rows.map((r) => ({ id: r.id, orderId: r.order_id, title: r.title, price: r.price, qty: r.qty, image: r.image, fulfilment: r.fulfilment, method: r.method, paid: r.paid, date: r.order_date,
    ship: { name: r.ship_name, phone: r.ship_phone, street: r.ship_street, city: r.ship_city, state: r.ship_state } })) });
}));
router.post("/seller/items/:id/status", needSeller, wrap(async (req, res) => {
  const to = req.body.status, next = { shipped: "placed", delivered: "shipped" }[to];
  if (!next) throw bad("Choose shipped or delivered.");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query(`SELECT i.*, o.status ostatus FROM oja_order_items i JOIN oja_orders o ON o.id=i.order_id WHERE i.id=$1 AND i.shop_id=$2 FOR UPDATE OF i`, [Number(req.params.id) || 0, req.shop.id]);
    const it = rows[0]; if (!it) { await c.query("ROLLBACK"); return res.status(404).json({ error: "Order item not found." }); }
    if (it.ostatus !== "placed") throw bad("This order is not active.");
    if (it.fulfilment !== next) throw bad(to === "shipped" ? "This item was already handled." : "Mark it as shipped first.");
    await c.query("UPDATE oja_order_items SET fulfilment=$2 WHERE id=$1", [it.id, to]);
    if (to === "delivered") {
      if (it.product_id) await c.query("UPDATE oja_products SET sold = sold + $2 WHERE id=$1", [it.product_id, it.qty]);
      const { rows: left } = await c.query("SELECT 1 FROM oja_order_items WHERE order_id=$1 AND fulfilment NOT IN ('delivered','cancelled')", [it.order_id]);
      const { rows: o } = await c.query("SELECT method FROM oja_orders WHERE id=$1", [it.order_id]);
      if (!left.length && o[0].method === "cod") await c.query("UPDATE oja_orders SET paid=true WHERE id=$1", [it.order_id]);
    }
    await c.query("COMMIT"); res.json({ ok: true });
  } catch (e) { try { await c.query("ROLLBACK"); } catch {} throw e; } finally { c.release(); }
}));

// ---------- admin (confirmed email listed in ADMIN_EMAILS) ----------
router.get("/admin/overview", needAdmin, wrap(async (req, res) => {
  const q = (sql) => pool.query(sql).then((r) => r.rows[0]);
  const [u, s, p, o, g] = await Promise.all([q("SELECT count(*)::int n FROM oja_users"), q("SELECT count(*)::int n, count(*) FILTER (WHERE verified)::int v FROM oja_shops"), q("SELECT count(*)::int n FROM oja_products WHERE active"), q("SELECT count(*)::int n FROM oja_orders WHERE status='placed'"), q("SELECT COALESCE(sum(total),0)::bigint t FROM oja_orders WHERE status='placed'")]);
  res.json({ users: u.n, shops: s.n, verifiedShops: s.v, products: p.n, orders: o.n, gmv: Number(g.t) });
}));
router.get("/admin/shops", needAdmin, wrap(async (req, res) => {
  const { rows } = await pool.query("SELECT s.id, s.name, s.city, s.state, s.phone, s.verified, s.active, u.email, (SELECT count(*)::int FROM oja_products p WHERE p.shop_id=s.id AND p.active) products FROM oja_shops s JOIN oja_users u ON u.id=s.user_id ORDER BY s.verified, s.created_at DESC LIMIT 200");
  res.json({ shops: rows });
}));
router.post("/admin/shops/:id", needAdmin, wrap(async (req, res) => {
  const id = Number(req.params.id) || 0;
  if (typeof req.body.verified === "boolean") await pool.query("UPDATE oja_shops SET verified=$2 WHERE id=$1", [id, req.body.verified]);
  if (typeof req.body.active === "boolean") await pool.query("UPDATE oja_shops SET active=$2 WHERE id=$1", [id, req.body.active]);
  res.json({ ok: true });
}));
router.get("/admin/reports", needAdmin, wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT p.id, p.title, p.hidden, s.name shop, count(DISTINCT r.reporter)::int people, array_agg(DISTINCT NULLIF(r.reason,'')) reasons FROM oja_reports r JOIN oja_products p ON p.id=r.product_id JOIN oja_shops s ON s.id=p.shop_id WHERE NOT r.resolved GROUP BY p.id, s.name ORDER BY people DESC LIMIT 100`);
  res.json({ reports: rows.map((r) => ({ ...r, reasons: (r.reasons || []).filter(Boolean) })) });
}));
router.post("/admin/reports/resolve", needAdmin, wrap(async (req, res) => {
  const id = Number(req.body.id) || 0, action = req.body.action;
  if (!["hide", "restore"].includes(action)) throw bad("Unknown action.");
  await pool.query("UPDATE oja_products SET hidden=$2 WHERE id=$1", [id, action === "hide"]);
  await pool.query("UPDATE oja_reports SET resolved=true WHERE product_id=$1", [id]);
  res.json({ ok: true });
}));
router.get("/admin/coupons", needAdmin, wrap(async (req, res) => { const { rows } = await pool.query("SELECT * FROM oja_coupons ORDER BY code"); res.json({ coupons: rows }); }));
router.post("/admin/coupons", needAdmin, wrap(async (req, res) => {
  const code = clean(req.body.code, 30).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length < 3) throw bad("The code needs at least 3 letters or numbers.");
  const percent = req.body.percent ? intIn(req.body.percent, 1, 90, "Percent must be 1 to 90.") : null;
  const amount = !percent && req.body.amount ? intIn(req.body.amount, 1, 10000000, "Enter the discount in naira.") * 100 : null;
  if (!percent && !amount) throw bad("Give either a percent or an amount off.");
  const days = req.body.days ? intIn(req.body.days, 1, 365, "Days must be 1 to 365.") : null;
  await pool.query(`INSERT INTO oja_coupons (code, percent, amount, min_spend, max_uses, expires_at, active) VALUES ($1,$2,$3,$4,$5,$6,true)
    ON CONFLICT (code) DO UPDATE SET percent=EXCLUDED.percent, amount=EXCLUDED.amount, min_spend=EXCLUDED.min_spend, max_uses=EXCLUDED.max_uses, expires_at=EXCLUDED.expires_at, active=true`,
    [code, percent, amount, (Number(req.body.minSpend) || 0) * 100, req.body.maxUses ? intIn(req.body.maxUses, 1, 1000000, "Max uses is not valid.") : null, days ? new Date(Date.now() + days * 86400000) : null]);
  res.status(201).json({ code });
}));

module.exports = { router };
