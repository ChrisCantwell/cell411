# Optional alert photos

## Shared contract

`sendAlert` accepts optional `params.alert.imageData`, a plain base64 image (no data-URL prefix or remote URL), alongside the normal problem type, UUID, location, note and audience. It still refuses legacy `photo` filenames, `video`, and standalone Photo/Video problem types. No retired `sendUpload` handler is enabled.

After authentication, input bounds and audience authorization, the server decodes/recompresses the image to a JPEG with maximum edge 1280px and maximum stored size 500KiB. Image validation fails before any alert persistence. The JPEG base64 string, seven-day `imageExpiresAt` Date and `imageExpired=false` marker are saved on the Alert in the same operation as its existing recipient ACL. There is no separately uploaded public Parse.File or orphaned file to clean up after an unsuccessful send.

Alert objects contain the inline JPEG bytes, so reads/queries/LiveQuery have the same audience access restrictions as the alert. The beforeSave guard rejects direct client Alert creation and changes to owner, audience, ACL or image fields; trusted cloud saves remain allowed. Existing _User permissions and other class CLPs are unchanged. New Alert fields are added by a narrow schema helper which preserves existing CLPs. List payloads include attached image bytes; keep query limits bounded when extending the clients.

Retries with the same UUID return the original alert without recompression, replacement or duplication. The web client reuses the UUID for an unchanged failed/uncertain submission; Android retains the composer's UUID until success. Editing the web payload after a failure starts a different logical request.

The image sweeper runs every 15 minutes and removes expired Alert.imageData, then sets imageExpired=true. Both clients suppress an expired image based on the timestamp even before the sweep. Chat expiry and permanent profile avatars retain their separate existing behavior. An already downloaded recipient copy cannot be remotely recalled.

## Clients

- Web: optional Photo file input in the alert form opens the shared crop/rotate dialog. Accepted edits stay in a removable local preview until Send. Send failure retains the draft. Alert detail displays the private inline JPEG or “Image expired”.
- Android: choose a normal alert type, then Add photo. The existing camera/gallery crop picker uses free-form framing and rotation. A removable preview is kept as a bounded JPEG in private cache; only its path (not a large bitmap/base64 string) and the request UUID/note enter saved state. Disk reads/base64 encoding and detail image decoding run on workers with view-lifecycle guards. Missing cache bytes fail the send and ask for reselection.
- The dead top-left `img_upload_photos` map view and its unused Java references are removed. The existing legacy radial Photo/Video wedges are not redefined by this change.

## Verification

- `node --test js/cell411-server/test/*.test.cjs`: 40 tests, including private-image bounds, failure atomicity, audience ACL, duplicate UUID, client tamper rejection and physical byte removal on expiration.
- `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s client-android/tests -v`: 19 regressions; the extracted Java sender harness includes worker-only photo reads and failed-draft retry behavior.
- `web/test-photo-editor.mjs`: rendered crop/pixel proof plus alert cancel, draft, uncertain/failing send, same-UUID retry, attachment detail and expired detail. `web/test-navigation.mjs` remains green. Published-asset proofs intercept account API calls.
- Android `cell411.ui.alert.AlertPhotoTest`: three local synthetic on-device cases verify bounded JPEG cache encoding/restoration/removal, optional no-photo behavior and absence of the dead map resource. No alert is sent by these tests.
- Handset checks confirm Add photo opens the shared picker and Back restores enabled Add photo/Send controls. A real handset-to-recipient alert send was not performed on the signed-in user's account.
- `test/live-alert-image-proof.cjs` is an explicit operational canary, not an automatic unit test. It creates three disposable accounts, establishes friendship, sends one synthetic photo alert, checks recipient read / stranger and anonymous denial / ACL and image tampering denial / idempotent retry / corrupt-image refusal, then deletes only the generated accounts and owned records. Host-held config is read in-process and never printed. This canary passed on the live backend. The actual seven-day wait was not performed; deletion is covered by isolated sweeper tests.

## Publication

Backend: back up and replace only `cloud/sendAlert.cjs` and `cloud/lib/images.cjs` under `/opt/cell411/backend/`, preserve service-group readability, then restart the remote `cell411-backend` service and wait for loopback `http://127.0.0.1:14411/parse/health`. Baselines/backups for this rollout are under `/var/backups/cell411-before-alert-images-20261128/`.

Web: back up the existing `/var/www/cell411-web/index.html` and `cell411-client.mjs` into the same backup directory; replace the module and then the index atomically. Existing editor assets and CSS MIME mapping are unchanged. Verify served bytes, published browser proof, root webmail 200, admin 302 and Parse health 200.

Android: assembleDebug with the temporary local SDK override restored afterward; install the final APK with `adb -s ZD222RY3JM install -r`, then force-stop/relaunch. Keep SDK 33 and unrelated generated test cache out of the commit.
