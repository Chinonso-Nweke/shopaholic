// Sends email through any SMTP service (Brevo, Gmail app password, etc.). Settings come from environment variables.
const nodemailer = require("nodemailer");
let tx = null;
const configured = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.MAIL_FROM);
function transport() {
  if (!tx) tx = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: Number(process.env.SMTP_PORT) === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
  return tx;
}
async function send({ to, subject, text, html }) {
  if (!configured()) {
    if ((process.env.NODE_ENV === "production" || process.env.RENDER)) throw Object.assign(new Error("Email is not set up on the server yet."), { status: 503 });
    console.log(`[mail not configured] to=${to} subject=${subject}\n${text}`); return { dev: true };
  }
  await transport().sendMail({ from: process.env.MAIL_FROM, to, subject, text, html });
  return { sent: true };
}
module.exports = { send, configured };
