# Android server selection

The Android client now defaults to `https://app.cell411.org/parse/`.
`https://mail.getcell411.com/parse/` remains the identical same-backend legacy
default and stays selectable; both hostnames resolve to the same Parse service.
The Parse endpoint is selected at runtime; it no longer uses the old LAN URL or
appends the legacy `recovery` flavor to the selected URL. LiveQuery derives its
server from the same Parse configuration. Other historical flavor-specific local
file names remain unchanged, but their data is cleared on a server switch.

## Usage

1. Open Cell411. Before login, tap **Server settings** at the bottom of the login /
   consent screen. This control does not wait for the server to respond.
   After login, use **Server settings** in the toolbar overflow menu.
2. Enter a hostname, such as `app.cell411.org`, or a complete HTTPS Parse URL,
   such as `https://example.com:8443/recovery/`. A bare hostname or root URL uses
   `/parse/`; an explicit non-root mount path is retained.
3. Tap **Save server**, review the destination and local-data warning, then confirm.
   The app closes. Reopen Cell411 and log in to the selected server.
4. **Use app.cell411.org** restores the default address in the editor. It does
   not save or clear anything until Save and confirmation.

HTTPS is required. Credentials, query strings, fragments, invalid hosts/ports,
encoded path segments, and relative paths are rejected. The setting is persistent
across process restarts but excluded from Android backup; reinstalling/resetting
application data returns to the default. The UI deliberately does not silently
fall back to another server if the chosen one is unreachable. URL validation is
syntax validation, not a server health or certificate probe.

## Server switching and upgrade behavior

Switching closes the current process before a new Parse configuration is created.
Before any superclass startup / Parse initialization on the next launch, Cell411
removes its local Parse identity/session, internal preferences/databases/caches,
app-private documents and downloaded external app files/caches. This includes
consent and user settings. It does not delete server-side accounts or public media.
The new endpoint is stored separately under Android's no-backup directory, using
an atomic file and a pending-reset marker. A failed reset prevents startup, and is
retried next launch; old server sessions must never be reused against a new host.
Selecting the same normalized endpoint is a no-op and preserves the active login.

The first launch of this feature also clears legacy local state before moving
from the old fixed LAN endpoint to the HTTPS default. Plan to log in again after
installing this update. This also protects against Android restoring old sessions
without the matching no-backup server selection.

## Backend compatibility

The APK uses the deployed public client configuration from
`reports/cell411-backend-20261124/PUBLIC-CLIENT.json` (outside this repository):

- Parse REST endpoint: `https://app.cell411.org/parse/`
- LiveQuery endpoint: `wss://app.cell411.org/parse/`
- Application ID: `cell411-live`
- Public client key: `cell411-public-android-v1`

Both `app.cell411.org` and `mail.getcell411.com` resolve to the same backend and
answer identically for Parse REST and LiveQuery. The signup bot-check page stays
on the legacy host (`https://mail.getcell411.com/app/captcha.html`) because
`app.cell411.org/app/` currently redirects to the web app root and does not serve
that page; the captcha URL is independent of the selected Parse server.

These non-secret client identifiers are tracked in `server_settings.xml`; the old
ignored recovery resources are preserved but no longer supply the Parse app/client
identity. An alternate backend must accept these values; changing the URL does not
change them. Never put a master key in Android resources or the settings UI.
Backend deployment is handled separately. A read-only GET to the public Parse
config endpoint using these exact app/client identifiers returned HTTP 200.

## Build and verification

APK: `/home/user/.openclaw/workspace/main/cell411/client-android/cell411/build/outputs/apk/debug/cell411-debug.apk`

Use JDK 17 and the existing Gradle wrapper:

```sh
cd client-android
./gradlew :cell411:assembleDebug --offline
```

The checked-in `local.properties` refers to `/opt/Android/Sdk`, unavailable on this
host. Verification temporarily pointed that file at the already-installed SDK
`/home/user/.cache/cell411-android-sdk`, then restored its exact original bytes.
No SDK, Gradle, backend, mail, or deployment configuration was permanently changed.

Focused behavior verification runs the actual production Java address validator
and persistence/reset class against isolated filesystem-backed Android doubles:

```sh
python3 -m unittest discover -s client-android/tests -p test_server_configuration.py -v
```

Coverage: HTTPS default and hostname/path normalization, explicit ports/IPv6,
invalid address rejection, legacy-state reset, same-server no-op, persistence,
restart-only cleanup, session/database/private-document/external-cache isolation,
ordinary restart preservation, switching back to the default, and lifecycle
callbacks for plain settings activities alongside existing BaseActivity tracking.

`assembleDebug` passed. `:cell411:testDebugUnitTest` had no source tests.
An independent static review found the shared lifecycle callback incorrectly
casting plain activities to BaseActivity; the guard was corrected and the
production callback is covered by a focused executable Java regression. Existing neighboring tests: aggregate map, device location,
and signup session passed. The pre-existing `test_alert_send.py` fails to compile
its Java test doubles because they lack `pop()` and `showToast(String)`; the same
failure was recorded before this implementation. Its source was not changed.
No device was connected during verification: installation, rendered UI,
TalkBack/large-font layout, and end-to-end login against the deployed HTTPS server
remain unverified. No APK was published or uploaded.

## Final artifact evidence

Final APK SHA-256:
`72dc1d4a561d8bc60420e1b5356bf4a0ea09263789533cb41e8e7396b6eb4bb7`.
APK Signature Scheme v2 verified with the Android SDK `apksigner`.
Final build: 103 tasks, successful in 21 seconds. Final focused suite: two new
behavior/lifecycle tests passed; full Python Android suite: five passed, one
pre-existing alert-harness compiler failure (same baseline failure).
Pre-existing dirty-file backup, binary diffs, and hash ledger:
`/tmp/cell411-android-preflight-tyjeptlq`.
All pre-existing dirty files retain their original SHA-256; no changes were staged.
