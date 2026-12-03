#!/usr/bin/env node
// Mints a reCAPTCHA v2 token through 2Captcha for AUTOMATED TESTING of
// Cell411's own signup captcha with throwaway accounts only.
//
// Scope (owner-authorized 2026-11-28): fraction-of-a-penny QA solves against
// our own platform's signup form so regression runs do not need a human.
// Never use this for third-party sites or services, never at scale.
// The image-challenge UI automation ban on the device/browser flows is
// unchanged; this is a separate, bounded test-solver path.
//
// Contract: prints the token to stdout only (no trailing newline). The API
// key comes from CELL411_2CAPTCHA_KEY and is never printed or logged; captcha
// tokens themselves are never persisted by any caller.

const SITE_KEY = "6LfecTcuAAAAAKKj1T0FrDJMUTG5f1fA6u0U2mwc";
const PAGE_URL = "https://mail.getcell411.com/app/captcha.html";
const API = "https://2captcha.com";

const key = process.env.CELL411_2CAPTCHA_KEY;
if (!key) {
  console.error("CELL411_2CAPTCHA_KEY is not set");
  process.exit(2);
}

async function api(path, params) {
  const body = new URLSearchParams({ key, json: "1", ...params });
  const res = await fetch(`${API}${path}`, { method: "POST", body });
  return res.json();
}

const started = Date.now();
const task = await api("/in.php", {
  method: "userrecaptcha",
  googlekey: SITE_KEY,
  pageurl: PAGE_URL,
});
if (task.status !== 1) {
  // task.request carries a generic 2captcha error code (never key material).
  console.error(`2captcha submit failed: ${task.request || "unknown"}`);
  process.exit(1);
}
const id = task.request;

let token = null;
while (Date.now() - started < 240000) {
  await new Promise((r) => setTimeout(r, 6000));
  const out = await api("/res.php", { action: "get", id });
  if (out.status === 1) {
    token = out.request;
    break;
  }
  if (out.request !== "CAPCHA_NOT_READY") {
    console.error(`2captcha solve failed: ${out.request || "unknown"}`);
    process.exit(1);
  }
}
if (!token) {
  console.error("2captcha solve timed out");
  process.exit(1);
}
process.stdout.write(token);
