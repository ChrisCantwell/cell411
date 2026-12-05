// Public beta-page contact. The message is mailed only after the caller has
// verified a captcha token. A filled honeypot is dropped quietly.
const TO = "Support@Cell411.org";
const FROM = "Cell411 <app@getcell411.com>";
const SUBJECT = "Cell411 beta contact";
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function clean(value, max) {
  if (typeof value !== "string") return null;
  const text = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!text || text.length > max) return null;
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) return null;
  return text;
}

function validate(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {ok: false, status: 400, error: "Please check the form and try again."};
  }
  if (typeof body.leave_blank === "string" && body.leave_blank.trim()) return {ok: true, drop: true};
  const name = clean(body.name, 80);
  const email = clean(body.email, 254);
  const message = clean(body.message, 4000);
  if (!name || !email || !EMAIL.test(email) || email.includes("..") || !message || message.length < 10) {
    return {ok: false, status: 400, error: "Please check the name, email, and message."};
  }
  return {ok: true, name, email, message, captchaToken: body.captchaToken};
}

function createContactHandler(options = {}) {
  const now = options.now || Date.now;
  const windowMs = options.windowMs || 60 * 60 * 1000;
  const maxSends = options.maxSends || 3;
  const hits = new Map();
  function recent(ip) {
    const key = typeof ip === "string" && ip ? ip : "unknown";
    const current = now();
    const list = (hits.get(key) || []).filter((time) => current - time < windowMs);
    hits.set(key, list);
    return {key, list, current};
  }
  return async function handle({body, ip, verifyCaptcha, sendMail}) {
    const fields = validate(body);
    if (!fields.ok) return {status: fields.status, body: {accepted: false, error: fields.error}};
    if (fields.drop) return {status: 200, body: {accepted: true}};
    if (typeof verifyCaptcha !== "function" || !(await verifyCaptcha(fields.captchaToken, ip))) {
      return {status: 400, body: {accepted: false, error: "Please confirm you are not a robot."}};
    }
    const bucket = recent(ip);
    if (bucket.list.length >= maxSends) {
      return {status: 429, body: {accepted: false, error: "Please wait before sending another message."}};
    }
    await sendMail({
      from: FROM,
      to: TO,
      replyTo: fields.email,
      subject: SUBJECT,
      text: `Name: ${fields.name}\nEmail: ${fields.email}\n\n${fields.message}\n`,
    });
    bucket.list.push(bucket.current);
    hits.set(bucket.key, bucket.list);
    return {status: 200, body: {accepted: true}};
  };
}

module.exports = {createContactHandler, handle: createContactHandler(), TO, FROM, SUBJECT};
