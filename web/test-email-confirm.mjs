// Email-confirmation UX contract with isolated Parse stubs: never reads or
// mutates a live account and never contacts Google.
// npm install --no-save playwright (or set PLAYWRIGHT_MODULE to an existing installation).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://cell411.test/';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [];
const resends = [];
const RESEND_MESSAGE = 'If that address has an account, a new confirmation email is on its way.';
// Login fixture modes: success, unverified (code 205 + "not verified"),
// other205 (code 205 but different message), invalid (generic error).
let loginMode = 'success';
// Signup fixture modes: ok (live shape: success WITHOUT a session token -
// parse-server never mints sessions for Cloud Code requests), withSession
// (tolerated shape), fail (success:false with a specific server message).
let signupMode = 'ok';
const DUPLICATE_MESSAGE = 'An account with this email already exists. Try signing in, or use Forgot Password.';
const reCaptchaStub = `
  window.grecaptcha = {
    ready: (cb) => cb(),
    render: (id, opts) => { window.__captchaOpts = opts; }
  };
  window.__complete = () => { if (window.__captchaOpts) window.__captchaOpts.callback('synthetic-token-123'); };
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
      if (path === 'functions/signUp') {
        const username = route.request().postDataJSON().username;
        if (signupMode === 'fail') return route.fulfill({ json: { result: { success: false, message: DUPLICATE_MESSAGE } } });
        const user = { objectId: 'new-user', username };
        if (signupMode === 'withSession') user.sessionToken = 'synthetic-only';
        return route.fulfill({ json: { result: { success: true, user } } });
      }
      if (path === 'functions/resendVerification') {
        const body = route.request().postDataJSON();
        resends.push(String(body.email || ''));
        return route.fulfill({ json: { result: { success: true, message: RESEND_MESSAGE } } });
      }
      if (path === 'login') {
        if (loginMode === 'unverified') return route.fulfill({ status: 400, json: { code: 205, error: 'User email is not verified.' } });
        if (loginMode === 'other205') return route.fulfill({ status: 400, json: { code: 205, error: 'Object not found' } });
        if (loginMode === 'invalid') return route.fulfill({ status: 400, json: { error: 'Invalid username/password.' } });
        return route.fulfill({ json: { objectId: 'login-user', username: 'fixture@example.invalid', email: 'fixture@example.invalid', sessionToken: 'synthetic-only' } });
      }
      if (path === 'users/me') return route.fulfill({ json: { objectId: 'login-user', firstName: '<Test>', lastName: 'Person', email: 'fixture@example.invalid', consented: true } });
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
  await page.fill('#account input[name="email"]', 'confirm-me@example.invalid');
  await page.fill('#account input[name="password"]', 'synthetic-password');

  // Signup (captcha gate first, like the real flow), then the check-email panel.
  await page.click('#account button[value="signup"]');
  await page.locator('#signup-captcha').waitFor({ state: 'visible' });
  await page.evaluate(() => window.__complete());
  await page.click('#account button[value="signup"]');
  await page.locator('#email-verify').waitFor({ state: 'visible' });
  assert(await page.locator('#account').isHidden(), 'signup form replaced');
  assert(await page.locator('#app').isHidden(), 'app stays hidden until confirmed');
  assert.equal(await page.textContent('#email-verify h1'), 'Check your email');
  assert.match(await page.textContent('#email-verify'), /We sent a confirmation link to confirm-me@example.invalid\. Click it to activate your account, then log in\./);
  assert.match(await page.textContent('#email-verify'), /It can take a minute to arrive - check your spam folder too\./);
  assert.equal(await page.evaluate(() => localStorage.getItem('cell411-web-session')), null, 'unverified signup grants no session');

  // Resend calls the cloud function with the signup address and shows its message.
  await page.click('#email-verify-resend');
  await page.waitForFunction(selector => document.querySelector(selector).textContent.includes('on its way.'), '#email-verify-status');
  assert.deepEqual(resends, ['confirm-me@example.invalid']);

  // Back to login restores the form.
  await page.click('#email-verify-back');
  await page.waitForFunction(() => !document.querySelector('#account').hidden && document.querySelector('#email-verify').hidden);

  // A signup failure shows the server's specific message, not a generic one.
  signupMode = 'fail';
  await page.fill('#account input[name="email"]', 'dupe@example.invalid');
  await page.fill('#account input[name="password"]', 'synthetic-password');
  await page.click('#account button[value="signup"]');
  await page.waitForFunction(msg => document.querySelector('#account-status').textContent === msg, DUPLICATE_MESSAGE);
  assert.equal(await page.textContent('#account-status'), DUPLICATE_MESSAGE, 'signup errors show the server message');
  assert(await page.locator('#email-verify').isHidden(), 'failed signup shows no check-email panel');

  // The tolerated shape (sessionToken present) also lands on check-email.
  signupMode = 'withSession';
  await page.fill('#account input[name="email"]', 'with-session@example.invalid');
  await page.fill('#account input[name="password"]', 'synthetic-password');
  await page.click('#account button[value="signup"]');
  await page.locator('#email-verify').waitFor({ state: 'visible' });
  await page.click('#email-verify-back');
  await page.waitForFunction(() => !document.querySelector('#account').hidden && document.querySelector('#email-verify').hidden);
  signupMode = 'ok';

  // Unverified login (code 205 + "not verified"): inline message + resend affordance.
  loginMode = 'unverified';
  await page.fill('#account input[name="email"]', 'unverified@example.invalid');
  await page.fill('#account input[name="password"]', 'synthetic-password');
  await page.click('#account button[value="login"]');
  await page.locator('#email-unverified').waitFor({ state: 'visible' });
  assert.match(await page.textContent('#account-status'), /Your email is not confirmed yet\. Check your inbox \(and spam folder\) for the confirmation link\./);
  await page.click('#email-unverified-resend');
  await page.waitForFunction(selector => document.querySelector(selector).textContent.includes('on its way.'), '#email-unverified-status');
  assert.deepEqual(resends, ['confirm-me@example.invalid', 'unverified@example.invalid']);
  assert(await page.locator('#app').isHidden(), 'unverified login must not open the app');

  // Code 205 without the "not verified" message keeps the plain error path.
  loginMode = 'other205';
  await page.click('#account button[value="login"]');
  await page.waitForFunction(() => document.querySelector('#account-status').textContent === 'Object not found');
  assert(await page.locator('#email-unverified').isHidden(), 'no resend affordance for unrelated 205');

  // Generic login errors keep the existing behavior.
  loginMode = 'invalid';
  await page.click('#account button[value="login"]');
  await page.waitForFunction(() => document.querySelector('#account-status').textContent === 'Invalid username/password.');
  assert(await page.locator('#email-unverified').isHidden());

  // Successful login still opens the app.
  loginMode = 'success';
  await page.click('#account button[value="login"]');
  await page.waitForFunction(() => !document.querySelector('#app').hidden);
  assert(await page.locator('#email-verify').isHidden());

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ checkEmailPanel: true, resendWired: true, unverifiedLogin: true, otherErrors: true, successfulLogin: true }));
} finally {
  await browser.close();
}
