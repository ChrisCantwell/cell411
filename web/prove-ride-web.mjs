// Live browser proof for the web ride-hailing UI (docs/WEB-FEATURE-LIST.md §8).
// Loads https://app.cell411.org/ in a real browser with two existing confirmed
// accounts (env-supplied so no live password lands in git), then walks the ride
// panels and screenshots each step. Read-only against production data: it
// renders My Rides / Ride Requests / Ride Settings and opens the request form,
// but sends no ride request, response, or review.
//   RIDE_PROOF_DRIVER='driver@example.com:password' \
//   RIDE_PROOF_RIDER='rider@example.com:password' \
//   RIDE_PROOF_BASE='https://app.cell411.org/' \
//   node web/prove-ride-web.mjs
import { mkdirSync } from "node:fs";

const playwrightPath = process.env.PLAYWRIGHT_MODULE;
if (!playwrightPath) throw new Error("PLAYWRIGHT_MODULE must point at a playwright(-core) index.mjs");
const { chromium } = await import(playwrightPath);

const BASE = process.env.RIDE_PROOF_BASE || "https://app.cell411.org/";
const SHOTS = process.env.RIDE_PROOF_SHOTS || "/tmp/shots-web";
mkdirSync(SHOTS, { recursive: true });

function credentials(envName) {
  const raw = process.env[envName];
  if (!raw || !raw.includes(":")) {
    throw new Error(`${envName} must be "email:password" for an existing confirmed account`);
  }
  const at = raw.indexOf(":");
  return { email: raw.slice(0, at), password: raw.slice(at + 1) };
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined,
});

async function loginFresh(creds) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  // The form field is typed "email" but logIn() sends it as the Parse
  // USERNAME (same account as the phone). QA accounts use short usernames the
  // HTML5 email hint would block; real email-shaped usernames work either way.
  await page.locator("#account").evaluate((form) => { form.noValidate = true; });
  await page.locator('#account input[name="email"]').fill(creds.email);
  await page.locator('#account input[name="password"]').fill(creds.password);
  await page.locator('#account button[name="action"][value="login"]').click();
  await page.waitForSelector("main .panel:not([hidden])", { timeout: 20000 });
  return { context, page, errors };
}

try {
  // RIDER: sidebar ride entries, request form with map + radius + note, My Rides.
  const rider = await loginFresh(credentials("RIDE_PROOF_RIDER"));
  const rideNav = rider.page.locator("[data-ride-nav]");
  expect((await rideNav.count()) >= 3, `expected >=3 ride nav entries, got ${await rideNav.count()}`);
  await rider.page.screenshot({ path: `${SHOTS}/01-rider-home.png` });

  await rider.page.locator('[data-panel="map"]').first().click();
  await rider.page.waitForSelector("#panel-map:not([hidden])", { timeout: 10000 });
  await rider.page.locator("#map-request-ride").click();
  await rider.page.waitForSelector("#panel-ride-request:not([hidden])", { timeout: 10000 });
  await rider.page.waitForSelector("#ride-request-map .leaflet-marker-icon", { timeout: 10000 });
  const radiusLabel = (await rider.page.locator("#ride-radius-label").textContent()) || "";
  expect(/\d/.test(radiusLabel) && /(mi|km)/.test(radiusLabel), `radius label not live: "${radiusLabel}"`);
  await rider.page.screenshot({ path: `${SHOTS}/02-rider-request-form.png` });

  await rider.page.locator('[data-panel="my-rides"]').click();
  await rider.page.waitForSelector("#panel-my-rides:not([hidden])", { timeout: 10000 });
  await rider.page.waitForTimeout(800);
  await rider.page.screenshot({ path: `${SHOTS}/03-rider-my-rides.png` });

  await rider.page.locator('[data-panel="ride-settings"]').click();
  await rider.page.waitForSelector("#panel-ride-settings:not([hidden])", { timeout: 10000 });
  await rider.page.waitForTimeout(800);
  await rider.page.screenshot({ path: `${SHOTS}/04-rider-ride-settings.png` });
  expect(rider.errors.length === 0, `rider page errors: ${rider.errors.join(" | ")}`);
  await rider.context.close();
  console.log("RIDER OK: ride nav, request form (pins+radius), My Rides, Ride Settings; zero page errors");

  // DRIVER: Ride Requests list + request detail wiring (renders rows or clean
  // empty state; both prove the driver panel against live classes).
  const driver = await loginFresh(credentials("RIDE_PROOF_DRIVER"));
  await driver.page.locator('[data-panel="ride-requests"]').click();
  await driver.page.waitForSelector("#panel-ride-requests:not([hidden])", { timeout: 10000 });
  await driver.page.waitForTimeout(1200);
  const rows = await driver.page.locator("#ride-requests-list li").count();
  await driver.page.screenshot({ path: `${SHOTS}/05-driver-ride-requests.png` });
  expect(driver.errors.length === 0, `driver page errors: ${driver.errors.join(" | ")}`);
  await driver.context.close();
  console.log(`DRIVER OK: Ride Requests rendered (${rows} rows); zero page errors`);

  console.log(`PASS: live ride web UI at ${BASE}; screenshots in ${SHOTS}`);
} finally {
  await browser.close();
}
