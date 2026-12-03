// Mints a real reCAPTCHA v2 token by completing the widget on the deployed page.
// Prints the token on stdout (single use, ~2 min life). Fails loudly if Google
// raises an image challenge instead of a clean pass.
const { chromium } = await import('/home/user/.npm-global/lib/node_modules/openclaw/node_modules/playwright-core/index.mjs');
const base = 'https://mail.getcell411.com/app/';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: false, args: ['--no-sandbox', '--lang=en-US', '--window-size=1365,900'] });
try {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1365, height: 900 } });
  const page = await context.newPage();
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.fill('#account input[name="email"]', `mint-${crypto.randomUUID().slice(0, 8)}@example.invalid`);
  await page.fill('#account input[name="password"]', 'synthetic-password');
  await page.click('#account button[value="signup"]');
  await page.locator('#signup-captcha').waitFor({ state: 'visible' });
  const anchor = page.frameLocator('#signup-recaptcha iframe[title="reCAPTCHA"]').locator('#recaptcha-anchor');
  await anchor.waitFor({ state: 'visible', timeout: 15000 });
  await anchor.click();
  // Clean pass checks the box; a risk challenge opens an image dialog instead.
  let token = '';
  for (let i = 0; i < 30; i++) {
    token = await page.evaluate(() => (window.grecaptcha && window.grecaptcha.getResponse()) || '');
    if (token) break;
    const challenge = page.locator('iframe[title="recaptcha challenge expires in two minutes"]');
    if (await challenge.count() > 0 && await challenge.first().isVisible().catch(() => false)) {
      throw new Error('image challenge raised; needs a human click');
    }
    await page.waitForTimeout(500);
  }
  if (!token) throw new Error('no token after checkbox click');
  process.stdout.write(token);
} finally {
  await browser.close();
}
