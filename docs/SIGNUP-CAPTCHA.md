# Signup captcha (reCAPTCHA v2)

New accounts must pass a Google reCAPTCHA v2 "I'm not a human robot" check.
Enforcement is **server-side**; the widgets only mint tokens.

## Keys

- Site key (public, embedded in clients): `6LfecTcuAAAAAKKj1T0FrDJMUTG5f1fA6u0U2mwc`
- Secret key: stored only in `/etc/cell411-backend/config.json` (`recaptchaSecret`)
  or `CELL411_RECAPTCHA_SECRET`, never in this repository.
- Google Cloud project **Cell411**, key label "Cell411 signup",
  domain `mail.getcell411.com`, free tier.

## Server

- `cloud/lib/captcha.cjs`
  - `verifyCaptcha(token, remoteIp)` calls Google siteverify; **fails closed**
    when the secret is unconfigured.
  - `requireParam(params, remoteIp)` gates the `signUp` cloud function.
  - `requireSignup(req)` gates any other non-master `_User` creation via the
    transient `captchaToken` field; `strip(req)` unsets it before persistence.
  - Tokens are never persisted or logged; failures return generic messages.
- `cloud/signUp.cjs` verifies `params.captchaToken` first and returns
  `{success:false, message:"captcha verification failed"}` on failure.
- `cloud.cjs` `_User` beforeSave applies `requireSignup` for non-master creates.
- Master-key work (migrations/imports) is exempt by design.
- `_User` CLP `create: requiresAuthentication` also refuses raw REST signups
  (`{"code":101,"error":"Permission denied"}`), so the `signUp` cloud function
  is the single signup path for both clients.

## Web

- `index.html`: `#signup-captcha` block with a v2 widget rendered on the first
  "Sign up" press; the token is attached to the `functions/signUp` call.
- `captcha.html`: tiny standalone page that renders the same widget and delivers
  the token through `AndroidBridge.onToken/onExpired` — shared with the Android
  dialog.

## Android

- `cell411.login.SignupCaptchaDialog`: cancellable dialog hosting a WebView of
  `https://mail.getcell411.com/app/captcha.html` (JavaScript on, no file/content
  access, non-allow-listed navigations blocked, teardown on dismiss).
- `cell411.login.SignupCaptchaBridge`: token state machine
  (EMPTY/PENDING/READY/EXPIRED); token is transient and never logged.
- `RegisterFragment` calls the shared `signUp` cloud function with
  `{username: email, email, password, captchaToken, firstName, lastName,
  mobileNumber, ...}`; the server creates the five default private cells.

## Testing

- `js/cell411-server/test/captcha.test.cjs`, `test/signUp.test.cjs` — gate
  behavior (missing/bogus tokens refused; tokens stripped before persistence).
- `web/test-signup-captcha.mjs` — Playwright UI contract (gate shown, expired
  refused, token attached) with stubbed Google + Parse.
- `web/mint-captcha-token.mjs` — mints a real token by completing the widget
  (headless IPs usually get an image challenge; that is Google behaving as
  intended).
- `web/prove-account.mjs` — live account lifecycle; requires a real
  single-use token in `CELL411_CAPTCHA_TOKEN`.
