// Real browser/canvas/cropper proof; every API request is intercepted in memory.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'https://cell411.test/';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true });
let user = { objectId: 'fixture', firstName: 'Crop', lastName: 'Test', email: 'crop@example.invalid', consented: true };
let avatars = [], chats = [], messages = [], puts = 0, rejectAvatar = false;
const errors = [];
let alerts = [], alertRequests = [], failAlert = true, expiredAlert = false;
try {
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await context.addInitScript(() => {
    window.WebSocket = class extends EventTarget { send() {} close() {} };
    localStorage.setItem('cell411-web-session', JSON.stringify({ objectId: 'fixture', email: 'crop@example.invalid', sessionToken: 'synthetic-only' }));
  });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url()), req = route.request();
    if (url.pathname.startsWith('/parse/')) {
      const path = url.pathname.slice(7);
      if (path === 'users/me') return route.fulfill({ json: user });
      if (path === 'users/fixture' && req.method() === 'PUT') { puts++; Object.assign(user, req.postDataJSON()); return route.fulfill({ json: {} }); }
      if (path === 'functions/saveProfileImage') {
        avatars.push(req.postDataJSON().data);
        if (rejectAvatar) return route.fulfill({status: 400, json: {error: 'Fixture photo rejected'}});
        user.avatar = 'https://images.example.invalid/avatar.jpg';
        return route.fulfill({json: {result: {avatar: user.avatar}}});
      }
      if (path === 'functions/relations') return route.fulfill({ json: { result: { objs: { cell: {name: 'Fixture cell', owner: {objectId: 'fixture'}, chatRoom: {objectId: 'room'}} }, rels: {'_User:ownerOf:PrivateCell:objectId:fixture': ['cell']} } } });
      if (path === 'functions/chatUnreadState') return route.fulfill({ json: { result: { total: 0, rooms: {} } } });
      if (path === 'functions/markChatRead') return route.fulfill({ json: { result: { success: true } } });
      if (path === 'functions/ensureChatRoom') return route.fulfill({json: {result: {roomId: 'room', name: 'Fixture cell'}}});
      if (path === 'files/chat.jpg') { chats.push(req.postDataBuffer().toString('base64')); return route.fulfill({json: {name: 'fixture.jpg', url: 'https://images.example.invalid/chat.jpg'}}); }
      if (path === 'classes/ChatMsg' && req.method() === 'POST') { messages.push(req.postDataJSON()); return route.fulfill({json: {objectId: 'message'}}); }
      if (path === 'functions/sendAlert') {
        const data = req.postDataJSON(); alertRequests.push(data);
        if (failAlert) return route.fulfill({status:503,json:{error:'Fixture alert retry'}});
        alerts = [{...data.alert,objectId:data.alert.alertId,owner:{objectId:'fixture'},status:'ACTIVE',createdAt:new Date().toISOString(),imageExpiresAt:{__type:'Date',iso:new Date(Date.now()+86400000).toISOString()}}];
        return route.fulfill({json:{result:{success:true,count:1,alertId:data.alert.alertId}}});
      }
      if (path === 'classes/Alert') return route.fulfill({json:{results:alerts.map(a=>expiredAlert?{...a,imageExpired:true,imageData:undefined}:a)}});
      if (path.startsWith('classes/')) return route.fulfill({ json: {results: []} });
      throw new Error(`Unexpected API: ${path}`);
    }
    if (url.hostname === 'images.example.invalid') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"/>' });
    if (url.hostname === 'cell411.test') {
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      return route.fulfill({ contentType: /\.(mjs|js)$/.test(file) ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html', body: await fs.readFile(new URL(file, import.meta.url)) });
    }
    if (url.href.startsWith(base) && ['document', 'script', 'stylesheet'].includes(req.resourceType())) return route.continue();
    return route.abort();
  });
  const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.url().endsWith('.css') && !response.headers()['content-type']?.includes('text/css')) errors.push('Stylesheet served without text/css'); });
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector('#sidebar-name').textContent === 'Crop Test');
  const fixture = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1600; c.height = 800;
    const ctx = c.getContext('2d'); ctx.fillStyle = 'blue'; ctx.fillRect(0,0,1600,800); ctx.fillStyle = 'red'; ctx.fillRect(0,0,600,800);
    return c.toDataURL('image/png').split(',')[1];
  }), 'base64');
  async function dimensions(data) {
    return page.evaluate(async data => {
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], {type: 'image/jpeg'}));
      const c = document.createElement('canvas'); c.width = bitmap.width; c.height = bitmap.height;
      const ctx = c.getContext('2d'); ctx.drawImage(bitmap,0,0); bitmap.close();
      const pixel = [...ctx.getImageData(Math.floor(c.width/2), Math.floor(c.height/2), 1, 1).data];
      return {width:c.width,height:c.height,pixel};
    }, data);
  }
  const dialog = page.locator('dialog.photo-editor');
  const action = name => dialog.locator(`[data-action="${name}"]`).click();
  const ready = async () => { await dialog.waitFor({state: 'visible'}); await page.waitForFunction(() => !document.querySelector('dialog [data-action="use"]').disabled); };
  async function select(input, payload = fixture) {
    await page.locator(input).setInputFiles({name: 'fixture.png', mimeType: 'image/png', buffer: payload});
    await ready();
  }
  // Integrated avatar flow: accepting a crop is local; only Save profile uploads.
  await page.locator('#sidebar [data-panel="profile"]').click();
  await page.locator('#panel-profile [data-panel="account"]').click();
  const profileInput = '#profile input[name="avatarFile"]';
  await select(profileInput);
  await action('right'); await action('left'); await action('in'); await action('out'); await action('reset');
  for (const [name, value] of Object.entries({x: 0, y: 0, width: 400})) {
    await dialog.locator(`input[name="${name}"]`).fill(String(value)); await dialog.locator(`input[name="${name}"]`).press('Tab');
  }
  await action('use');
  await page.locator('#profile .upload-draft').waitFor({state: 'visible'});
  assert.equal(avatars.length, 0); assert.equal(puts, 0);
  let draft = await page.locator('#profile .upload-draft').evaluate(async img => btoa(String.fromCharCode(...new Uint8Array(await (await fetch(img.src)).arrayBuffer()))));
  let size = await dimensions(draft);
  assert.equal(size.width, size.height); assert(size.width <= 512); assert(size.pixel[0] > 220 && size.pixel[2] < 35, 'selected crop pixels are red');
  // Save failure preserves the accepted image for retry.
  rejectAvatar = true;
  await page.locator('#profile button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#profile-status').textContent === 'Fixture photo rejected');
  assert(await page.locator('#profile .upload-draft').isVisible());
  rejectAvatar = false;
  await page.locator('#profile button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#profile-status').textContent === 'Profile saved.');
  assert.equal(avatars.length, 2); assert(!(await page.locator('#profile .upload-draft').isVisible()));
  assert.equal((await dimensions(avatars.at(-1))).width, size.width);
  await page.locator('#panel-profile [data-panel="account"]').click(); // Save & Close left the editor
  await select(profileInput); await action('whole');
  draft = await page.locator('#profile .upload-draft').evaluate(async img => btoa(String.fromCharCode(...new Uint8Array(await (await fetch(img.src)).arrayBuffer()))));
  size = await dimensions(draft); assert.equal(size.width, 512); assert.equal(size.height, 512); assert(size.pixel[2] > 220);
  await page.locator('#profile .secondary').click(); // Remove selected photo
  assert(!(await page.locator('#profile .upload-draft').isVisible()));
  await select(profileInput); await page.keyboard.press('Escape');
  assert(!(await dialog.isVisible())); assert.equal(avatars.length, 2);
  assert.equal(await page.locator(profileInput).inputValue(), '');
  assert.equal(await page.evaluate(() => document.activeElement.name), 'avatarFile', 'cancel restores file input focus');
  // A delayed decode must not trap the user after cancellation.
  await page.evaluate(() => { window.originalBitmapDecode = window.createImageBitmap; window.createImageBitmap = (...args) => new Promise(resolve => { window.releaseBitmapDecode = () => resolve(window.originalBitmapDecode(...args)); }); });
  await page.locator(profileInput).setInputFiles({name: 'slow.png', mimeType: 'image/png', buffer: fixture});
  await dialog.waitFor({state:'visible'});
  await action('cancel');
  await page.waitForFunction(() => !document.querySelector('#profile input[name="avatarFile"]').disabled);
  await page.evaluate(() => { window.releaseBitmapDecode(); window.createImageBitmap = window.originalBitmapDecode; });
  await page.locator(profileInput).setInputFiles({name:'invalid.png', mimeType:'image/png', buffer:Buffer.from('not an image')});
  await page.waitForFunction(() => document.querySelector('.photo-editor-status')?.textContent.startsWith('Could not read'));
  assert(await dialog.locator('[data-action="use"]').isDisabled());
  await action('cancel');
  // Integrated chat flow: whole rotated image retains all framing and stays under 1280px.
  await page.locator('#sidebar [data-panel="chat"]').click();
  await page.locator('#chats button').first().click();
  await page.locator('#chat-room').waitFor({state:'visible'});
  const chatInput = '#chat-send input[name="photo"]';
  await select(chatInput); await action('right'); await action('whole');
  await page.locator('#chat-send .upload-draft').waitFor({state:'visible'});
  assert.equal(chats.length, 0);
  await page.locator('#chat-send button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#chat-send .upload-draft').hidden);
  assert.equal(chats.length, 1); assert.equal(messages.length, 1);
  size = await dimensions(chats[0]); assert.equal(size.width, 640); assert.equal(size.height, 1280);
  assert.equal(messages[0].image.name, 'fixture.jpg');
  await page.locator('#sidebar [data-panel="alerts"]').click();
  await page.locator('#create-alert').click(); // the alert wheel lives behind Create alert now
  const alertInput = '#alert input[name="photo"]';
  await select(alertInput); await action('cancel');
  assert.equal(alertRequests.length,0);
  await select(alertInput); await action('whole');
  await page.locator('#alert .upload-draft').waitFor({state:'visible'});
  await page.locator('#alert input[name="headline"]').fill('Fixture alert headline');
  await page.locator('#audience input').first().check();
  await page.locator('#alert button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#send-status').textContent==='Fixture alert retry');
  assert(await page.locator('#alert .upload-draft').isVisible());
  failAlert=false;
  await page.locator('#alert button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#send-status').textContent.startsWith('Sent '));
  assert.equal(alertRequests.length,2);
  assert.equal(alertRequests[0].alert.alertId,alertRequests[1].alert.alertId,'retry preserves alert UUID');
  assert.equal(alertRequests[0].alert.imageData,alertRequests[1].alert.imageData);
  assert((await dimensions(alertRequests[1].alert.imageData)).width<=1280);
  await page.locator('#alerts .alert-open').first().click();
  await page.locator('#alert-detail img[alt="Alert photo"]').waitFor({state:'visible'});
  expiredAlert=true;
  await page.reload();
  await page.locator('#alerts .alert-open').first().click();
  assert((await page.locator('#alert-detail').textContent()).includes('Image expired'));
  assert.equal(await page.locator('#alert-detail img').count(),0);
  await page.locator('#sidebar [data-panel="chat"]').click();
  await page.locator('#chats button').first().click();
  await page.locator('#chat-room').waitFor({state:'visible'});
  // Narrow/touch layout, crop bounds, cancel and subsequent reuse.
  await page.setViewportSize({width:390,height:844});
  await select(chatInput);
  assert(await page.evaluate(() => document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth), 'mobile editor has no horizontal overflow');
  if (process.env.SCREENSHOT_DIR) await page.screenshot({path:`${process.env.SCREENSHOT_DIR}/web-crop-mobile.png`});
  await action('cancel');
  await select(chatInput);
  for (const [name,value] of Object.entries({x:0,y:0,width:300,height:600})) {
    await dialog.locator(`input[name="${name}"]`).fill(String(value)); await dialog.locator(`input[name="${name}"]`).press('Tab');
  }
  await action('use');
  draft = await page.locator('#chat-send .upload-draft').evaluate(async img => btoa(String.fromCharCode(...new Uint8Array(await (await fetch(img.src)).arrayBuffer()))));
  size = await dimensions(draft); assert(Math.abs(size.width-300)<=2); assert(Math.abs(size.height-600)<=2); assert(size.pixel[0]>220);
  assert.equal(chats.length, 1, 'edited draft not uploaded');
  await page.locator('#chat-send .secondary').click();
  await select(chatInput);
  const before = await dialog.locator('canvas').evaluate(c => c.cropper.getData());
  const cropBox = await dialog.locator('.cropper-face').boundingBox();
  await page.mouse.move(cropBox.x + cropBox.width/2, cropBox.y + cropBox.height/2);
  await page.mouse.down(); await page.mouse.move(cropBox.x + cropBox.width/2 + 10, cropBox.y + cropBox.height/2 + 5, {steps:5}); await page.mouse.up();
  const after = await dialog.locator('canvas').evaluate(c => c.cropper.getData());
  assert(after.x !== before.x || after.y !== before.y, 'pointer dragging moves crop');
  await page.evaluate(() => { window.originalToBlob = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = callback => callback(null); });
  await action('use');
  await page.waitForFunction(() => document.querySelector('.photo-editor-status').textContent === 'Could not prepare that photo.');
  assert(!(await dialog.locator('[data-action="use"]').isDisabled()));
  await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = window.originalToBlob; });
  await action('whole');
  await page.locator('#chat-send .upload-draft').waitFor({state:'visible'});
  assert.equal(chats.length, 1, 'export recovery still local');
  assert.deepEqual(errors, []);
  console.log('PASS: real crop pixels, square avatar/centered framing/512 cap, rotation/whole chat/1280 cap, alert draft/retry/detail/expiry, local drafts, deferred upload, failure retry, remove, Escape, corrupt image, mobile layout, cancel/reuse; live APIs untouched.');
} finally { await browser.close(); }
