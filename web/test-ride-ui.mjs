// Ride-hailing UI (W2) with isolated Parse fixtures: never reads or mutates a
// live account. Style matches web/test-navigation.mjs (Playwright + route
// mocked Parse + local static files only).
//   PLAYWRIGHT_MODULE=/home/user/.npm-global/lib/node_modules/openclaw/node_modules/playwright-core/index.mjs \
//   CHROME_PATH=/usr/bin/google-chrome node web/test-ride-ui.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { distanceMeters, estimateOffer, formatLatLon, perKmToPerMile, perMileToPerKm } from './ride.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://cell411.test/';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [];
const calls = [];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const iso = (msAgo) => new Date(T0 - msAgo).toISOString();
const T0 = Date.now();
const ptr = (objectId) => ({ __type: 'Pointer', className: '_User', objectId });

// ---- fixtures (both roles ride in one mocked session; all rows synthetic) --
const me = { objectId: 'fixture', username: 'fixtureuser', email: 'fixture@example.invalid', firstName: null, lastName: null, mobileNumber: '5550001111', rideRequestAlert: true, location: { __type: 'GeoPoint', latitude: 42.3314, longitude: -83.0458 } };
const driver1 = { objectId: 'u-driver1', username: 'driveruser', email: 'driver1@example.invalid', firstName: null, lastName: null, mobileNumber: '5550002222' };
const driver2 = { objectId: 'u-driver2', username: 'beadriver', email: 'driver2@example.invalid', firstName: 'Bea', lastName: 'Driver', mobileNumber: '5550003333' };
const riderZ = { objectId: 'u-riderz', username: 'riderz', email: 'riderz@example.invalid', firstName: null, lastName: null, mobileNumber: '5550004444' };
const riderY = { objectId: 'u-ridery', username: 'anarider', email: 'ridery@example.invalid', firstName: 'Ana', lastName: 'Rider', mobileNumber: '5550005555' };

const reqPickup = { __type: 'GeoPoint', latitude: 42.3314, longitude: -83.0458 };
const myRequests = [
  { objectId: 'req-pending', status: 'Pending', createdAt: iso(2 * 60e3), additionalNote: 'Need a ride to the station', pickUpLocation: reqPickup, dropLocation: formatLatLon(42.35, -83.1), requestedBy: me, selectedUser: null, targetMembers: [ptr('u-driver1'), ptr('u-driver2')], pickupReached: false, rideCompleted: false, overlayDismissed: false },
  { objectId: 'req-pending2', status: 'Pending', createdAt: iso(3 * 60e3), additionalNote: null, pickUpLocation: reqPickup, dropLocation: formatLatLon(42.36, -83.11), requestedBy: me, selectedUser: null, targetMembers: [ptr('u-driver2')], pickupReached: false, rideCompleted: false, overlayDismissed: false },
  { objectId: 'req-selected', status: 'Selected', createdAt: iso(6 * 60e3), additionalNote: 'Airport run', pickUpLocation: reqPickup, dropLocation: formatLatLon(42.2, -83.3), requestedBy: me, selectedUser: driver2, targetMembers: [ptr('u-driver2')], pickupReached: true, rideCompleted: false, overlayDismissed: false },
  { objectId: 'req-completed', status: 'Selected', createdAt: iso(90 * 60e3), additionalNote: null, pickUpLocation: reqPickup, dropLocation: formatLatLon(42.1, -83.4), requestedBy: me, selectedUser: driver1, targetMembers: [ptr('u-driver1')], pickupReached: true, rideCompleted: true, overlayDismissed: false },
  { objectId: 'req-expired', status: 'Pending', createdAt: iso(31 * 60e3), additionalNote: 'Stale', pickUpLocation: reqPickup, dropLocation: formatLatLon(42.3, -83.2), requestedBy: me, selectedUser: null, targetMembers: [ptr('u-driver1')], pickupReached: false, rideCompleted: false, overlayDismissed: false },
  { objectId: 'req-dismissed', status: 'Pending', createdAt: iso(60e3), additionalNote: 'Gone', pickUpLocation: reqPickup, dropLocation: formatLatLon(42.3, -83.2), requestedBy: me, selectedUser: null, targetMembers: [ptr('u-driver1')], pickupReached: false, rideCompleted: false, overlayDismissed: true },
];
const driverRequests = [
  { objectId: 'drv-open', status: 'Pending', createdAt: iso(90e3), additionalNote: 'Pickup at the library', pickUpLocation: { __type: 'GeoPoint', latitude: 42.34, longitude: -83.05 }, dropLocation: formatLatLon(42.4, -83.2), requestedBy: riderZ, selectedUser: null, targetMembers: [ptr('fixture')], pickupReached: false, rideCompleted: false, overlayDismissed: false },
  { objectId: 'drv-second', status: 'Pending', createdAt: iso(45e3), additionalNote: 'Two kids with me', pickUpLocation: { __type: 'GeoPoint', latitude: 42.36, longitude: -83.08 }, dropLocation: formatLatLon(42.38, -83.12), requestedBy: riderY, selectedUser: null, targetMembers: [ptr('fixture')], pickupReached: false, rideCompleted: false, overlayDismissed: false },
  { objectId: 'drv-expired', status: 'Pending', createdAt: iso(31 * 60e3), additionalNote: 'Old', pickUpLocation: reqPickup, dropLocation: formatLatLon(42.3, -83.2), requestedBy: riderY, selectedUser: null, targetMembers: [ptr('fixture')], pickupReached: false, rideCompleted: false, overlayDismissed: false },
  { objectId: 'drv-active', status: 'Selected', createdAt: iso(5 * 60e3), additionalNote: 'Meet me at the north gate', pickUpLocation: { __type: 'GeoPoint', latitude: 42.34, longitude: -83.05 }, dropLocation: formatLatLon(42.45, -83.25), requestedBy: riderZ, selectedUser: me, targetMembers: [ptr('fixture')], pickupReached: false, rideCompleted: false, overlayDismissed: false },
];
const responses = [
  { objectId: 'resp-1', rideRequestId: 'req-pending', respondedBy: driver1, cost: 12.5, additionalNote: 'I am 5 minutes away', status: 'WAITING', seen: false, seenByDriver: false, createdAt: iso(60e3) },
  { objectId: 'resp-2', rideRequestId: 'req-pending', respondedBy: driver2, cost: 8, additionalNote: null, status: 'WAITING', seen: false, seenByDriver: false, createdAt: iso(30e3) },
  { objectId: 'resp-3', rideRequestId: 'req-pending2', respondedBy: driver2, cost: 5, additionalNote: null, status: 'WAITING', seen: false, seenByDriver: false, createdAt: iso(20e3) },
  { objectId: 'resp-sel', rideRequestId: 'req-selected', respondedBy: driver2, cost: 15, additionalNote: null, status: 'CONFIRMED', seen: true, seenByDriver: true, createdAt: iso(5 * 60e3) },
  { objectId: 'resp-driver', rideRequestId: 'drv-active', respondedBy: me, cost: 9.75, additionalNote: null, status: 'CONFIRMED', seen: true, seenByDriver: false, createdAt: iso(4 * 60e3) },
];
const notes = {
  'resp-1': [{ objectId: 'note-1', rideResponseId: 'resp-1', writerName: 'driveruser', note: 'On my way', createdAt: iso(30e3) }],
  'resp-driver': [
    { objectId: 'note-2', rideResponseId: 'resp-driver', writerName: 'riderz', note: 'I am by the north gate', createdAt: iso(3 * 60e3) },
    { objectId: 'note-3', rideResponseId: 'resp-driver', writerName: 'fixtureuser', note: 'Waiting at the north gate', createdAt: iso(2 * 60e3) },
  ],
};
const reviews = {
  'u-driver1': [{ objectId: 'rev-1', ratedUser: ptr('u-driver1'), ratedBy: driver2, rating: 4, title: 'Smooth ride', comment: 'Would ride again', rideRequestId: 'req-old', createdAt: iso(10 * 24 * 3600e3) }],
};
const profiles = {
  'u-driver1': { objectId: 'dp-1', user: ptr('u-driver1'), pickUpCost: 1, perMinuteCost: 0.1, perMileCost: 1, currency: '$', isCashAccepted: true, isSilverAccepted: false, isCryptoAccepted: false, isBarteringAccepted: false, isCreditCardAccepted: false },
  'u-driver2': { objectId: 'dp-2', user: ptr('u-driver2'), pickUpCost: 1, perMinuteCost: 0.1, perMileCost: 1, currency: 'm฿', isCashAccepted: true, isSilverAccepted: true, isCryptoAccepted: true, isBarteringAccepted: true, isCreditCardAccepted: true },
};
const myProfile = { objectId: 'dp-me', user: ptr('fixture'), pickUpCost: 3.5, perMinuteCost: 0.2, perMileCost: 2, currency: '$', isCashAccepted: true, isSilverAccepted: false, isCryptoAccepted: false, isBarteringAccepted: false, isCreditCardAccepted: true };
const nominatim = {
  'Central Station': [{ lat: '42.34', lon: '-83.05', display_name: 'Central Station, Detroit', type: 'station' }],
  'Ferry Dock': [{ lat: '42.4', lon: '-83.2', display_name: 'Ferry Dock, Detroit', type: 'ferry_terminal' }],
};
// Mock behavior switches exercised mid-run (soft-fails, guard throws, profile).
const state = { softFailSend: false, updateMode: 'ok', profileForFixture: true };

function requestRow(id) {
  return [...myRequests, ...driverRequests].find((row) => row.objectId === id);
}
function responseRow(id) {
  return responses.find((row) => row.objectId === id);
}

try {
  const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  await context.addInitScript(() => {
    window.WebSocket = class extends EventTarget { send() {} close() {} };
    localStorage.setItem('cell411-web-session', JSON.stringify({ objectId: 'fixture', username: 'fixtureuser', email: 'fixture@example.invalid', sessionToken: 'synthetic-only' }));
    localStorage.setItem('cell411-web-metric', 'kms');
  });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'images.example.invalid') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="blue"/></svg>' });
    if (url.hostname === 'tile.openstreetmap.org') return route.fulfill({ contentType: 'image/png', body: Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex') });
    if (url.hostname === 'nominatim.openstreetmap.org') {
      const hit = nominatim[url.searchParams.get('q')] || [];
      return route.fulfill({ json: hit });
    }
    if (url.pathname.startsWith('/parse/')) {
      const path = url.pathname.slice(7);
      const body = route.request().postDataJSON() || {};
      calls.push({ path, body });
      if (path === 'users/me') return route.fulfill({ json: me });
      if (path.startsWith('users/') && route.request().method() === 'PUT') {
        Object.assign(me, body);
        return route.fulfill({ json: { updatedAt: '2026-12-08T00:00:00Z' } });
      }
      if (path === 'functions/relations') return route.fulfill({ json: { result: { objs: {}, rels: {} } } });
      if (path === 'functions/chatUnreadState') return route.fulfill({ json: { result: { total: 0, rooms: {} } } });
      if (path === 'functions/markChatRead') return route.fulfill({ json: { result: { success: true } } });
      if (path === 'functions/sendRideRequest') {
        if (state.softFailSend) return route.fulfill({ json: { result: { success: false, message: 'no driver available in range', count: 0 } } });
        return route.fulfill({ json: { result: { success: true, count: 2, rideRequestId: body.rideRequestId } } });
      }
      if (path === 'functions/cancelRideRequest') {
        const row = requestRow(body.rideRequestId);
        if (row) row.status = 'Cancelled';
        return route.fulfill({ json: { result: { success: true, rideRequestId: body.rideRequestId } } });
      }
      if (path === 'functions/resolveRideResponse') {
        const response = responseRow(body.rideResponseId);
        if (response) {
          response.status = body.action === 'accept' ? 'CONFIRMED' : 'REJECTED';
          response.seen = true;
          response.seenByDriver = false;
          if (body.action === 'accept') {
            const row = requestRow(response.rideRequestId);
            if (row) { row.status = 'Selected'; row.selectedUser = response.respondedBy; }
          }
        }
        return route.fulfill({ json: { result: { success: true, rideResponse: body.rideResponseId, rideRequestId: response?.rideRequestId } } });
      }
      if (path === 'functions/updateRideStatus') {
        if (state.updateMode === 'soft') return route.fulfill({ json: { result: { success: false, message: 'this ride is not active' } } });
        if (state.updateMode === 'throw') return route.fulfill({ status: 400, json: { error: 'only the selected driver may update ride progress', code: 141 } });
        const row = requestRow(body.rideRequestId);
        if (row) row[body.flag] = true;
        return route.fulfill({ json: { result: { success: true, rideRequestId: body.rideRequestId, flag: body.flag } } });
      }
      if (path === 'functions/addRideNote') {
        const list = notes[body.rideResponseId] || (notes[body.rideResponseId] = []);
        list.push({ objectId: `note-${list.length + 10}`, rideResponseId: body.rideResponseId, writerName: 'fixtureuser', note: body.note, createdAt: new Date().toISOString() });
        return route.fulfill({ json: { result: { success: true, note: 'note-new', rideResponseId: body.rideResponseId } } });
      }
      if (path === 'functions/markRideResponseSeen') {
        const response = responseRow(body.rideResponseId);
        if (response) {
          if (body.by === 'rider') response.seen = true;
          if (body.by === 'driver') response.seenByDriver = true;
        }
        return route.fulfill({ json: { result: { success: true, rideResponse: body.rideResponseId } } });
      }
      if (path === 'functions/sendRideResponse') return route.fulfill({ json: { result: { success: true, rideResponse: body.rideResponseId, rideRequestId: body.rideRequestId } } });
      if (path === 'functions/declineRideRequest') return route.fulfill({ json: { result: { success: true, rideRequestId: body.rideRequestId } } });
      if (path === 'functions/saveDriverProfile') {
        Object.assign(myProfile, body);
        return route.fulfill({ json: { result: { success: true, driverProfile: 'dp-me' } } });
      }
      if (path === 'functions/submitReview') return route.fulfill({ json: { result: { success: true, review: 'rev-new' } } });
      if (path.startsWith('functions/')) return route.fulfill({ json: { result: { success: true } } });
      if (path.startsWith('classes/')) {
        const where = JSON.parse(url.searchParams.get('where') || '{}');
        const className = path.slice(8).split('/')[0];
        if (className === 'RideRequest') {
          const rows = where.requestedBy ? myRequests : where.targetMembers ? driverRequests : [];
          return route.fulfill({ json: { results: rows } });
        }
        if (className === 'RideResponse') {
          const ids = where.rideRequestId?.$in;
          const rows = ids ? responses.filter((row) => ids.includes(row.rideRequestId))
            : where.respondedBy ? responses.filter((row) => row.respondedBy.objectId === where.respondedBy.objectId) : [];
          return route.fulfill({ json: { results: rows } });
        }
        if (className === 'AdditionalNote4Ride') return route.fulfill({ json: { results: notes[where.rideResponseId] || [] } });
        if (className === 'Review') return route.fulfill({ json: { results: reviews[where.ratedUser?.objectId] || [] } });
        if (className === 'DriverProfile') {
          const id = where.user?.objectId;
          const row = id === 'fixture' ? (state.profileForFixture ? myProfile : null) : profiles[id];
          return route.fulfill({ json: { results: row ? [row] : [] } });
        }
        return route.fulfill({ json: { results: [] } });
      }
      if (path === 'logout') return route.fulfill({ json: {} });
      return route.fulfill({ json: {} });
    }
    if (url.hostname === 'cell411.test') {
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const contentType = /\.(mjs|js)$/.test(file) ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.png') ? 'image/png' : file.endsWith('.svg') ? 'image/svg+xml' : 'text/html';
      return route.fulfill({ contentType, body: await fs.readFile(new URL(file, import.meta.url)) });
    }
    if (url.href.startsWith(base) && ['document', 'script', 'stylesheet'].includes(route.request().resourceType())) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  const visible = async selector => { await page.locator(selector).waitFor({ state: 'visible' }); assert(await page.locator(selector).isVisible(), `${selector} visible`); };
  const clickNav = async name => {
    if (await page.locator('#open-account').getAttribute('aria-expanded') !== 'true') await page.locator('#open-account').click();
    await page.locator(`#sidebar [data-panel="${name}"]`).click();
    await visible(`#panel-${name}`);
  };
  const waitForCalls = async (predicate, message) => {
    const end = Date.now() + 8000;
    while (Date.now() < end) {
      if (calls.some(predicate)) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(message);
  };
  const parseCalls = (path) => calls.filter((call) => call.path === `functions/${path}`).map((call) => call.body);
  const noNullNames = async (label) => {
    assert(!((await page.locator('body').textContent()).includes('null null')), `no "null null" names (${label})`);
  };

  await page.goto(base);
  await page.waitForFunction(() => document.querySelector('#sidebar-name').textContent === 'My Profile');
  await visible('#sidebar');
  await noNullNames('boot');

  // ---- 1. Map FAB parity: "Request a ride" opens the request form ----------
  await clickNav('map');
  const mapRide = page.locator('#map-request-ride');
  assert.equal(await mapRide.textContent(), 'Request a ride');
  await mapRide.click();
  await visible('#panel-ride-request');

  // ---- 2. Request form: exact wire params ----------------------------------
  await visible('#ride-request-map');
  await page.waitForFunction(() => document.querySelectorAll('#ride-request-map .leaflet-marker-icon').length === 2, null, { timeout: 8000 });
  // Address search moves each pin (pickup radio, then drop radio).
  await page.locator('#ride-address-search input[name="ride-target"][value="pickup"]').check();
  await page.locator('#ride-address-query').fill('Central Station');
  await page.locator('#ride-address-search button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('[data-ride-role="pickup-label"]').textContent.includes('42.340000,-83.050000'));
  await page.locator('#ride-address-search input[name="ride-target"][value="drop"]').check();
  await page.locator('#ride-address-query').fill('Ferry Dock');
  await page.locator('#ride-address-search button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('[data-ride-role="drop-label"]').textContent.includes('42.400000,-83.200000'));
  assert.equal(await page.locator('[data-ride-role="pickup-label"]').textContent(), 'Pickup: 42.340000,-83.050000');
  assert.equal(await page.locator('[data-ride-role="drop-label"]').textContent(), 'Drop: 42.400000,-83.200000');
  // Radius slider: live label and wire mapping 0..99 -> 1..100 miles.
  assert.equal(await page.locator('#ride-radius-label').textContent(), 'Driver search radius: 30 mi');
  await page.locator('#ride-radius').fill('99');
  assert.equal(await page.locator('#ride-radius-label').textContent(), 'Driver search radius: 100 mi');
  await page.locator('#ride-radius').fill('0');
  assert.equal(await page.locator('#ride-radius-label').textContent(), 'Driver search radius: 1 mi');
  await page.locator('#ride-radius').fill('29');
  assert.equal(await page.locator('#ride-radius-label').textContent(), 'Driver search radius: 30 mi');
  await page.locator('#ride-note').fill('Two passengers, blue suitcase');
  await page.locator('#ride-request-form button[type="submit"]').click();
  await visible('#panel-my-rides');
  await page.waitForFunction(() => document.querySelector('#my-rides-status').textContent === 'Request sent to 2 drivers.');
  await waitForCalls((call) => call.path === 'functions/sendRideRequest', 'sendRideRequest never called');
  const sent = parseCalls('sendRideRequest');
  assert.equal(sent.length, 1);
  assert.match(sent[0].rideRequestId, UUID_RE, 'rideRequestId is a fresh uuid');
  assert.deepEqual(sent[0], {
    rideRequestId: sent[0].rideRequestId,
    pickupLocation: { __type: 'GeoPoint', latitude: 42.34, longitude: -83.05 },
    dropLocation: '42.400000,-83.200000',
    radiusMiles: 30,
    additionalNote: 'Two passengers, blue suitcase',
  });

  // ---- 3. My Rides cards: labels, offers count, prompt, TTL hide -----------
  const card = (id) => page.locator(`.ride-request-card[data-ride-request-id="${id}"]`);
  const pending = card('req-pending');
  assert.equal(await pending.locator('[data-ride-role="status"]').textContent(), 'Pending');
  assert.equal(await pending.locator('[data-ride-role="offers"]').textContent(), '2 offers');
  assert.equal(await pending.locator('[data-ride-action="view-offers"]').count(), 1);
  assert.equal(await pending.locator('[data-ride-action="cancel-request"]').count(), 1);
  assert.equal(await pending.locator('[data-ride-action="dismiss"]').count(), 1);
  assert.equal(await pending.locator('[data-ride-action="view-trip"]').count(), 0);
  const selected = card('req-selected');
  assert.equal(await selected.locator('[data-ride-role="status"]').textContent(), 'Selected');
  assert.equal(await selected.locator('[data-ride-role="driver"]').textContent(), 'Driver: Bea Driver · No reviews yet');
  assert.equal(await selected.locator('[data-ride-role="offer"]').textContent(), 'Offer: m฿15.00');
  assert.equal(await selected.locator('[data-ride-action="view-trip"]').count(), 1);
  const completed = card('req-completed');
  assert.equal(await completed.locator('[data-ride-role="driver"]').textContent(), 'Driver: driveruser · ★★★★☆ (1 reviews)');
  assert.equal(await completed.locator('[data-ride-role="review-prompt"]').textContent(), 'How was your ride with driveruser?');
  assert.equal(await completed.locator('[data-ride-action="submit-review"]').count(), 1);
  assert.equal(await card('req-expired').count(), 0, 'expired open rows are hidden (TTL)');
  assert.equal(await card('req-dismissed').count(), 0, 'dismissed overlays stay hidden');
  await noNullNames('my rides');

  // ---- 4. Offers list: render, mark seen by 'rider' once, ACCEPT -----------
  await pending.locator('[data-ride-action="view-offers"]').click();
  await visible('#panel-ride-offers');
  await page.waitForFunction(() => document.querySelector('#ride-offers-request-status').textContent === 'Your request: Pending');
  assert.equal(await page.locator('#ride-offers-request-status').textContent(), 'Your request: Pending');
  const offer1 = page.locator('.ride-offer-card[data-ride-response-id="resp-1"]');
  assert.equal(await offer1.locator('[data-ride-role="driver"]').textContent(), 'Driver: driveruser');
  assert.equal(await offer1.locator('[data-ride-role="rating"]').textContent(), '★★★★☆ (1 reviews)');
  assert.equal(await offer1.locator('[data-ride-role="cost"]').textContent(), 'Offer: $12.50');
  assert.equal(await offer1.locator('[data-ride-role="note"]').textContent(), 'I am 5 minutes away');
  assert.equal(await offer1.locator('[data-ride-role="status"]').textContent(), 'Waiting');
  const offer2 = page.locator('.ride-offer-card[data-ride-response-id="resp-2"]');
  assert.equal(await offer2.locator('[data-ride-role="driver"]').textContent(), 'Driver: Bea Driver');
  assert.equal(await offer2.locator('[data-ride-role="cost"]').textContent(), 'Offer: m฿8.00');
  await waitForCalls((call) => call.path === 'functions/markRideResponseSeen' && call.body.by === 'rider', 'rider mark seen never called');
  const seenOnce = () => parseCalls('markRideResponseSeen').filter((body) => body.by === 'rider');
  assert.deepEqual([...seenOnce()].sort((a, b) => a.rideResponseId.localeCompare(b.rideResponseId)),
    [{ rideResponseId: 'resp-1', by: 'rider' }, { rideResponseId: 'resp-2', by: 'rider' }]);
  // Re-entering must not re-send the marks.
  await clickNav('my-rides');
  await pending.locator('[data-ride-action="view-offers"]').click();
  await visible('#panel-ride-offers');
  await page.waitForTimeout(300);
  assert.equal(seenOnce().length, 2, 'markRideResponseSeen rider fires once per offer');
  await offer1.locator('[data-ride-action="accept"]').click();
  await visible('#panel-ride-detail');
  await waitForCalls((call) => call.path === 'functions/resolveRideResponse' && call.body.action === 'accept', 'accept never called');
  assert.deepEqual(parseCalls('resolveRideResponse').find((body) => body.action === 'accept'),
    { rideResponseId: 'resp-1', action: 'accept' });

  // ---- 5. Trip detail (rider mode): counterparty, call, navigate, notes ----
  await page.waitForFunction(() => document.querySelector('#ride-detail-counterparty').textContent.startsWith('Driver: driveruser'));
  assert.equal(await page.locator('#ride-detail-counterparty').textContent(), 'Driver: driveruser · ★★★★☆ (1 reviews)');
  assert.equal(await page.locator('#ride-detail-call').getAttribute('href'), 'tel:5550002222');
  assert((await page.locator('#ride-detail-nav-pickup').getAttribute('href')).includes('42.3314'), 'navigate to pickup carries the pickup point');
  assert((await page.locator('#ride-detail-nav-drop').getAttribute('href')).includes('42.35'), 'navigate to drop carries the drop point');
  assert.equal(await page.locator('#ride-detail-driver-actions').isHidden(), true, "rider mode has no driver buttons");
  const riderNote = page.locator('.ride-note-card').first();
  assert.equal(await riderNote.locator('[data-ride-role="writer"]').textContent(), 'driveruser');
  assert.equal(await riderNote.locator('[data-ride-role="note"]').textContent(), 'On my way');
  await page.locator('#ride-note-form input[name="note"]').fill('I am at the corner');
  await page.locator('#ride-note-form button[type="submit"]').click();
  await waitForCalls((call) => call.path === 'functions/addRideNote', 'addRideNote never called');
  assert.deepEqual(parseCalls('addRideNote')[0], { rideResponseId: 'resp-1', note: 'I am at the corner' });
  await page.waitForFunction(() => [...document.querySelectorAll('.ride-note-card [data-ride-role="note"]')].some((node) => node.textContent === 'I am at the corner'));
  await noNullNames('trip rider');

  // ---- 6. REJECT path, CANCEL REQUEST, DISMISS -----------------------------
  await clickNav('my-rides');
  const pending2 = card('req-pending2');
  await pending2.locator('[data-ride-action="view-offers"]').click();
  await visible('#panel-ride-offers');
  await page.locator('.ride-offer-card[data-ride-response-id="resp-3"] [data-ride-action="reject"]').click();
  await waitForCalls((call) => call.path === 'functions/resolveRideResponse' && call.body.action === 'reject', 'reject never called');
  assert.deepEqual(parseCalls('resolveRideResponse').find((body) => body.action === 'reject'),
    { rideResponseId: 'resp-3', action: 'reject' });
  await clickNav('my-rides');
  await pending2.locator('[data-ride-action="cancel-request"]').click();
  await waitForCalls((call) => call.path === 'functions/cancelRideRequest', 'cancelRideRequest never called');
  assert.deepEqual(parseCalls('cancelRideRequest')[0], { rideRequestId: 'req-pending2' });
  await page.waitForFunction(() => document.querySelector('.ride-request-card[data-ride-request-id="req-pending2"] [data-ride-role="status"]').textContent === 'Cancelled');
  await pending2.locator('[data-ride-action="dismiss"]').click();
  await waitForCalls((call) => call.path === 'functions/updateRideStatus' && call.body.flag === 'overlayDismissed', 'overlayDismissed never called');
  assert.deepEqual(parseCalls('updateRideStatus').find((body) => body.flag === 'overlayDismissed'),
    { rideRequestId: 'req-pending2', flag: 'overlayDismissed' });
  await page.waitForFunction(() => !document.querySelector('.ride-request-card[data-ride-request-id="req-pending2"]'));

  // ---- 7. Driver request list + detail: TTL label, name fallback ------------
  await clickNav('ride-requests');
  const drvRow = page.locator('.ride-request-row[data-ride-request-id="drv-open"]');
  await visible('#ride-requests-list');
  const rowText = await drvRow.textContent();
  assert(rowText.includes('riderz'), 'requester falls back to username, never "null null"');
  assert(rowText.includes('Pickup at the library'));
  const ageText = await drvRow.locator('[data-ride-role="age"]').textContent();
  const ageMatch = /Expires in (\d+) min/.exec(ageText);
  assert(ageMatch, `expected "Expires in N min", got "${ageText}"`);
  const expectedAge = 30 - Math.floor((Date.now() - (T0 - 90e3)) / 60000);
  assert(Math.abs(Number(ageMatch[1]) - expectedAge) <= 1, `expiry minutes ${ageMatch[1]} vs ~${expectedAge}`);
  assert.equal(await page.locator('.ride-request-row[data-ride-request-id="drv-expired"]').count(), 0, 'expired rows are hidden');
  await page.waitForFunction(() => !document.querySelector('#ride-active-trip').hidden);
  assert.equal(await page.locator('#ride-active-trip').isVisible(), true, 'MY ACTIVE TRIP shows while my confirmed ride runs');
  assert.equal(await page.locator('#ride-active-trip').textContent(), 'My active trip');
  await noNullNames('driver list');

  // ---- 8. Offer dialog: profile prefill, then iOS defaults -----------------
  await drvRow.click();
  await visible('#panel-ride-request-detail');
  await page.waitForFunction(() => document.querySelector('#ride-request-detail-requester').textContent === 'Rider: riderz');
  assert.equal(await page.locator('#ride-request-detail-requester').textContent(), 'Rider: riderz');
  assert.equal(await page.locator('#ride-request-detail-note').textContent(), 'Pickup at the library');
  assert((await page.locator('#ride-request-detail-age').textContent()).includes('Requested'), 'shows the request time');
  await page.waitForFunction(() => document.querySelectorAll('#ride-request-map-preview .leaflet-marker-icon').length === 2, null, { timeout: 8000 });
  await page.locator('#ride-offer-ride').click();
  await visible('dialog.ride-offer-dialog');
  await page.waitForFunction(() => document.querySelector('#ride-offer-status').textContent === '');
  const expectedWithProfile = estimateOffer(3.5, 0.2, 2.0, distanceMeters(42.34, -83.05, 42.4, -83.2)).toFixed(2);
  assert.equal(await page.locator('#ride-offer-cost').inputValue(), expectedWithProfile, 'prefill from the saved DriverProfile');
  assert.equal(await page.locator('#ride-offer-currency').textContent(), '$');
  await page.locator('#ride-offer-cost').fill('15.50');
  await page.locator('#ride-offer-note').fill('Back seat free');
  await page.locator('#ride-offer-submit').click();
  await waitForCalls((call) => call.path === 'functions/sendRideResponse', 'sendRideResponse never called');
  const offered = parseCalls('sendRideResponse')[0];
  assert.match(offered.rideResponseId, UUID_RE);
  assert.equal(offered.rideRequestId, 'drv-open');
  assert.equal(offered.cost, 15.5);
  assert.equal(offered.additionalNote, 'Back seat free');
  assert.equal(Object.keys(offered).length, 4, 'sendRideResponse carries exactly the wire params');
  await visible('#panel-ride-requests');
  assert.equal(await page.locator('dialog.ride-offer-dialog').count(), 0, 'the offer dialog closes after sending');

  state.profileForFixture = false; // no DriverProfile -> iOS defaults
  await clickNav('ride-requests');
  await page.locator('.ride-request-row[data-ride-request-id="drv-second"]').click();
  await visible('#panel-ride-request-detail');
  await page.locator('#ride-offer-ride').click();
  await visible('dialog.ride-offer-dialog');
  await page.waitForFunction(() => document.querySelector('#ride-offer-status').textContent === '');
  const expectedDefaults = estimateOffer(2.0, 0.2, 2.0, distanceMeters(42.36, -83.08, 42.38, -83.12)).toFixed(2);
  assert.equal(await page.locator('#ride-offer-cost').inputValue(), expectedDefaults, 'no profile: iOS defaults 2.0/0.2/2.0');
  await page.locator('#ride-offer-cancel').click();
  await page.locator('#ride-not-interested').click();
  await waitForCalls((call) => call.path === 'functions/declineRideRequest', 'declineRideRequest never called');
  assert.deepEqual(parseCalls('declineRideRequest')[0], { rideRequestId: 'drv-second' });
  await visible('#panel-ride-requests');

  // ---- 9. Driver trip: mark seen 'driver', notes, flags, review ------------
  await page.locator('#ride-active-trip').click();
  await visible('#panel-ride-detail');
  await page.waitForFunction(() => document.querySelector('#ride-detail-counterparty').textContent.startsWith('Rider: riderz'));
  assert.equal(await page.locator('#ride-detail-counterparty').textContent(), 'Rider: riderz · No reviews yet');
  await waitForCalls((call) => call.path === 'functions/markRideResponseSeen' && call.body.by === 'driver', 'driver mark seen never called');
  assert.deepEqual(parseCalls('markRideResponseSeen').find((body) => body.by === 'driver'),
    { rideResponseId: 'resp-driver', by: 'driver' });
  const noteTexts = await page.locator('.ride-note-card [data-ride-role="note"]').allTextContents();
  assert.deepEqual(noteTexts, ['I am by the north gate', 'Waiting at the north gate']);
  await page.locator('#ride-note-form input[name="note"]').fill('The gate is locked, coming around');
  await page.locator('#ride-note-form button[type="submit"]').click();
  await waitForCalls((call) => call.path === 'functions/addRideNote' && call.body.rideResponseId === 'resp-driver', 'driver addRideNote never called');
  assert.deepEqual(parseCalls('addRideNote').find((body) => body.rideResponseId === 'resp-driver'),
    { rideResponseId: 'resp-driver', note: 'The gate is locked, coming around' });
  assert.equal(await page.locator('#ride-ive-arrived').isVisible(), true);
  assert.equal(await page.locator('#ride-ride-completed').isVisible(), true);
  await page.locator('#ride-ive-arrived').click();
  await waitForCalls((call) => call.path === 'functions/updateRideStatus' && call.body.flag === 'pickupReached', 'pickupReached never called');
  assert.deepEqual(parseCalls('updateRideStatus').find((body) => body.flag === 'pickupReached'),
    { rideRequestId: 'drv-active', flag: 'pickupReached' });
  await page.waitForFunction(() => document.querySelector('#ride-detail-flags').textContent.includes('Pickup reached'));
  // Guard violation (thrown Parse error) surfaces as text, never a crash.
  state.updateMode = 'throw';
  await page.locator('#ride-ive-arrived').click();
  await page.waitForFunction(() => document.querySelector('#ride-detail-status').textContent === 'only the selected driver may update ride progress');
  assert.equal(await page.locator('#ride-detail-status').getAttribute('class'), 'error');
  // Soft-fail {success:false,message} surfaces as text too.
  state.updateMode = 'soft';
  await page.locator('#ride-ride-completed').click();
  await page.waitForFunction(() => document.querySelector('#ride-detail-status').textContent === 'this ride is not active');
  assert.equal(await page.locator('#ride-ride-completed').isVisible(), true, 'soft-fail keeps the action available');
  state.updateMode = 'ok';
  await page.locator('#ride-ride-completed').click();
  await waitForCalls((call) => call.path === 'functions/updateRideStatus' && call.body.flag === 'rideCompleted', 'rideCompleted never called');
  assert.deepEqual(parseCalls('updateRideStatus').find((body) => body.flag === 'rideCompleted'),
    { rideRequestId: 'drv-active', flag: 'rideCompleted' });
  await visible('#ride-review-block');
  assert.equal(await page.locator('#ride-review-prompt').textContent(), 'How was your ride with riderz?');
  assert.equal(await page.locator('#ride-ive-arrived').isHidden(), true, 'driver buttons retire once the ride completes');
  const reviewForm = page.locator('#ride-review-block form.ride-review-form');
  await reviewForm.locator('select[name="rating"]').selectOption('5');
  await reviewForm.locator('input[name="title"]').fill('Great driver');
  await reviewForm.locator('textarea[name="comment"]').fill('Smooth ride');
  await reviewForm.locator('button[type="submit"]').click();
  await waitForCalls((call) => call.path === 'functions/submitReview', 'submitReview never called');
  assert.deepEqual(parseCalls('submitReview')[0],
    { ratedUserId: 'u-riderz', rating: 5, title: 'Great driver', comment: 'Smooth ride', rideRequestId: 'drv-active' });
  await page.waitForFunction(() => document.querySelector('#ride-review-block [role="status"]').textContent === 'Review submitted');
  await noNullNames('driver trip');

  // ---- 10. Ride Settings: rideRequestAlert + full saveDriverProfile ---------
  state.profileForFixture = true;
  await clickNav('ride-settings');
  await page.waitForFunction(() => document.querySelector('#ride-settings-status').textContent === '');
  assert.equal(await page.locator('#ride-receive-requests').isChecked(), true, 'drive mode follows rideRequestAlert');
  assert.equal(await page.locator('#ride-pickup-cost').inputValue(), '3.50');
  assert.equal(await page.locator('#ride-per-minute-cost').inputValue(), '0.20');
  assert.equal(await page.locator('#ride-cost-distance-label').textContent(), 'Cost per km');
  assert.equal(await page.locator('#ride-per-distance-cost').inputValue(), perMileToPerKm(2).toFixed(2), 'metric shows per-km');
  assert.equal(await page.locator('#ride-currency').inputValue(), '$');
  await page.locator('#ride-receive-requests').uncheck();
  await page.locator('#ride-pickup-cost').fill('5');
  await page.locator('#ride-per-minute-cost').fill('0.25');
  await page.locator('#ride-per-distance-cost').fill('2.00');
  await page.locator('#ride-currency').fill('€');
  await page.locator('#ride-pay-cash').check();
  await page.locator('#ride-pay-crypto').check();
  await page.locator('#ride-pay-card').check();
  await page.locator('#ride-settings-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#ride-settings-status').textContent === 'Driver profile saved');
  await waitForCalls((call) => call.path === 'functions/saveDriverProfile', 'saveDriverProfile never called');
  const savedProfile = parseCalls('saveDriverProfile')[0];
  assert.deepEqual(savedProfile, {
    pickUpCost: 5,
    perMinuteCost: 0.25,
    perMileCost: perKmToPerMile(2),
    currency: '€',
    isCashAccepted: true,
    isSilverAccepted: false,
    isCryptoAccepted: true,
    isBarteringAccepted: false,
    isCreditCardAccepted: true,
  });
  const userPuts = calls.filter((call) => call.path === 'users/fixture' ).map((call) => call.body);
  assert.deepEqual(userPuts[userPuts.length - 1], { rideRequestAlert: false }, 'drive mode saves through saveUser');
  // Miles setting flips the distance unit and value.
  await clickNav('settings');
  await page.selectOption('#metric', 'miles');
  await clickNav('ride-settings');
  assert.equal(await page.locator('#ride-cost-distance-label').textContent(), 'Cost per mile');
  assert.equal(await page.locator('#ride-per-distance-cost').inputValue(), perKmToPerMile(2).toFixed(2), 'miles show the stored per-mile value');

  // ---- 11. Soft-fail on send + retry keeps the same request id --------------
  await clickNav('map');
  await page.locator('#map-request-ride').click();
  await visible('#panel-ride-request');
  await page.locator('#ride-address-search input[name="ride-target"][value="pickup"]').check();
  await page.locator('#ride-address-query').fill('Central Station');
  await page.locator('#ride-address-search button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('[data-ride-role="pickup-label"]').textContent.includes('42.340000,-83.050000'));
  await page.locator('#ride-address-search input[name="ride-target"][value="drop"]').check();
  await page.locator('#ride-address-query').fill('Ferry Dock');
  await page.locator('#ride-address-search button[type="submit"]').click();
  await page.locator('#ride-note').fill('Retry me');
  state.softFailSend = true;
  await page.locator('#ride-request-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#ride-request-status').textContent === 'no driver available in range');
  assert.equal(await page.locator('#ride-request-status').getAttribute('class'), 'error');
  assert.equal(await page.locator('#ride-note').inputValue(), 'Retry me', 'a soft-fail never drops the form input');
  state.softFailSend = false;
  await page.locator('#ride-request-form button[type="submit"]').click();
  await visible('#panel-my-rides');
  await waitForCalls((call) => call.path === 'functions/sendRideRequest' && call.body.additionalNote === 'Retry me', 'retry send never called');
  const sends = parseCalls('sendRideRequest');
  assert.equal(sends.length, 3, 'soft-fail + retry both reached the wire');
  assert.equal(sends[2].rideRequestId, sends[1].rideRequestId, 'a retry of ONE send reuses its rideRequestId (server contract)');

  assert.deepEqual(errors, []);
  await noNullNames('final');
  console.log('PASS: ride request form wire params (GeoPoint pickup, "lat,lng" drop, radiusMiles, uuid, note); offers render + ACCEPT/REJECT + rider mark-seen once; driver list TTL/name fallback + offer dialog prefill (profile and iOS defaults) + sendRideResponse/declineRideRequest; trip detail notes + addRideNote + pickupReached/rideCompleted + review prompt + submitReview; settings rideRequestAlert + full saveDriverProfile; soft-fail and thrown guard surface as text without crashing; all APIs isolated.');
} finally { await browser.close(); }
