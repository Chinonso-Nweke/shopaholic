// Paystack, in test mode until you put a live key in. The secret key only ever comes from the environment.
const crypto = require("crypto");
const isFake = () => process.env.PAYSTACK_FAKE === "1" && !(process.env.NODE_ENV === "production" || process.env.RENDER);
const configured = () => isFake() || !!process.env.PAYSTACK_SECRET_KEY;
const live = () => /^sk_live_/.test(process.env.PAYSTACK_SECRET_KEY || "");
async function call(path, body) {
  const r = await fetch("https://api.paystack.co" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + process.env.PAYSTACK_SECRET_KEY, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.status) throw Object.assign(new Error(j.message || "The payment provider did not answer."), { status: 502 });
  return j.data;
}
async function initialize({ email, amount, reference, callback }) {
  if (isFake()) return { authorization_url: `${callback}?reference=${reference}&fake=1`, reference };
  return call("/transaction/initialize", { email, amount, reference, callback_url: callback });
}
async function verify(reference, fakeAmount) {
  if (isFake()) return { status: "success", amount: fakeAmount };
  return call("/transaction/verify/" + encodeURIComponent(reference));
}
const validSignature = (raw, sig) => {
  if (!process.env.PAYSTACK_SECRET_KEY || !sig || !raw) return false;
  const h = crypto.createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(raw).digest("hex");
  return h.length === sig.length && crypto.timingSafeEqual(Buffer.from(h), Buffer.from(sig));
};
module.exports = { configured, live, initialize, verify, validSignature, isFake };
