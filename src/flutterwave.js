// Flutterwave (v3), in test mode until a live key is used. The secret key only ever comes from the environment.
const crypto = require("crypto");
const isFake = () => process.env.FLW_FAKE === "1" && !(process.env.NODE_ENV === "production" || process.env.RENDER);
const configured = () => isFake() || !!process.env.FLW_SECRET_KEY;
async function call(path, body) {
  const r = await fetch("https://api.flutterwave.com/v3" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + process.env.FLW_SECRET_KEY, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.status !== "success") throw Object.assign(new Error(j.message || "The payment provider did not answer."), { status: 502 });
  return j.data;
}
// amounts arrive in kobo; Flutterwave wants naira
async function initialize({ email, name, amount, reference, callback }) {
  if (isFake()) return { authorization_url: `${callback}?status=successful&tx_ref=${reference}&fake=1`, reference };
  const d = await call("/payments", { tx_ref: reference, amount: amount / 100, currency: "NGN", redirect_url: callback, customer: { email, name }, customizations: { title: "Shopaholic" } });
  return { authorization_url: d.link, reference };
}
async function verify(reference, fakeAmount) {
  if (isFake()) return { status: "success", amount: fakeAmount };
  const d = await call("/transactions/verify_by_reference?tx_ref=" + encodeURIComponent(reference));
  return { status: d.status === "successful" && d.currency === "NGN" ? "success" : d.status, amount: Math.round(Number(d.amount) * 100) };
}
// Flutterwave sends the secret hash you chose, as plain text, in the verif-hash header.
const validSignature = (hash) => { const want = process.env.FLW_SECRET_HASH; return !!want && !!hash && want.length === hash.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(hash)); };
module.exports = { configured, initialize, verify, validSignature, isFake };
