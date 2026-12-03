// Full rendered shell with isolated Parse responses: never reads or mutates a live account.
// npm install --no-save playwright (or set PLAYWRIGHT_MODULE to an existing installation).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://cell411.test/';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [];
let user = { objectId: 'fixture', firstName: '<Test>', lastName: 'Person', email: 'fixture@example.invalid', mobileNumber: '1234567890', bloodType: 'AB+', consented: true, location: { latitude: 42, longitude: -83 }, avatar: 'https://images.example.invalid/avatar.svg' };
let failSave = false;
let releaseSave;
let saveGate = null;
let writes = 0;
try {
  const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  // Block live sockets and provide a harmless disconnected LiveQuery stand-in.
  await context.addInitScript(() => {
    window.WebSocket = class extends EventTarget { send() {} close() {} };
    localStorage.setItem('cell411-web-session', JSON.stringify({ objectId: 'fixture', email: 'fixture@example.invalid', sessionToken: 'synthetic-only' }));
  });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'images.example.invalid') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="blue"/></svg>' });
    if (url.pathname.startsWith('/parse/')) {
      const path = url.pathname.slice(7);
      if(path==='functions/chatUnreadState')return route.fulfill({json:{result:{total:0,rooms:{}}}});
      if(path==='functions/markChatRead')return route.fulfill({json:{result:{success:true}}});
      if (route.request().method() === 'PUT') {
        assert.equal(path, 'users/fixture'); writes++;
        if (saveGate) await saveGate;
        if (failSave) return route.fulfill({status: 400, json: { error: 'Fixture save rejected' }});
        Object.assign(user, route.request().postDataJSON());
        return route.fulfill({ json: { updatedAt: '2026-11-28T12:00:00Z' } });
      }
      if (path === 'users/me') return route.fulfill({ json: user });
      if (path === 'functions/relations') return route.fulfill({ json: { result: {
        objs: { pcell: { objectId: 'pcell', name: 'Fixture Public', description: 'Pub cell', category: 'Government', owner: { objectId: 'fixture' }, image: { __type: 'File', name: 'cell.png', url: 'https://images.example.invalid/cell.png' }, location: { latitude: 42.1, longitude: -83.1 } } },
        rels: { '_User:ownerOf:PublicCell:objectId:fixture': ['pcell'] },
      } } });
      if (path.startsWith('classes/PublicCell') && route.request().url().includes('include=owner')) return route.fulfill({ json: { results: [{ objectId: 'mapcell', name: 'Map Cell', description: 'Ring test', category: 'Government', owner: { __type: 'Pointer', className: '_User', objectId: 'fixture' }, location: { __type: 'GeoPoint', latitude: 42, longitude: -83 }, radiusMeters: 8000 }] } });
      if (path.startsWith('classes/')) return route.fulfill({ json: { results: [] } });
      if (path === 'logout') return route.fulfill({ json: {} });
      throw new Error(`Unexpected fixture API ${path}`);
    }
    if (url.hostname === 'cell411.test') {
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const contentType = /\.(mjs|js)$/.test(file) ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
      return route.fulfill({ contentType, body: await fs.readFile(new URL(file, import.meta.url), 'utf8') });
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
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector('#sidebar-name').textContent === '<Test> Person');
  await visible('#sidebar');
  assert((await page.locator('#app').boundingBox()).width > 1000, 'desktop uses available width');
  await clickNav('profile');
  assert.equal(await page.locator('#profile-name').textContent(), '<Test> Person');
  assert((await page.locator('#profile-details').textContent()).includes('Not provided'));
  assert.equal(await page.locator('#profile-name img').count(), 0, 'names are text, not HTML');
  await visible('#profile-view-avatar');
  await page.locator('#open-account').click();
  await visible('#panel-profile'); // hamburger must not navigate to editor or previous page
  assert(!(await page.locator('#sidebar').isVisible()));
  await page.locator('#panel-profile [data-panel="account"]').click();
  await visible('#profile');
  assert.equal(await page.locator('#profile input[name="firstName"]').inputValue(), '<Test>');
  await page.locator('#profile input[name="firstName"]').fill('Updated');
  saveGate = new Promise(resolve => { releaseSave = resolve; });
  await page.locator('#profile button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#profile-status').textContent === 'Saving…');
  releaseSave(); saveGate = null;
  await page.waitForFunction(() => document.querySelector('#profile-status').textContent === 'Profile saved.');
  await visible('#panel-profile'); // Save & Close leaves the editor
  assert.equal(await page.locator('#profile-name').textContent(), 'Updated Person');
  await page.locator('#panel-profile [data-panel="account"]').click();
  failSave = true;
  await page.locator('#profile button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#profile-status').textContent === 'Fixture save rejected');
  failSave = false;
  await clickNav('settings');
  await visible('#patrol'); await visible('#password'); await visible('#delete-account');
  await page.selectOption('#appearance', 'dark');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.locator('#patrol input[name="patrolMode"]').check();
  await page.locator('#patrol button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#patrol-status').textContent.startsWith('Patrol mode on.'));
  assert.equal(user.patrolMode, true);
  await page.selectOption('#metric', 'miles');
  assert.equal(await page.locator('#patrol-radius-unit').textContent(), 'mi', 'patrol radius unit follows the miles setting');
  assert.equal(await page.locator('#patrol input[name="radiusKm"]').inputValue(), '50', '80.47 km shows as 50 mi');
  await page.selectOption('#metric', 'kms');
  assert.equal(await page.locator('#patrol input[name="radiusKm"]').inputValue(), '80.47', 'miles convert back to km');
  await clickNav('cells');
  const ownedRow = page.locator('#public-cells li').filter({ hasText: 'Fixture Public' });
  assert.equal(await ownedRow.locator('img.cell-photo').getAttribute('src'), 'https://images.example.invalid/cell.png', 'the row shows the cell photo from the Parse File url');
  await ownedRow.locator('button:has-text("View profile")').click();
  await visible('dialog.cell-profile');
  const profileDialog = page.locator('dialog.cell-profile');
  assert.equal(await profileDialog.locator('img.cell-photo-lg').getAttribute('src'), 'https://images.example.invalid/cell.png', 'the cell profile shows the photo');
  const dialogBox = await profileDialog.boundingBox();
  const viewportW = await page.evaluate(() => window.innerWidth);
  assert.ok(dialogBox.width >= 300 && Math.abs(dialogBox.x - (viewportW - dialogBox.width) / 2) < 24, 'the profile dialog is centered and proportionate, not a tiny top-left card');
  assert.equal(await profileDialog.locator('button:has-text("Edit")').count(), 1, 'the cell profile offers Edit to the owner');
  assert.equal(await page.locator('#public-cells form').count(), 0, 'owned cells render as rows, not inline edit forms');
  await profileDialog.locator('button:has-text("Edit")').click();
  await visible('dialog.cell-edit');
  assert.equal(await page.locator('dialog.cell-edit input[name="name"]').inputValue(), 'Fixture Public');
  await page.locator('dialog.cell-edit button:has-text("Close")').click();
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#sidebar-name').textContent === 'Updated Person');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await clickNav('rights'); assert.equal(await page.locator('#panel-rights h3').count(), 5);
  await clickNav('about'); await visible('#panel-about input[readonly]');
  assert.equal(await page.locator('#sidebar a').getAttribute('href'), 'https://getcell411.com/#faq');
  await clickNav('friends'); await clickNav('cells'); await clickNav('chat'); await clickNav('alerts');
  await clickNav('map');
  await visible('#map-view');
  await page.waitForFunction(() => document.querySelector('img.leaflet-tile'));
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('img.leaflet-tile')).position), 'absolute', 'leaflet.css is loaded (tiles absolutely positioned)');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.leaflet-tile-pane')).position), 'absolute', 'leaflet.css is loaded (tile pane absolutely positioned)');
  // Selecting a cell pin draws its radius; tapping empty map deselects it.
  await page.locator('.map-fab-tl').click(); // radius mode: selected cell only
  await page.waitForTimeout(200);
  const basePaths = await page.locator('.leaflet-overlay-pane path').count(); // patrol ring, if any
  await page.locator('.leaflet-marker-icon:not(.map-alert-badge)').first().click();
  await page.waitForTimeout(350);
  assert.equal(await page.locator('.leaflet-popup').count(), 1, 'tapping a cell pin opens its bubble');
  assert.equal(await page.locator('.leaflet-overlay-pane path').count(), basePaths + 1, 'selecting a cell draws its radius');
  const mapBox = await page.locator('#map-view.leaflet-container').boundingBox();
  await page.mouse.click(mapBox.x + mapBox.width / 2, mapBox.y + 16);
  await page.waitForTimeout(350);
  assert.equal(await page.locator('.leaflet-popup').count(), 0, 'tapping empty map closes the cell bubble');
  assert.equal(await page.locator('.leaflet-overlay-pane path').count(), basePaths, 'tapping empty map deselects the cell and drops its radius');
  await clickNav('profile');
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.querySelector('#open-account').getAttribute('aria-expanded') === 'false');
  assert.equal(await page.locator('#open-account').getAttribute('aria-expanded'), 'false');
  await page.locator('#open-account').click(); await visible('#sidebar-backdrop');
  await page.locator('#sidebar button').first().focus();
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'sidebar-logout');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'open-account');
  await visible('#panel-profile');
  await page.locator('#open-account').click();
  await page.locator('#sidebar-backdrop').click({position: {x: 380,y: 100}});
  assert.equal(await page.locator('#open-account').getAttribute('aria-expanded'), 'false');
  await clickNav('settings');
  assert(!(await page.locator('#sidebar').isVisible()));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal overflow');
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/mobile.png` });
  await page.locator('#open-account').click();
  await page.locator('#sidebar-logout').click();
  await visible('#account');
  assert.equal(await page.evaluate(() => localStorage.getItem('cell411-web-session')), null);
  assert.deepEqual(errors, []);
  assert.equal(writes, 3);
  console.log('PASS: desktop/mobile navigation, profile view/edit/pending/failure, settings save, theme persistence, content, keyboard/backdrop, logout; all APIs isolated.');
} finally { await browser.close(); }
