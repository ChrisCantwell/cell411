"use strict";
// Email-confirmation support: a coarse per-address resend limiter and the
// `resendVerification` cloud function. The response never reveals whether an
// address has an account, and attempts count against the limit even when the
// address is unknown.

const fs = require("node:fs");

const DEFAULT_CONFIG_PATH = "/etc/cell411-backend/config.json";
const RESEND_URL = "http://127.0.0.1:14411/parse/verificationEmailRequest";
const MIN_GAP_MS = 5 * 60 * 1000; // one resend per address per 5 minutes
const DAY_MAX = 10; // hard cap per address per rolling 24 hours
const DAY_MS = 24 * 60 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const GENERIC_MESSAGE =
  "If that address has an account, a new confirmation email is on its way.";

const attempts = new Map(); // email -> number[] of attempt timestamps

function configPath() {
  return process.env.CELL411_BACKEND_CONFIG || DEFAULT_CONFIG_PATH;
}

function prune(times, now) {
  while (times.length && times[0] <= now - DAY_MS) times.shift();
}

function canSend(email, now = Date.now()) {
  const key = String(email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(key)) return false;
  const times = attempts.get(key);
  if (!times || times.length === 0) return true;
  prune(times, now);
  if (times.length >= DAY_MAX) return false;
  return now - times[times.length - 1] >= MIN_GAP_MS;
}

function record(email, now = Date.now()) {
  const key = String(email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(key)) return;
  const times = attempts.get(key) || [];
  prune(times, now);
  times.push(now);
  attempts.set(key, times);
}

function resetForTest() {
  attempts.clear();
}

function install(Parse) {
  Parse.Cloud.define("resendVerification", async (req) => {
    const email = String(
      (req && req.params && req.params.email) || ""
    ).trim().toLowerCase();
    if (canSend(email)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(configPath(), "utf8"));
        const headers = {
          "Content-Type": "application/json",
          "X-Parse-Application-Id": cfg.appId,
        };
        // parse-server enforces the client key on unauthenticated REST
        // calls; without it this proxy request is refused and no mail
        // goes out (the caller still gets the same generic answer).
        if (cfg.clientKey) headers["X-Parse-Client-Key"] = cfg.clientKey;
        await fetch(RESEND_URL, {
          method: "POST",
          headers,
          body: JSON.stringify({ email }),
        });
      } catch (err) {
        // Delivery problems stay server-side; the caller always gets the
        // same non-enumerating reply.
      }
      record(email);
    }
    return { success: true, message: GENERIC_MESSAGE };
  });
}

module.exports = { install, canSend, record, resetForTest, GENERIC_MESSAGE };
