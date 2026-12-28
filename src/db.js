const { Pool } = require("pg");
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || "") ? false : { rejectUnauthorized: false },
  max: 8,
});
// All money is whole kobo (1 naira = 100 kobo) so there are never rounding errors.
async function init() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS oja_users (
      id SERIAL PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', pass_hash TEXT NOT NULL,
      verified BOOLEAN NOT NULL DEFAULT false, failed INT NOT NULL DEFAULT 0, locked_until TIMESTAMPTZ,
      verify_hash TEXT, verify_expires TIMESTAMPTZ, verify_tries INT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS oja_users_email ON oja_users (lower(email));
    CREATE TABLE IF NOT EXISTS oja_sessions (
      token_hash TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES oja_users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS oja_sessions_user ON oja_sessions (user_id);
    CREATE TABLE IF NOT EXISTS oja_resets (
      id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES oja_users(id) ON DELETE CASCADE, code_hash TEXT NOT NULL,
      tries INT NOT NULL DEFAULT 0, expires_at TIMESTAMPTZ NOT NULL, used BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS oja_shops (
      id SERIAL PRIMARY KEY, user_id INT NOT NULL UNIQUE REFERENCES oja_users(id) ON DELETE CASCADE,
      name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, city TEXT NOT NULL, state TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '',
      verified BOOLEAN NOT NULL DEFAULT false, active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS oja_images (
      id SERIAL PRIMARY KEY, shop_id INT NOT NULL REFERENCES oja_shops(id) ON DELETE CASCADE,
      mime TEXT NOT NULL, data BYTEA NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS oja_products (
      id SERIAL PRIMARY KEY, shop_id INT NOT NULL REFERENCES oja_shops(id) ON DELETE CASCADE,
      title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', category TEXT NOT NULL,
      price INT NOT NULL CHECK (price > 0 AND price <= 100000000000),
      was_price INT CHECK (was_price IS NULL OR was_price > 0),
      deal_price INT CHECK (deal_price IS NULL OR deal_price > 0), deal_ends TIMESTAMPTZ,
      stock INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
      images INT[] NOT NULL DEFAULT '{}', sold INT NOT NULL DEFAULT 0,
      rating_sum INT NOT NULL DEFAULT 0, rating_count INT NOT NULL DEFAULT 0,
      active BOOLEAN NOT NULL DEFAULT true, hidden BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS oja_products_list ON oja_products (active, hidden, category, created_at DESC);
    CREATE TABLE IF NOT EXISTS oja_coupons (
      code TEXT PRIMARY KEY, percent INT CHECK (percent BETWEEN 1 AND 90), amount INT CHECK (amount > 0), min_spend INT NOT NULL DEFAULT 0,
      max_uses INT, used INT NOT NULL DEFAULT 0, expires_at TIMESTAMPTZ, active BOOLEAN NOT NULL DEFAULT true
    );
    CREATE TABLE IF NOT EXISTS oja_orders (
      id SERIAL PRIMARY KEY, user_id INT REFERENCES oja_users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'placed' CHECK (status IN ('pending_payment','placed','cancelled')),
      method TEXT NOT NULL CHECK (method IN ('cod','card')), paid BOOLEAN NOT NULL DEFAULT false, ref TEXT UNIQUE,
      subtotal INT NOT NULL, shipping INT NOT NULL, discount INT NOT NULL DEFAULT 0, total INT NOT NULL, coupon TEXT,
      ship_name TEXT NOT NULL, ship_phone TEXT NOT NULL, ship_street TEXT NOT NULL, ship_city TEXT NOT NULL, ship_state TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS oja_orders_user ON oja_orders (user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS oja_order_items (
      id SERIAL PRIMARY KEY, order_id INT NOT NULL REFERENCES oja_orders(id) ON DELETE CASCADE,
      product_id INT REFERENCES oja_products(id) ON DELETE SET NULL, shop_id INT NOT NULL REFERENCES oja_shops(id),
      title TEXT NOT NULL, price INT NOT NULL, qty INT NOT NULL CHECK (qty > 0), image INT,
      fulfilment TEXT NOT NULL DEFAULT 'placed' CHECK (fulfilment IN ('placed','shipped','delivered','cancelled'))
    );
    CREATE INDEX IF NOT EXISTS oja_items_shop ON oja_order_items (shop_id, fulfilment);
    CREATE TABLE IF NOT EXISTS oja_reviews (
      id SERIAL PRIMARY KEY, product_id INT NOT NULL REFERENCES oja_products(id) ON DELETE CASCADE,
      user_id INT NOT NULL REFERENCES oja_users(id) ON DELETE CASCADE, name TEXT NOT NULL DEFAULT '',
      rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5), text TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (product_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS oja_reports (
      id SERIAL PRIMARY KEY, product_id INT NOT NULL REFERENCES oja_products(id) ON DELETE CASCADE,
      reporter TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', resolved BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}
module.exports = { pool, init };
