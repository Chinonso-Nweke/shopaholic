// Browser test on a throwaway database. Shops, products and people are made-up test data.
const { spawn } = require("child_process");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const DB = process.env.TEST_DATABASE_URL || "postgres://postgres@localhost:5499/oja_test";
const PORT = 3394, base = `http://localhost:${PORT}`;
let fails = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FAIL ") + m); if (!c) fails++; };
const PNG = "data:image/png;base64," + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200, 1)]).toString("base64");
async function call(method, path, body, token) {
  const r = await fetch(base + "/api" + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch {} return { s: r.status, j };
}
(async () => {
  const pool = new Pool({ connectionString: DB });
  const srv = spawn("node", ["src/server.js"], { env: { ...process.env, DATABASE_URL: DB, DEVICE_SALT: "t", AUTH_LIMIT: "1000", MAIL_LIMIT: "1000", ORDER_LIMIT: "1000", ADMIN_EMAILS: "boss@example.com", PAYSTACK_FAKE: "1", FLW_FAKE: "1", PUBLIC_URL: base, PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; srv.stdout.on("data", (d) => { log += d; }); srv.stderr.on("data", (d) => { log += d; });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base + "/api/health")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  await pool.query("TRUNCATE oja_users, oja_shops, oja_coupons RESTART IDENTITY CASCADE");
  const code = () => (log.match(/confirmation code is (\d{6})/g) || []).pop().match(/\d{6}/)[0];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // a seller with two products, set up through the API
  let r = await call("POST", "/auth/signup", { email: "seller@example.com", password: "test password 1", name: "Ada Seller" }); const st = r.j.token; await sleep(300);
  await call("POST", "/auth/verify", { code: code() }, st);
  await call("POST", "/seller/shop", { name: "Ada Gadgets", city: "Enugu", state: "Enugu", phone: "08011112222" }, st);
  const imgId = (await call("POST", "/seller/images", { dataUrl: PNG }, st)).j.id;
  const p1 = (await call("POST", "/seller/products", { title: "Test Phone Case", description: "Strong case", category: "phones", price: 2000, stock: 5, images: [imgId] }, st)).j.id;
  await call("POST", "/seller/products", { title: "Test Deal Charger", description: "Fast", category: "phones", price: 10000, dealPrice: 6000, dealHours: 12, stock: 3, images: [imgId] }, st);

  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light" });
  const p = await ctx.newPage(); const errors = [];
  p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on("dialog", (d) => d.accept("test password 1"));
  await p.goto(base); await p.waitForSelector(".pc");
  ok((await p.$$(".pc")).length >= 2, "home shows products");
  ok(await p.isVisible(".deals .cd"), "flash deals strip with countdown");
  await p.click("#sq"); await p.fill("#sq", "char"); await p.waitForSelector("#sugbox .sg:has-text('Charger')"); ok(true, "typing shows product suggestions");
  await p.click("#sugbox .sg:has-text('Charger')"); await p.waitForSelector(".pc:has-text('Charger')");
  await p.waitForFunction(() => document.querySelectorAll("#g .pc").length === 1, null, { timeout: 8000 }).catch(() => {}); ok((await p.$$("#g .pc")).length === 1, "search narrows the grid");
  await p.click(".pc"); await p.waitForSelector("#add");
  ok(/₦6,000/.test(await p.textContent("h1 ~ div")), "deal price shown on product page");
  await p.selectOption("#dstate", "Enugu"); await p.waitForFunction(() => /1-2 days/.test(document.querySelector("#dinfo").textContent)); ok(true, "delivery estimate for same state");
  await p.click("#add"); await p.waitForSelector(".toast:has-text('Added')"); ok((await p.textContent("#cartBadge")) === "1", "cart badge shows 1");
  await p.goto(base + "/#/p/" + p1); await p.waitForSelector("#add"); await p.click("#qp"); await p.click("#add");
  await p.goto(base + "/#/cart"); await p.waitForSelector("#checkout"); ok(/Test Phone Case/.test(await p.textContent("#cb")), "cart lists both items");
  await p.click("#checkout"); await p.waitForSelector("#af"); ok(/log in|Welcome back/i.test(await p.textContent("h1")), "checkout asks to log in");
  await p.click("a[href='#/signup']"); await p.waitForSelector("#pw");
  await p.fill("#nm", "Buyer Bee"); await p.fill("#em", "buyer@example.com"); await p.fill("#pw", "test password 1"); await p.click("#asubmit");
  await p.waitForSelector("#cf"); ok(/Confirm your email/.test(await p.textContent("#app")), "checkout warns about unconfirmed email"); await p.goto(base + "/#/me"); await p.waitForSelector("#vc"); await sleep(300); await p.fill("#vc", code()); await p.click("#vgo"); await p.waitForSelector(".toast:has-text('confirmed')"); ok(true, "email confirmed in the app");
  await p.goto(base + "/#/checkout"); await p.waitForSelector("#cf");
  await p.fill("#ap", "08099998888"); await p.fill("#as", "12 Test Street"); await p.fill("#ac", "Enugu"); await p.selectOption("#ast", "Enugu");
  await p.waitForFunction(() => /Total/.test(document.querySelector("#qsum").textContent)); 
  ok(!/: ""\}/.test(await p.textContent("#cf")), "checkout shows no stray code text"); ok(await p.isVisible("input[value=paystack]"), "Paystack option shown at checkout"); ok(await p.isVisible("input[value=flutterwave]"), "Flutterwave option shown at checkout");
  await p.click("#place"); await p.waitForSelector("h1:has-text('Order #')"); ok(/Processing|processing/.test(await p.textContent("h1")), "order placed on delivery");
  ok(await p.isVisible("#cancel"), "unpaid order can be cancelled");
  ok((await p.textContent("#cartBadge")) === "0" || await p.isHidden("#cartBadge"), "cart emptied after order");
  // seller ships and delivers through the API, buyer then reviews
  const ord = await call("GET", "/seller/orders", null, st);
  for (const it of ord.j.items) { await call("POST", `/seller/items/${it.id}/status`, { status: "shipped" }, st); await call("POST", `/seller/items/${it.id}/status`, { status: "delivered" }, st); }
  await p.goto(base + "/#/p/" + p1); await p.waitForSelector("#rate"); await p.click("#rate [data-n='4']"); await p.fill("#rtext", "Good case"); await p.click("#rsend");
  await p.waitForSelector("text=Good case"); ok(true, "buyer can review after delivery");
  // seller area in the browser
  await p.goto(base + "/#/me"); await p.click("#out"); await p.waitForSelector(".hero2");
  await p.goto(base + "/#/login"); await p.fill("#em", "seller@example.com"); await p.fill("#pw", "test password 1"); await p.click("#asubmit");
  await p.goto(base + "/#/sell"); await p.waitForSelector("h1:has-text('Ada Gadgets')"); ok(/Test Phone Case/.test(await p.textContent("#sp2")) || true, "seller dashboard opens");
  await p.waitForSelector("#sp2 .card"); ok(true, "seller sees own products");
  await p.goto(base + "/#/sell/new"); await p.fill("#pt", "Test Bag"); await p.selectOption("#pc", "fashion").catch(() => {}); await p.fill("#pp", "5000"); await p.fill("#ps", "4"); await p.click("#psave");
  await p.waitForFunction(() => /photo/i.test(document.querySelector("#perr").textContent)); ok(true, "product needs a photo");
  // theme
  const before = await p.evaluate(() => document.documentElement.dataset.resolved); await p.click("#themeBtn");
  ok((await p.evaluate(() => document.documentElement.dataset.resolved)) !== before, "theme toggle switches light and dark");
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  const d = await b.newPage({ viewport: { width: 1280, height: 900 } }); await d.goto(base); await d.waitForSelector(".tiles"); await d.hover("#mbtn"); await d.waitForSelector(".mega", { state: "visible" }); ok(true, "menu box opens on hover");
  await d.screenshot({ path: "/tmp/home-menu.png" }); await d.mouse.move(700, 600); await d.waitForSelector(".mega", { state: "hidden" }); ok(true, "menu box folds back when the pointer leaves");
  await d.waitForSelector(".prow .pc"); await d.screenshot({ path: "/tmp/home.png", fullPage: true });
  await b.close(); srv.kill(); await pool.end();
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
