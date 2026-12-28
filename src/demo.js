// Optional demo data so the store can be tested end to end. Switched on with SEED_DEMO=1 and removed with SEED_DEMO=remove.
// Demo accounts have no usable password, so nobody can log in as them. Everything is labelled as a demo item.
const fs = require("fs"), path = require("path");
const { pool } = require("./db");
const SHOPS = [
  { email: "demo-enugu@demo.invalid", name: "Demo Store Enugu (test items)", slug: "demo-store-enugu", city: "Enugu", state: "Enugu", items: [
    ["phone-case", "Silicone Phone Case (demo)", "phones", 2500, 3500, null, 40], ["earbuds", "Wireless Earbuds (demo)", "phones", 12000, 18000, 8500, 15], ["charger", "Fast Charger 65W (demo)", "electronics", 9000, null, 6500, 25],
    ["ankara", "Ankara Print Shirt (demo)", "fashion", 8500, 12000, null, 30], ["sneakers", "Casual Sneakers (demo)", "fashion", 18000, 25000, 14000, 12], ["shea", "Raw Shea Butter 500g (demo)", "beauty", 3500, null, null, 60],
    ["blender", "Kitchen Blender 1.5L (demo)", "home", 28000, 35000, null, 10], ["rice", "Rice 50kg Bag (demo)", "food", 78000, null, null, 8] ] },
  { email: "demo-lagos@demo.invalid", name: "Demo Store Lagos (test items)", slug: "demo-store-lagos", city: "Ikeja", state: "Lagos", items: [
    ["speaker", "Bluetooth Speaker (demo)", "electronics", 22000, 30000, 17500, 18], ["football", "Football Size 5 (demo)", "sports", 7500, null, null, 25], ["novel", "School Notebooks x12 (demo)", "books", 4200, 5500, null, 50],
    ["kids", "Baby Diaper Pack (demo)", "kids", 11500, null, null, 20], ["laptop", "Aluminium Laptop Stand (demo)", "electronics", 13500, 16000, null, 14], ["tv", '32" LED TV (demo)', "electronics", 165000, 190000, null, 4] ] },
];
async function seed() {
  const ids = {};
  for (const s of SHOPS) {
    const u = await pool.query("INSERT INTO oja_users (email, name, pass_hash, verified) VALUES ($1,$2,'x',true) ON CONFLICT (lower(email)) DO UPDATE SET name=EXCLUDED.name RETURNING id", [s.email, "Demo seller"]);
    const sh = await pool.query("INSERT INTO oja_shops (user_id,name,slug,city,state,phone,about,verified) VALUES ($1,$2,$3,$4,$5,'08000000000','Demo store with made-up items so the shop can be tested. Nothing here is real.',false) ON CONFLICT (slug) DO UPDATE SET active=true RETURNING id", [u.rows[0].id, s.name, s.slug, s.city, s.state]);
    const shopId = sh.rows[0].id; ids[s.slug] = shopId;
    const { rows: have } = await pool.query("SELECT 1 FROM oja_products WHERE shop_id=$1 LIMIT 1", [shopId]);
    if (have.length) continue;
    for (const [img, title, cat, price, was, deal, stock] of s.items) {
      const data = fs.readFileSync(path.join(__dirname, "..", "demo", img + ".png"));
      const im = await pool.query("INSERT INTO oja_images (shop_id, mime, data) VALUES ($1,'image/png',$2) RETURNING id", [shopId, data]);
      await pool.query("INSERT INTO oja_products (shop_id,title,description,category,price,was_price,deal_price,deal_ends,stock,images) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [shopId, title, "Demo item for testing the store. It is not a real product and nothing will be delivered.", cat, price * 100, was ? was * 100 : null, deal ? deal * 100 : null, deal ? new Date(Date.now() + 3 * 86400000) : null, stock, [im.rows[0].id]]);
    }
  }
  console.log("Demo data is in place.");
}
async function remove() {
  await pool.query("DELETE FROM oja_order_items WHERE shop_id IN (SELECT s.id FROM oja_shops s JOIN oja_users u ON u.id=s.user_id WHERE u.email LIKE 'demo-%@demo.invalid')");
  await pool.query("DELETE FROM oja_orders o WHERE NOT EXISTS (SELECT 1 FROM oja_order_items i WHERE i.order_id=o.id)");
  await pool.query("DELETE FROM oja_users WHERE email LIKE 'demo-%@demo.invalid'");
  console.log("Demo data removed.");
}
async function run() { const m = process.env.SEED_DEMO; if (m === "1") await seed(); else if (m === "remove") await remove(); }
module.exports = { run };
