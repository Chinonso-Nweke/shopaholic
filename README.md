# Shopaholic

A Nigeria-first marketplace: many sellers, local delivery estimates, flash deals, Paystack card payments (test mode first) and pay on delivery.

- Node 20, Express, Postgres. The server also serves `public/` (plain JS front end).
- Money is whole kobo. Prices are always worked out on the server.
- Delivery fees are flat estimates by state and zone, not courier quotes. Free delivery from ₦50,000 per seller.
- Discount codes are paid by the platform; sellers still earn the full price. Commission is 5% on delivered items. Payouts are manual for now.
- Card payments need `PAYSTACK_SECRET_KEY` (use a `sk_test_` key first). Emails need the `SMTP_*` settings.

Run: copy `.env.example` to `.env`, set `DATABASE_URL`, then `npm install && npm start`.
Tests: `node tests/api.test.js` and `node tests/ui.test.js` (need a throwaway Postgres).
