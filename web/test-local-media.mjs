// Web media doctrine proof: camera capture -> crop -> sendAlert imageData
// contract, the capture= shortcut, Save to your device (picker + download),
// opt-in default-off browser keeping (IndexedDB + persist + quota + eviction
// warning), Media list view/save/share/delete, MediaRecorder with mp4->webm
// feature detection, and a real WHIP handshake with stream-key custody.
// Every API request is intercepted in memory; no live account or provider.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'https://cell411.test/';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  headless: true,
});
let user = { objectId: 'fixture', firstName: 'Media', lastName: 'Test', email: 'media@example.invalid', consented: true };
let alertRequests = [];
const whipCalls = [];
const allTraffic = [];
const errors = [];
const downloads = [];
try {
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, acceptDownloads: true });
  await context.addInitScript(() => {
    window.WebSocket = class extends EventTarget { send() {} close() {} };
    localStorage.setItem('cell411-web-session', JSON.stringify({ objectId: 'fixture', email: 'media@example.invalid', sessionToken: 'synthetic-only' }));
    // Deterministic local-media device/permission stubs.
    window.__saved = [];
    window.__pickerCancel = false;
    window.showSaveFilePicker = async (options) => {
      if (window.__pickerCancel) { const e = new Error('cancel'); e.name = 'AbortError'; throw e; }
      const chunks = [];
      return { createWritable: async () => ({ write: async (b) => chunks.push(b), close: async () => { window.__saved.push({ name: options.suggestedName, bytes: chunks.reduce((n, b) => n + b.size, 0) }); } }) };
    };
    window.__persistGranted = false;
    window.__persistGrantNext = false;
    window.__persistCalls = 0;
    Object.defineProperty(navigator, 'storage', { configurable: true, value: {
      persisted: async () => window.__persistGranted === true,
      persist: async () => { window.__persistCalls++; window.__persistGranted = window.__persistGrantNext === true; return window.__persistGranted; },
      estimate: async () => ({ usage: 1234567, quota: 100000000 }),
    } });
    window.__shared = [];
    window.__canShare = true;
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => window.__canShare === true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (data) => {
      if (window.__canShare === false) { const e = new Error('cannot share'); e.name = 'NotAllowedError'; throw e; }
      window.__shared.push({ title: data.title || null, url: data.url || null, names: (data.files || []).map((f) => f.name) });
    } });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { window.__copied = text; } } });
  });
  // Second page stands in for the streaming provider's WHIP endpoint (RFC 9725).
  const serverPage = await context.newPage();
  await serverPage.goto('about:blank');
  await serverPage.evaluate(() => {
    window.__whipAnswer = async (offerSdp) => {
      const pc = new RTCPeerConnection();
      window.__serverPc = pc;
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });
      await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      if (pc.iceGatheringState !== 'complete') {
        await new Promise((resolve) => {
          const check = () => { if (pc.iceGatheringState === 'complete') { pc.removeEventListener('icegatheringstatechange', check); resolve(); } };
          pc.addEventListener('icegatheringstatechange', check);
          setTimeout(resolve, 2500);
        });
      }
      return pc.localDescription.sdp;
    };
  });
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url()), req = route.request();
    allTraffic.push({ url: url.href, method: req.method(), body: req.postData(), headers: req.headers() });
    if (url.hostname === 'whip.example.invalid') {
      whipCalls.push({ method: req.method(), url: url.href, auth: req.headers()['authorization'] || null, contentType: req.headers()['content-type'] || null, body: req.method() === 'POST' ? req.postData() : null });
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, DELETE, PATCH, OPTIONS', 'Access-Control-Expose-Headers': 'Location, Link' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (req.method() === 'POST') {
        const answer = await serverPage.evaluate((sdp) => window.__whipAnswer(sdp), req.postData());
        return route.fulfill({ status: 201, headers: { ...cors, 'Content-Type': 'application/sdp', 'Location': '/sessions/42', 'Link': '<stun:stun.example.invalid:3478>; rel="ice-server"' }, body: answer });
      }
      return route.fulfill({ status: 200, headers: cors, body: '' });
    }
    if (url.pathname.startsWith('/parse/')) {
      const path = url.pathname.slice(7);
      if (path === 'users/me') return route.fulfill({ json: user });
      if (path === 'functions/relations') return route.fulfill({ json: { result: { objs: {}, rels: {} } } });
      if (path === 'functions/chatUnreadState') return route.fulfill({ json: { result: { total: 0, rooms: {} } } });
      if (path === 'functions/markChatRead') return route.fulfill({ json: { result: { success: true } } });
      if (path === 'functions/sendAlert') {
        alertRequests.push(req.postDataJSON());
        return route.fulfill({ json: { result: { success: true, count: 1, alertId: req.postDataJSON().alert.alertId } } });
      }
      if (path.startsWith('classes/')) return route.fulfill({ json: { results: [] } });
      throw new Error(`Unexpected API: ${path}`);
    }
    if (url.hostname === 'cell411.test') {
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      return route.fulfill({ contentType: /\.(mjs|js)$/.test(file) ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html', body: await fs.readFile(new URL(file, import.meta.url)) });
    }
    if (url.href.startsWith(base) && ['document', 'script', 'stylesheet'].includes(req.resourceType())) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => dialog.accept());
  page.on('download', (download) => downloads.push(download.suggestedFilename()));
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector('#sidebar-name').textContent === 'Media Test');
  const dialog = page.locator('dialog.photo-editor');
  const status = (sel) => page.locator(sel).textContent();

  // Sidebar exposes the two new screens; keeping starts OFF and nothing is stored.
  await page.locator('#sidebar [data-panel="media"]').click();
  await page.locator('#panel-media').waitFor({ state: 'visible' });
  assert(!(await page.locator('#sidebar [data-panel="stream"]').isVisible()), 'Go live hidden on web (streaming mobile-only for now)');
  await page.waitForFunction(() => document.querySelector('#media-list').textContent.includes('Nothing kept in this browser yet.'));
  assert.equal(await page.locator('#keep-media').isChecked(), false, 'keep toggle defaults off');
  assert.equal(await page.evaluate(async () => (await import('./local-media.mjs')).listMedia().then((items) => items.length)), 0);
  await page.waitForFunction(() => document.querySelector('#media-quota').textContent.includes('Kept in this browser: 0 item(s)'));
  assert((await status('#media-quota')).includes('Kept in this browser: 0 item(s)'));
  assert((await status('#media-quota')).includes('Storage used: 1.2 MB of about 95.4 MB.'), 'quota meter uses storage.estimate()');

  // Camera capture -> crop -> same sendAlert imageData contract (keep OFF path).
  await page.locator('#sidebar [data-panel="alerts"]').click();
  await page.locator('#create-alert').click(); // the alert wheel lives behind Create alert now
  await page.locator('#alert .capture-row button:has-text("Take photo")').click();
  await page.locator('#camera-title').waitFor({ state: 'visible' });
  await page.waitForFunction(() => !document.querySelector('dialog [data-action="snap"]').disabled);
  const videoFit = await page.evaluate(() => {
    const video = document.querySelector('dialog video');
    const stage = video.closest('.photo-editor-stage');
    const v = video.getBoundingClientRect();
    const s = stage.getBoundingClientRect();
    return { vw: v.width, vh: v.height, sw: s.width, sh: s.height };
  });
  assert(videoFit.vw <= videoFit.sw + 1 && videoFit.vh <= videoFit.sh + 1, `camera preview scales to fit its frame (${videoFit.vw}x${videoFit.vh} in ${videoFit.sw}x${videoFit.sh})`);
  await dialog.locator('[data-action="snap"]').click();
  await page.waitForFunction(() => !document.querySelector('dialog [data-action="use"]').hidden);
  const imgFit = await page.evaluate(() => {
    const image = document.querySelector('dialog img');
    const stage = image.closest('.photo-editor-stage');
    const i = image.getBoundingClientRect();
    const s = stage.getBoundingClientRect();
    return { iw: i.width, ih: i.height, sw: s.width, sh: s.height };
  });
  assert(imgFit.iw <= imgFit.sw + 1 && imgFit.ih <= imgFit.sh + 1, `captured review scales to fit its frame (${imgFit.iw}x${imgFit.ih} in ${imgFit.sw}x${imgFit.sh})`);
  await dialog.locator('[data-action="use"]').click();
  await page.locator('#photo-editor-title').waitFor({ state: 'visible' });
  await page.waitForFunction(() => !document.querySelector('dialog [data-action="whole"]').disabled);
  await dialog.locator('[data-action="whole"]').click();
  await page.locator('#alert .upload-draft').waitFor({ state: 'visible' });
  const bar = page.locator('#alert .capture-bar');
  assert(await bar.isVisible(), 'camera capture shows the explicit local-media bar');
  assert((await bar.textContent()).includes('This capture is not stored in this browser'));
  await bar.locator('button:has-text("Save capture to your device")').click();
  await page.waitForFunction(() => document.querySelector('#alert .capture-bar').textContent.includes('Capture saved to your device'));
  assert.equal(await page.evaluate(() => window.__saved.length), 1);
  assert.match((await page.evaluate(() => window.__saved[0].name)), /^photo-\d+\.jpg$/, 'capture naming matches the Android photo-<millis>.jpg');
  assert((await bar.textContent()).includes('Saved to your device.'));
  await page.locator('#alert input[name="headline"]').fill('Fixture alert headline');
  await page.locator('#audience input').first().check();
  await page.locator('#alert button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#send-status').textContent.startsWith('Sent '));
  assert.equal(alertRequests.length, 1);
  const imageData = alertRequests[0].alert.imageData;
  assert.match(imageData, /^\/9j\/[A-Za-z0-9+/=]+$/, 'sendAlert imageData is plain base64 JPEG');
  const dims = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    const out = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return out;
  }, imageData);
  assert(dims.width <= 1280 && dims.height <= 1280, 'edited photo honors the 1280px contract');

  // capture= file-input shortcut: the capture bar survives a canceled crop.
  await page.locator('#sidebar [data-panel="profile"]').click();
  await page.locator('#panel-profile [data-panel="account"]').click();
  const fixture = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 240;
    const ctx = c.getContext('2d'); ctx.fillStyle = 'green'; ctx.fillRect(0, 0, 320, 240);
    return c.toDataURL('image/png').split(',')[1];
  }), 'base64');
  const captureInput = page.locator('#profile .capture-row input[capture="environment"]');
  await captureInput.evaluate((el) => el.removeAttribute('hidden'));
  assert.equal(await page.locator('#profile input[type="file"]').count(), 2, 'gallery input and capture= shortcut coexist');
  await captureInput.setInputFiles({ name: 'camera-shot.png', mimeType: 'image/png', buffer: fixture });
  await page.locator('#photo-editor-title').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  const profileBar = page.locator('#profile .capture-bar');
  assert(await profileBar.isVisible(), 'capture bar survives a canceled crop (never silent)');
  await profileBar.locator('button:has-text("Dismiss")').click();
  assert(!(await profileBar.isVisible()));
  // A gallery pick is the user's own file: no capture bar.
  await page.locator('#profile input[name="avatarFile"]').setInputFiles({ name: 'gallery.png', mimeType: 'image/png', buffer: fixture });
  await page.locator('#photo-editor-title').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  assert(!(await profileBar.isVisible()), 'gallery picks show no capture bar');

  // Keep toggle ON: honest refusal stays visible until persist() is granted.
  await page.locator('#sidebar [data-panel="media"]').click();
  await page.locator('#keep-media').check();
  await page.waitForFunction(() => document.querySelector('#media-status').textContent.includes('did not promise'));
  await page.waitForFunction(() => (document.querySelector('#media-persist-warning').textContent || '').includes('It may delete them under storage pressure'));
  assert((await status('#media-persist-warning')).includes('It may delete them under storage pressure'));
  assert(await page.locator('#media-persist-request').isVisible(), 'retry affordance when persist() is not granted');

  // A capture with keep ON is auto-kept and listed.
  await page.locator('#sidebar [data-panel="profile"]').click();
  await page.locator('#panel-profile [data-panel="account"]').click();
  await page.locator('#profile .capture-row button:has-text("Take photo")').click();
  await page.waitForFunction(() => !document.querySelector('dialog [data-action="snap"]').disabled);
  await dialog.locator('[data-action="snap"]').click();
  await page.waitForFunction(() => !document.querySelector('dialog [data-action="use"]').hidden);
  await dialog.locator('[data-action="use"]').click();
  await page.locator('#photo-editor-title').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape'); // the raw capture is kept regardless of the crop
  await page.waitForFunction(() => document.querySelector('#profile .capture-bar').textContent.includes('Capture kept in this browser'));
  await page.locator('#sidebar [data-panel="media"]').click();
  await page.waitForFunction(() => document.querySelector('#media-list').textContent.includes('Photo · photo-'));
  await page.waitForFunction(() => document.querySelector('#media-quota').textContent.includes('Kept in this browser: 1 item(s)'));
  const row = page.locator('#media-list li').first();
  assert((await row.textContent()).includes('Photo · photo-'));
  assert((await status('#media-quota')).includes('Kept in this browser: 1 item(s)'));

  // Eviction warning clears only after the browser actually promises.
  await page.evaluate(() => { window.__persistGrantNext = true; });
  await page.locator('#media-persist-request').click();
  await page.waitForFunction(() => document.querySelector('#media-status').textContent.includes('promised to keep them'));
  await page.waitForFunction(() => document.querySelector('#media-persist-warning').hidden);
  assert(!(await page.locator('#media-persist-warning').isVisible()), 'no eviction warning once persist() is granted');

  // Media list: view / save / share / delete (delete is browser-local only).
  await row.locator('button:has-text("View")').click();
  await page.locator('dialog.photo-editor img').waitFor({ state: 'visible' });
  await dialog.locator('button:has-text("Close")').click();
  await row.locator('button:has-text("Share")').click();
  await page.waitForFunction(() => document.querySelector('#media-status').textContent === 'Shared.');
  assert.equal((await page.evaluate(() => window.__shared.at(-1).names[0])).startsWith('photo-'), true, 'Web Share carries the file');
  await row.locator('button:has-text("Save to your device")').click();
  await page.waitForFunction(() => document.querySelector('#media-status').textContent === 'Saved to your device.');
  assert.equal(await page.evaluate(() => window.__saved.length), 2);
  await row.locator('button:has-text("Delete")').click();
  await page.waitForFunction(() => document.querySelector('#media-status').textContent === 'Deleted from this browser.');
  await page.waitForFunction(() => document.querySelector('#media-list').textContent.includes('Nothing kept in this browser yet.'));
  assert((await status('#media-list')).includes('Nothing kept in this browser yet.'));
  assert.equal(await page.evaluate(async () => (await import('./local-media.mjs')).listMedia().then((i) => i.length)), 0, 'delete removes only the browser copy');

  // Recording with keep ON: auto-kept, then the local-media finish dialog.
  await page.locator('#media-record').click();
  await page.locator('#recorder-title').waitFor({ state: 'visible' });
  await page.waitForFunction(() => !document.querySelector('dialog [data-action="start"]').disabled);
  await dialog.locator('[data-action="start"]').click();
  await page.waitForFunction(() => !document.querySelector('dialog [data-action="stop"]').hidden);
  await page.waitForTimeout(1300);
  await dialog.locator('[data-action="stop"]').click();
  await page.locator('#finish-title').waitFor({ state: 'visible' });
  assert((await status('dialog .photo-editor-status')).includes('Kept in this browser'));
  assert.match((await status('#finish-title + p')), /^recording-\d+\.(mp4|webm) ·/, 'mp4 or webm by feature detection');
  await dialog.locator('[data-action="save"]').click();
  await page.waitForFunction(() => document.querySelector('dialog .photo-editor-status').textContent.includes('Saved to your device, and kept in this browser.'));
  await dialog.locator('[data-action="close"]').click();
  await page.waitForFunction(() => document.querySelector('#media-list').textContent.includes('Video · recording-'));

  // Recording with keep OFF (toggle back off): the honest discard path.
  await page.locator('#keep-media').uncheck();
  await page.locator('#media-record').click();
  await page.locator('#recorder-title').waitFor({ state: 'visible' });
  await page.waitForFunction(() => !document.querySelector('dialog [data-action="start"]').disabled);
  await dialog.locator('[data-action="start"]').click();
  await page.waitForTimeout(1100);
  await dialog.locator('[data-action="stop"]').click();
  await page.locator('#finish-title').waitFor({ state: 'visible' });
  assert((await status('dialog .photo-editor-status')).includes('not stored in this browser'));
  await dialog.locator('[data-action="close"]').click(); // labeled Discard
  assert.equal(await page.evaluate(() => window.__saved.length), 3, 'discarded recording saved nothing new');

  // Container feature detection: mp4 preferred, webm fallback, null when nothing works.
  const mimes = await page.evaluate(async () => {
    const { pickRecorderMime, extForMime } = await import('./recorder.mjs');
    const orig = MediaRecorder.isTypeSupported;
    const out = {};
    MediaRecorder.isTypeSupported = (t) => t === 'video/mp4';
    out.mp4 = pickRecorderMime();
    MediaRecorder.isTypeSupported = (t) => false;
    out.none = pickRecorderMime();
    MediaRecorder.isTypeSupported = (t) => t === 'video/webm;codecs=vp9,opus';
    out.webm9 = pickRecorderMime();
    MediaRecorder.isTypeSupported = (t) => t === 'video/mp4;codecs=avc1.42E01E,mp4a.40.2';
    out.mp4c = pickRecorderMime();
    MediaRecorder.isTypeSupported = orig;
    out.extMp4 = extForMime('video/mp4');
    out.extWebm = extForMime('video/webm;codecs=vp9,opus');
    return out;
  });
  assert.equal(mimes.mp4, 'video/mp4');
  assert.equal(mimes.none, null);
  assert.equal(mimes.webm9, 'video/webm;codecs=vp9,opus');
  assert.equal(mimes.mp4c, 'video/mp4;codecs=avc1.42E01E,mp4a.40.2');
  assert.equal(mimes.extMp4, 'mp4');
  assert.equal(mimes.extWebm, 'webm');
  // RFC 9725 Link-header ICE servers parse into RTCIceServer entries.
  const ice = await page.evaluate(async () => {
    const { parseIceServers } = await import('./whip.mjs');
    return {
      one: parseIceServers('<stun:stun.example.invalid:3478>; rel="ice-server"'),
      auth: parseIceServers('<turns:turn.example.invalid:443>; rel="ice-server"; username="u1"; credential="c1"'),
      none: parseIceServers('<https://example.invalid/>; rel="self"'),
    };
  });
  assert.deepEqual(ice.one, [{ urls: 'stun:stun.example.invalid:3478' }]);
  assert.deepEqual(ice.auth, [{ urls: 'turns:turn.example.invalid:443', username: 'u1', credential: 'c1' }]);
  assert.deepEqual(ice.none, []);

  // Save-to-device fallbacks: picker cancel is silent, no picker means download.
  const canceled = await page.evaluate(async () => {
    window.__pickerCancel = true;
    const { saveToDevice } = await import('./local-media.mjs');
    const result = await saveToDevice(new Blob(['x'], { type: 'text/plain' }), 'proof.txt');
    window.__pickerCancel = false;
    return result;
  });
  assert.equal(canceled, 'canceled');
  const downloaded = await page.evaluate(async () => {
    window.showSaveFilePicker = undefined;
    const { saveToDevice } = await import('./local-media.mjs');
    return saveToDevice(new Blob(['hello'], { type: 'text/plain' }), 'proof-download.txt');
  });
  assert.equal(downloaded, 'download');
  await page.waitForTimeout(300);
  assert(downloads.includes('proof-download.txt'), 'download fallback used');

  // ---- WHIP go-live: real WebRTC handshake, RTMP stays Android-only ----
  // Streaming ships hidden (mobile-only decision, 2026-11-28); the WHIP lane stays proven.
  await page.locator('#sidebar [data-panel="stream"]').evaluate((el) => el.removeAttribute('hidden'));
  await page.locator('#sidebar [data-panel="stream"]').click();
  await page.locator('#panel-stream').waitFor({ state: 'visible' });
  const panelText = await status('#panel-stream');
  assert(panelText.includes('RTMP/RTMPS providers'), 'RTMP Android-only scope is stated honestly');
  assert(panelText.includes('never to Cell411'), 'key custody rule is stated');
  await page.locator('#stream-preset').selectOption('custom');
  await page.locator('#stream-endpoint').fill('https://whip.example.invalid/live');
  await page.locator('#stream-key').fill('secret-key-123');
  await page.locator('#stream-remember').check();
  await page.locator('#stream-toggle').click();
  await page.waitForFunction(() => document.querySelector('#stream-status').textContent.includes('Live'), null, { timeout: 15000 });
  assert(await page.locator('#stream-preview').isVisible(), 'local preview while live');
  const post = whipCalls.find((call) => call.method === 'POST');
  assert(post, 'WHIP POST sent');
  assert.equal(post.contentType, 'application/sdp');
  assert.equal(post.auth, 'Bearer secret-key-123');
  assert.match(post.body, /^v=0\r\n/, 'offer SDP in the POST body');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('cell411-web-stream-destination')).key), 'secret-key-123', 'opt-in remember keeps the key in this browser only');

  // Record the live stream locally, then share the watch link.
  await page.locator('#stream-record').click();
  await page.waitForFunction(() => document.querySelector('#stream-record').textContent === 'Stop recording');
  await page.waitForTimeout(1100);
  await page.locator('#stream-record').click();
  await page.locator('#finish-title').waitFor({ state: 'visible' });
  assert.match((await status('#finish-title + p')), /^stream-\d+\.(mp4|webm) ·/, 'stream-<millis> naming matches Android');
  await dialog.locator('[data-action="close"]').click();
  await page.locator('#stream-watch').fill('https://odysee.example/@proof:1/live');
  await page.locator('#stream-share').click();
  await page.waitForFunction(() => document.querySelector('#stream-status').textContent === 'Shared.');
  assert.equal((await page.evaluate(() => window.__shared.at(-1).url)), 'https://odysee.example/@proof:1/live');
  await page.locator('#stream-toggle').click();
  await page.waitForFunction(() => document.querySelector('#stream-status').textContent.includes('deletes nothing'));
  const del = whipCalls.find((call) => call.method === 'DELETE');
  assert(del && del.url.endsWith('/sessions/42'), 'WHIP DELETE on stop');
  assert.equal(del.auth, 'Bearer secret-key-123');
  // Turning remember off removes the stored key.
  await page.locator('#stream-remember').uncheck();
  assert.equal(await page.evaluate(() => localStorage.getItem('cell411-web-stream-destination')), null);

  // Key custody: the key reached the provider endpoint and nothing else.
  const leak = allTraffic.find((call) => !call.url.includes('whip.example.invalid') && JSON.stringify(call).includes('secret-key-123'));
  assert.equal(leak, undefined, 'stream key appears in no Cell411 request');
  assert.deepEqual(errors, []);
  console.log('PASS: camera->crop->sendAlert contract, capture= shortcut, capture bar survives crop cancel, save-to-device picker/download/cancel, default-off keeping, persist refusal + grant, quota meter, Media view/save/share/delete, recorder mp4/webm detection + keep/discard, WHIP handshake + DELETE, watch-link share, stream-key custody; live APIs untouched.');
} finally { await browser.close(); }
