# Web navigation

The web shell uses the existing plain HTML/JavaScript client and shared Parse API; no framework or second backend is needed.

- At 760px and wider, the sidebar starts open and shares the available width with the content. The top-left toggle collapses it without changing pages.
- Below 760px, the sidebar starts closed and overlays the content. Selecting a page, clicking the backdrop, or pressing Escape closes it. Keyboard focus is contained within the open mobile navigation and returns to the toggle on close.
- My Profile renders current account fields and the avatar separately from Edit profile. Missing optional values read “Not provided”; account text is inserted as text, not markup.
- Settings contains existing shared-account patrol/location, password and deletion controls. Appearance (system/light/dark) is browser-local under `cell411-web-appearance`.
- Know Your Rights mirrors the Android copy. FAQ & Tutorials uses the Android FAQ URL. About / Share provides the website and copyable web link. Native-only QR, ringtone, video and background GPS controls are not fabricated on the web; limitations are described in About.
- Bottom tabs remain available. A chat room fills the main content area without covering the sidebar.

## Regression proof

Use an existing Playwright installation (or install Playwright in a separate test environment) and Chrome:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs CHROME_PATH=/usr/bin/google-chrome node web/test-navigation.mjs
node --test js/cell411-server/test/*.test.cjs
```

The browser test serves the checkout through intercepted requests and runs the real client against in-memory Parse responses. It checks desktop/mobile navigation, profile rendering/edit success and failure, pending feedback, settings persistence, theme reload, content, keyboard/backdrop dismissal and logout. No live account is accessed or changed. Optional `SCREENSHOT_DIR` saves rendered evidence in an existing directory.

Set `BASE_URL=https://mail.getcell411.com/app/` to run the same proof against published HTML/module assets. Only the static assets are fetched from production: Parse HTTP requests and LiveQuery are intercepted and stay isolated.

## Publication

Navigation changes live in `web/index.html`; photo editing also loads the static assets listed in [WEB-PHOTO-EDITOR.md](WEB-PHOTO-EDITOR.md). Publish any new assets first. Compare the deployed index hash with the pre-edit baseline, back it up outside the document root, then atomically replace `/var/www/cell411-web/index.html`. No server restart, Android install or changes to `/admin/`, `/parse/` or webmail are required. Verify served bytes match the checkout, run the published-asset browser proof and check the other routes retain their expected responses.
