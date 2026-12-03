// Signup bot gate. Every new account must present a reCAPTCHA v2 token that
// Google accepts. The token is verified server side and never persisted or
// logged; failures return generic errors only.
const crypto = require("crypto");
const SITEVERIFY = "https://www.google.com/recaptcha/api/siteverify";
let secretCache;
function secret() {
  if (secretCache !== undefined) return secretCache;
  secretCache = null;
  try {
    const config = JSON.parse(require("fs").readFileSync("/etc/cell411-backend/config.json","utf8"));
    secretCache = config.recaptchaSecret || null;
  } catch (_) { /* config absent outside the live server */ }
  if (!secretCache) secretCache = process.env.CELL411_RECAPTCHA_SECRET || null;
  return secretCache;
}
async function verifyCaptcha(token, remoteIp) {
  if (typeof token !== "string" || !token.length || token.length > 4096) return false;
  const key = secret();
  if (!key) return false;
  const body = new URLSearchParams({secret:key, response:token});
  if (typeof remoteIp === "string" && remoteIp.length) body.set("remoteip", remoteIp);
  try {
    const response = await fetch(SITEVERIFY,{method:"POST",body,signal:AbortSignal.timeout(15000)});
    const result = await response.json();
    return result.success === true;
  } catch (_) {
    return false;
  }
}
// Direct REST signups land here: the client sets a transient captchaToken field
// on the new user. The value is checked, then stripped before anything persists.
async function requireSignup(req) {
  const token = req.object.get("captchaToken");
  if (!await verifyCaptcha(token, req.ip)) throw new Error("captcha verification failed");
}
// The signUp cloud function verifies its own parameter before creating the user
// with the master key (which bypasses requireSignup by design).
async function requireParam(params, remoteIp) {
  if (!await verifyCaptcha(params && params.captchaToken, remoteIp))
    throw new Error("captcha verification failed");
}
function strip(req) {
  if (typeof req.object.unset === "function") req.object.unset("captchaToken");
}
// Unforgeable signup stamp. Only the signUp cloud function may create accounts
// outside the master key: after requireParam passes it stamps the save context
// with this per-process random secret. A plain `true` would NOT work here:
// request context is client-controlled (X-Parse-Cloud-Context header and body
// _context both flow into req.context), so only a value the client cannot guess
// proves the captcha was checked in this process. The secret is never logged.
const signupPass = crypto.randomBytes(32).toString("hex");
function signupStamp() {
  return signupPass;
}
// beforeSave(_User) gate for creates: pass master-key requests (grandfather and
// user imports) and saves stamped by signUp; refuse every plain REST create.
function requireApprovedSignup(req) {
  if (req && req.master) return;
  const ctx = req && req.context;
  if (ctx && ctx.signupCaptchaVerified === signupPass) return;
  throw new Error("new accounts must be created through the signUp function");
}
module.exports = {verifyCaptcha, requireSignup, requireParam, strip, signupStamp, requireApprovedSignup};
