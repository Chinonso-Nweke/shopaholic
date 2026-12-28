// API test on a throwaway database. Products and people below are made-up test data.
const { spawn } = require("child_process");
const { Pool } = require("pg");
const DB = process.env.TEST_DATABASE_URL || "postgres://postgres@localhost:5499/oja_test";
const PORT = 3393, base = `http://localhost:${PORT}/api`;
let fails = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FAIL ") + m); if (!c) fails++; };
const bearer = (t) => ({ Authorization: "Bearer " + t });
async function call(method, path, body, token) {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? bearer(token) : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch {}
  return { s: r.status, j };
}
const PNG = "data:image/png;base64," + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200, 1)]).toString("base64");
(async () => {
  const pool = new Pool({ connectionString: DB });
  const srv = spawn("node", ["src/server.js"], { env: { ...process.env, DATABASE_URL: DB, DEVICE_SALT: "t", AUTH_LIMIT: "1000", MAIL_LIMIT: "1000", ORDER_LIMIT: "1000", ADMIN_EMAILS: "boss@example.com", PAYSTACK_FAKE: "1", FLW_FAKE: "1", PUBLIC_URL: "http://x", PORT: String(PORT) }, stdio: ["ignore", "pipe", "inherit"] });
  let log = ""; srv.stdout.on("data", (d) => { log += d; });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base + "/health")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  await pool.query("TRUNCATE oja_users, oja_shops, oja_coupons RESTART IDENTITY CASCADE");
  const lastCode = () => (log.match(/confirmation code is (\d{6})/g) || []).pop().match(/\d{6}/)[0];
  const signup = async (email, name = "Test") => { const r = await call("POST", "/auth/signup", { email, password: "test password 1", name }); await new Promise((x) => setTimeout(x, 250)); const t = r.j.token; await call("POST", "/auth/verify", { code: lastCode() }, t); return t; };

  ok((await call("GET", "/health")).j.card === true, "health says card payment is on (test mode)");
  let r = await call("GET", "/meta"); ok(r.j.categories.length >= 10 && r.j.states.includes("Enugu"), "categories and states");

  // ---- seller ----
  const seller = await signup("seller@example.com", "Ada Seller");
  r = await call("POST", "/seller/shop", { name: "ab", city: "Enugu", state: "Enugu", phone: "08011112222" }, seller); ok(r.s === 400, "bad shop name refused");
  r = await call("POST", "/seller/shop", { name: "Ada Gadgets", city: "Enugu", state: "Enugu", phone: "08011112222" }, seller); ok(r.s === 201 && r.j.shop.slug === "ada-gadgets", "seller opens a shop");
  const unconfirmed = (await call("POST", "/auth/signup", { email: "raw@example.com", password: "test password 1" })).j.token;
  r = await call("POST", "/seller/shop", { name: "Raw Shop", city: "Enugu", state: "Enugu", phone: "08011112222" }, unconfirmed); ok(r.s === 403, "unconfirmed email cannot open a shop");
  r = await call("POST", "/seller/images", { dataUrl: "data:image/png;base64,AAAA" }, seller); ok(r.s === 400, "fake photo refused");
  r = await call("POST", "/seller/images", { dataUrl: PNG }, seller); ok(r.s === 201, "photo uploaded"); const img = r.j.id;
  r = await call("GET", "/img/" + img); ok(r.s === 200, "photo is public");
  const prod = { title: "Test Phone Case", description: "Strong case", category: "phones", price: 2000, stock: 5, images: [img] };
  r = await call("POST", "/seller/products", { ...prod, images: [] }, seller); ok(r.s === 400, "product needs a photo");
  r = await call("POST", "/seller/products", { ...prod, price: "abc" }, seller); ok(r.s === 400, "bad price refused");
  r = await call("POST", "/seller/products", { ...prod, wasPrice: 1000 }, seller); ok(r.s === 400, "old price must be higher");
  r = await call("POST", "/seller/products", prod, seller); ok(r.s === 201, "product created"); const p1 = r.j.id;
  r = await call("POST", "/seller/products", { ...prod, title: "Test Deal Charger", price: 10000, dealPrice: 6000, dealHours: 12, stock: 2 }, seller); const p2 = r.j.id;
  const other = await signup("other@example.com", "Other Seller");
  await call("POST", "/seller/shop", { name: "Lagos Mart", city: "Ikeja", state: "Lagos", phone: "08033334444" }, other);
  r = await call("POST", "/seller/images", { dataUrl: PNG }, other); const img2 = r.j.id;
  r = await call("POST", "/seller/products", { ...prod, images: [img] }, other); ok(r.s === 400, "cannot use another shop's photo");
  r = await call("POST", "/seller/products", { ...prod, title: "Lagos Bag", category: "fashion", price: 60000, images: [img2], stock: 10 }, other); const p3 = r.j.id;

  // ---- browsing ----
  r = await call("GET", "/products"); ok(r.j.products.length === 3, "all three products listed");
  r = await call("GET", "/products?q=charger"); ok(r.j.products.length === 1 && r.j.products[0].deal === true && r.j.products[0].price === 600000, "search finds the deal at the deal price: " + (r.j.products[0] || {}).price);
  r = await call("GET", "/products?deal=1"); ok(r.j.products.length === 1, "deals tab");
  r = await call("GET", "/products?cat=fashion"); ok(r.j.products.length === 1 && r.j.products[0].shop.state === "Lagos", "category filter");
  r = await call("GET", "/products?state=Enugu"); ok(r.j.products.length === 2, "local sellers filter");
  r = await call("GET", "/products?sort=price_asc"); ok(r.j.products[0].price === 200000, "sort by price");
  r = await call("GET", `/products/${p1}?state=Enugu`); ok(r.j.delivery.tier === "same-state" && r.j.delivery.fee === 150000, "delivery estimate from the seller's state");
  r = await call("GET", `/products/${p1}?state=Kano`); ok(r.j.delivery.tier === "far", "far delivery costs more");

  // ---- basket and checkout ----
  r = await call("POST", "/checkout/quote", { items: [{ id: p1, qty: 2 }, { id: p3, qty: 1 }], state: "Enugu" });
  ok(r.j.subtotal === 6400000, "subtotal is computed on the server: " + r.j.subtotal);
  ok(r.j.shops.length === 2 && r.j.shipping === 150000 && r.j.shops.find((x) => x.state === "Lagos").free, "one parcel per seller, free delivery over ₦50,000: " + r.j.shipping);
  r = await call("POST", "/checkout/quote", { items: [{ id: p3, qty: 1 }], state: "Lagos" }); ok(r.j.shipping === 0, "a ₦60,000 basket from one seller ships free: " + r.j.shipping);
  r = await call("POST", "/checkout/quote", { items: [{ id: p1, qty: 99 }], state: "Enugu" }); ok(r.s === 400, "absurd quantity refused");
  r = await call("POST", "/checkout/quote", { items: [{ id: p1, qty: 9 }], state: "Enugu" }); ok(r.j.problems.length === 1 && /Only 5/.test(r.j.problems[0].error), "not enough stock is explained");
  const boss = await signup("boss@example.com", "Boss");
  r = await call("POST", "/admin/coupons", { code: "welcome10", percent: 10, minSpend: 1000, maxUses: 1 }, boss); ok(r.s === 201, "admin creates a coupon");
  r = await call("POST", "/admin/coupons", { code: "NOPE", percent: 10 }, seller); ok(r.s === 403, "others cannot make coupons");
  r = await call("POST", "/checkout/quote", { items: [{ id: p1, qty: 2 }], state: "Enugu", coupon: "welcome10" }); ok(r.j.coupon.ok && r.j.discount === 40000, "coupon takes 10% off goods: " + r.j.discount);
  r = await call("POST", "/checkout/quote", { items: [{ id: p1, qty: 1 }], state: "Enugu", coupon: "nothing" }); ok(r.j.coupon.ok === false, "unknown coupon explained");

  const buyer = await signup("buyer@example.com", "Chidi Buyer");
  const addr = { name: "Chidi", phone: "08055556666", street: "12 Test Road", city: "Enugu", state: "Enugu" };
  r = await call("POST", "/orders", { items: [{ id: p1, qty: 1 }], address: addr, method: "cod" }); ok(r.s === 401, "must be logged in to order");
  r = await call("POST", "/orders", { items: [{ id: p1, qty: 1 }], address: addr, method: "cod" }, unconfirmed); ok(r.s === 403, "must confirm email to order");
  r = await call("POST", "/orders", { items: [{ id: p1, qty: 1 }], address: { ...addr, phone: "12" }, method: "cod" }, buyer); ok(r.s === 400, "bad phone refused");
  r = await call("POST", "/orders", { items: [{ id: p1, qty: 2 }, { id: p2, qty: 1 }], address: addr, method: "cod", coupon: "WELCOME10" }, buyer); ok(r.s === 201, "pay-on-delivery order placed"); const o1 = r.j.id;
  r = await call("GET", `/products/${p1}`); const stockAfter = (await pool.query("SELECT stock FROM oja_products WHERE id=$1", [p1])).rows[0].stock; ok(stockAfter === 3, "stock went down: " + stockAfter);
  r = await call("POST", "/orders", { items: [{ id: p1, qty: 1 }], address: addr, method: "cod", coupon: "WELCOME10" }, buyer); ok(r.s === 400, "single-use coupon cannot be used twice");
  r = await call("GET", "/orders/" + o1, null, buyer); ok(r.j.order.total === r.j.order.subtotal + r.j.order.shipping - r.j.order.discount && r.j.order.status === "processing", "order totals add up: " + r.j.order.total);
  r = await call("GET", "/orders/" + o1, null, other); ok(r.s === 404, "other people cannot see my order");
  // two buyers racing for the last item
  const racer = await signup("racer@example.com", "Racer");
  const rs = await Promise.all([call("POST", "/orders", { items: [{ id: p2, qty: 1 }], address: addr, method: "cod" }, buyer), call("POST", "/orders", { items: [{ id: p2, qty: 1 }], address: addr, method: "cod" }, racer)]);
  ok(rs.filter((x) => x.s === 201).length === 1 && (await pool.query("SELECT stock FROM oja_products WHERE id=$1", [p2])).rows[0].stock === 0, "last item sells exactly once");
  const lost = rs.find((x) => x.s !== 201); ok(lost.s === 400 && lost.j.problems, "the other buyer is told it sold out");

  // ---- seller fulfilment and reviews ----
  r = await call("GET", "/seller/orders", null, seller); ok(r.j.items.length >= 2 && r.j.items[0].ship.city === "Enugu", "seller sees what to ship");
  const it = r.j.items.find((x) => x.orderId === o1 && x.title === "Test Phone Case");
  r = await call("POST", `/seller/items/${it.id}/status`, { status: "delivered" }, seller); ok(r.s === 400, "cannot deliver before shipping");
  r = await call("POST", `/seller/items/${it.id}/status`, { status: "shipped" }, other); ok(r.s === 404, "another seller cannot touch it");
  r = await call("POST", `/seller/items/${it.id}/status`, { status: "shipped" }, seller); ok(r.s === 200, "seller marks shipped");
  r = await call("POST", `/products/${p1}/reviews`, { rating: 5, text: "Great" }, buyer); ok(r.s === 403, "cannot review before delivery");
  r = await call("POST", "/orders/" + o1 + "/cancel", null, buyer); ok(r.s === 400, "cannot cancel once something shipped");
  await call("POST", `/seller/items/${it.id}/status`, { status: "delivered" }, seller);
  r = await call("POST", `/products/${p1}/reviews`, { rating: 5, text: "Great case" }, buyer); ok(r.s === 200, "review after delivery");
  r = await call("POST", `/products/${p1}/reviews`, { rating: 9 }, buyer); ok(r.s === 400, "bad rating refused");
  r = await call("GET", `/products/${p1}`, null, buyer); ok(r.j.product.rating === 5 && r.j.reviews.length === 1 && r.j.product.sold === 2, "rating and sold count update");
  r = await call("GET", "/seller/me", null, seller); ok(r.j.stats.delivered === 400000 && r.j.stats.commission === 20000 && r.j.stats.earned === 380000, "earnings show 5% commission: " + JSON.stringify(r.j.stats));

  // ---- cancel ----
  const b2 = await call("POST", "/orders", { items: [{ id: p3, qty: 2 }], address: addr, method: "cod" }, buyer);
  const before = (await pool.query("SELECT stock FROM oja_products WHERE id=$1", [p3])).rows[0].stock;
  r = await call("POST", `/orders/${b2.j.id}/cancel`, null, buyer); ok(r.s === 200 && (await pool.query("SELECT stock FROM oja_products WHERE id=$1", [p3])).rows[0].stock === before + 2, "cancel gives the stock back");

  // ---- card payment (test mode) ----
  r = await call("POST", "/orders", { items: [{ id: p3, qty: 1 }], address: addr, method: "card" }, buyer); ok(r.s === 201 && /reference=pst_/.test(r.j.pay), "card order returns a payment link"); const co = r.j.id;
  r = await call("GET", "/orders/" + co, null, buyer); ok(r.j.order.status === "awaiting payment", "order waits for payment");
  r = await call("GET", "/seller/orders", null, other); ok(!r.j.items.some((x) => x.orderId === co), "sellers do not see unpaid orders");
  r = await call("POST", `/orders/${co}/verify`, null, buyer); ok(r.j.paid === true && r.j.status === "placed", "payment verified, order placed");
  r = await call("GET", "/meta"); ok(r.j.providers.paystack && r.j.providers.flutterwave, "both online payment options are offered");
  r = await call("POST", "/orders", { items: [{ id: p3, qty: 1 }], address: addr, method: "flutterwave" }, buyer); ok(r.s === 201 && /tx_ref=flw_/.test(r.j.pay), "Flutterwave order returns a payment link"); const fw = r.j.id;
  r = await call("POST", `/orders/${fw}/verify`, null, buyer); ok(r.j.paid === true && r.j.status === "placed", "Flutterwave payment verified, order placed");
  r = await call("POST", "/flutterwave/webhook", { data: { tx_ref: "flw_x" } }); ok(r.s === 401, "Flutterwave webhook without the secret hash refused");
  r = await call("POST", "/paystack/webhook", { event: "charge.success", data: { reference: "x", amount: 1 } }); ok(r.s === 401, "webhook without a valid signature refused");
  const c2 = await call("POST", "/orders", { items: [{ id: p3, qty: 1 }], address: addr, method: "card" }, buyer);
  await pool.query("UPDATE oja_orders SET created_at = now() - interval '2 hours' WHERE id=$1", [c2.j.id]);
  const st0 = (await pool.query("SELECT stock FROM oja_products WHERE id=$1", [p3])).rows[0].stock;
  await call("GET", "/orders", null, buyer);
  r = await call("GET", "/orders/" + c2.j.id, null, buyer); ok(r.j.order.status === "cancelled" && (await pool.query("SELECT stock FROM oja_products WHERE id=$1", [p3])).rows[0].stock === st0 + 1, "unpaid card orders expire and give stock back");

  // ---- moderation ----
  const fans = [await signup("f1@example.com"), await signup("f2@example.com"), await signup("f3@example.com")];
  for (const f of fans.slice(0, 2)) await call("POST", `/products/${p3}/report`, { reason: "fake" }, f);
  r = await call("GET", "/products?cat=fashion"); ok(r.j.products.length === 1, "two reports do not hide a product");
  await call("POST", `/products/${p3}/report`, { reason: "fake" }, fans[2]);
  r = await call("GET", "/products?cat=fashion"); ok(r.j.products.length === 0, "three reports hide it");
  r = await call("GET", "/admin/reports", null, boss); ok(r.j.reports.length === 1 && r.j.reports[0].people === 3, "admin sees the report");
  await call("POST", "/admin/reports/resolve", { id: p3, action: "restore" }, boss);
  r = await call("GET", "/products?cat=fashion"); ok(r.j.products.length === 1, "admin restores it");
  r = await call("GET", "/admin/overview", null, boss); ok(r.s === 200 && r.j.shops === 2, "admin overview");
  r = await call("GET", "/admin/overview", null, buyer); ok(r.s === 403, "buyers cannot open admin");
  const sh = (await call("GET", "/admin/shops", null, boss)).j.shops[0];
  r = await call("POST", "/admin/shops/" + sh.id, { verified: true }, boss); r = await call("GET", "/products"); ok(r.j.products.some((x) => x.shop.verified), "verified badge shows on products");
  r = await call("DELETE", `/seller/products/${p1}`, null, other); r = await call("GET", `/products/${p1}`); ok(r.s === 200, "another seller cannot remove my product");
  r = await call("DELETE", `/seller/products/${p1}`, null, seller); r = await call("GET", `/products/${p1}`); ok(r.s === 404, "seller removes own product");

  srv.kill(); await pool.end();
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})();
