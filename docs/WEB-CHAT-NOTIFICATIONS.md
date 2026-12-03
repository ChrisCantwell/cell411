# Browser incoming-chat notifications

## Enable

Reload https://app.cell411.org/, sign in, and open Settings → Chat notifications
→ Enable browser notifications. Accept the browser's notification prompt.
Opt-in is per browser profile and origin. The app never prompts automatically.
Disable through the same button; logout clears local worker authentication,
removes the server subscription when reachable, and unsubscribes the browser.

Notifications can arrive with the tab closed when the browser/OS permits Web
Push background activity. Fully quitting a browser or disabling background
activity can prevent delivery. iPhone/iPad requires an installed Home Screen app.
Denied permission must be changed in browser/site settings.

## Architecture and privacy

Use the maintained web-push 3.6.7 library and standard Push API/service workers,
without an additional paid service or Firebase project changes. Android keeps
its existing Firebase delivery. Chromium's browser push transport can itself
use Google's push infrastructure, while Firefox and Safari use their providers.

The existing ChatMsg afterSave hook and PushDelivery queue choose authorized
recipients excluding the author, recheck current ACLs at drain time, and deliver
to both Android PushDevice and browser PushBrowser subscriptions. Browser
delivery is initially ChatMsg-only. No actual chat message is sent by setup.

Cloud functions webPushConfig, registerWebPush, and unregisterWebPush require
an authenticated caller. Subscription records have master-only CLPs and empty
object ACLs. Endpoint URLs and encryption keys never enter client-readable
records or logs. Registration accepts only approved HTTPS push-provider hosts;
other hosts, credentials, custom ports, and malformed keys are rejected.
Each random per-browser installation capability is stored hashed server-side.
Expired (404/410) provider subscriptions are deleted; other failures retry.
Browser delivery does not require Android Firebase credentials. Monotonic
IndexedDB generations, atomic conditional binding/cleanup, and serialized
server-side generation checks prevent delayed account-switch requests from
replacing newer registrations. Disabled rows retain only ordering metadata
and a hashed endpoint tombstone, not subscription keys, to reject stale enables.
Server mutation serialization assumes the current single backend process;
multiple replicas would require database-level compare-and-swap.

The private VAPID signing key stays on the server at
/etc/cell411-backend/web-push-vapid.json (root:cell411-backend, 0640).
Preserve it across deployments; rotating it invalidates existing subscriptions.
No signing key is stored in Git or sent to the browser; webPushConfig returns
only readiness and the public key.

Push payloads contain message identity and recipient identity, never message
text, sender names, location, or session tokens. The worker uses its same-origin
IndexedDB account binding to fetch the message under the user's session before
showing the generic “New chat message” notification. The binding contains the
same session capability already persisted by the web app; it is cleared on
logout. The worker rechecks account/server/session after fetching and keeps a
bounded message-ID dedupe list. It does not cache message bodies.

Notification clicks focus a same-origin app tab or open a new one. The app
fetches the message and room under the current session and uses existing
ensureChatRoom authorization before opening the composer. An old notification
cannot open a different account's chat.

## Deployment and verification

Backend additions are cloud/lib/webpush.cjs and the existing push.cjs integration;
no cloud.cjs overwrite is needed. web-push 3.6.7 was already installed on the
live server; dependency locks now record it. The server signing key was generated
locally on that server, without printing private material.

Deploy index.html, cell411-client.mjs, browser-push.mjs, push-storage.js, and
chat-notifications-sw.js to the existing web root. Serve scripts with JavaScript
Content-Type; do not cache service-worker updates indefinitely. The worker has
root scope but does not intercept app fetches or provide offline caching.

Verified: 28 combined backend/worker/policy tests; rendered opt-in, permission
denial, subscription setup, warm/fresh-tab click routing, and logout tests
against deployed assets with synthetic APIs; existing desktop/mobile profile
and navigation regressions; native service-worker installation in Chromium;
live protected schema/public-key readiness; backend public health.

Commands (set PLAYWRIGHT_MODULE to an installed playwright-core entry point):

    node --test js/cell411-server/test/{push,webpush,chat,relations}.test.cjs web/test-notification-worker.mjs web/test-friend-profile-policy.mjs
    TMPDIR=/tmp BASE_URL=https://app.cell411.org/ node web/test-browser-notifications.mjs

Real provider-to-user-browser delivery remains to be confirmed after that
browser's owner opts in. Synthetic tests and worker registration do not prove
OS tray delivery, and no account message was sent for these tests.
