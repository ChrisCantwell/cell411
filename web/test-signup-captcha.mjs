// Signup captcha UI contract with isolated Parse + Google stubs: never reads or
// mutates a live account and never contacts Google.
// npm install --no-save playwright (or set PLAYWRIGHT_MODULE to an existing installation).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://cell411.test/';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [];
const signups = [];
const logins = [];
const reCaptchaStub = `
  window.grecaptcha = {
    ready: (cb) => cb(),
    render: (id, opts) => {
      window.__captchaOpts = opts;
      window.__captchaRenderCount = (window.__captchaRenderCount || 0) + 1;
      const host = document.getElementById(id);
      if (host) host.textContent = 'synthetic checkbox';
    },
    getResponse: () => window.__captchaTokenValue || ''
  };
  window.__complete = () => { if (window.__captchaOpts) window.__captchaOpts.callback('synthetic-token-123'); };
  window.__expire = () => { if (window.__captchaOpts) window.__captchaOpts['expired-callback'](); };
  if (window.onWebCaptchaLoad) window.onWebCaptchaLoad();
`;
try {
  const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  await context.addInitScript(() => {
    window.WebSocket = class extends EventTarget { send() {} close() {} };
  });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'www.google.com' && url.pathname.startsWith('/recaptcha/')) {
      return route.fulfill({ contentType: 'text/javascript', body: reCaptchaStub });
    }
    if (url.pathname.startsWith('/parse/')) {
      const path = url.pathname.slice(7);
      const body = route.request().postDataJSON() || {};
      if (path === 'functions/signUp') {
        signups.push(body);
        return route.fulfill({ json: { result: { success: true, user: { objectId: 'new-user', username: body.username, sessionToken: 'synthetic-only' } } } });
      }
      if (path === 'login') {
        logins.push(body);
        return route.fulfill({ json: { objectId: 'new-user', username: body.username, sessionToken: 'synthetic-only' } });
      }
      if (path === 'users/me') return route.fulfill({ json: { objectId: 'new-user', firstName: '<Test>', lastName: 'Person', email: 'fixture@example.invalid', consented: true } });
      if (path === 'functions/relations') return route.fulfill({ json: { result: { objs: {}, rels: {} } } });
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

  await page.goto(base);
  await page.fill('#account input[name="email"]', 'captcha-proof@example.invalid');
  await page.fill('#account input[name="password"]', 'synthetic-password');

  // First signup press must reveal the widget and refuse to call the API.
  await page.click('#account button[value="signup"]');
  await page.locator('#signup-captcha').waitFor({ state: 'visible' });
  assert.match(await page.textContent('#account-status'), /complete the check/i);
  assert.equal(signups.length, 0, 'signup API must not fire before the captcha');
  assert.equal(await page.evaluate(() => window.__captchaRenderCount), 1, 'widget rendered once');

  // An expired token falls back to the gate (still logged out).
  await page.evaluate(() => window.__expire());
  await page.click('#account button[value="signup"]');
  await page.waitForTimeout(200);
  assert.match(await page.textContent('#account-status'), /complete the check/i);
  assert.equal(signups.length, 0, 'expired token must not call the API');
  assert.equal(await page.evaluate(() => window.__captchaRenderCount), 1, 'widget not re-rendered');

  // Completing the check lets the next press through with the token attached.
  await page.evaluate(() => window.__complete());
  await page.click('#account button[value="signup"]');
  await page.waitForTimeout(300);
  assert.equal(signups.length, 1, 'signup API fired after the captcha');
  assert.equal(signups[0].captchaToken, 'synthetic-token-123', 'token attached');
  assert.equal(signups[0].username, 'captcha-proof@example.invalid');

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ gateShown: true, expiredRefused: true, tokenAttached: true }));
} finally {
  await browser.close();
}
