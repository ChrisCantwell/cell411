# Post-signup consent startup regression (2026-11-17)

## Cause and repair
The phone persisted its signup, then failed constructing UserConsentFragment.
ModelBaseFragment asserted LiveQueryService.opt().isReady() while the service
was still null. FragmentSelector intentionally requests consent before starting
LiveQuery. Consent only needs the authenticated user, not a live model service;
it now extends BaseFragment. Other model screens retain their readiness checks.

## Device regression
1. With an authenticated user who has not consented, and no LiveQuery service
   running, launch LoginActivity (also repeat after a process stop).
2. Expect Privacy Policy Update, four unchecked checkboxes, and the OK control;
   no rotating-logo-only screen or fragment-construction exception.
3. Do not accept consent automatically. Restart without accepting: account and
   consent screen must remain, without another signup or data clearing.

Verified on USB Moto G Power ZY22KCWGCL after `adb install -r` and process
stop/relaunch: consent screen renders, all four checkboxes remain unchecked.
Existing account and local session retained. No consent or phone permissions
were granted by the repair. APK build passed; six backend regressions passed;
git diff --check passed. Full post-consent application startup remains untested.
Pre-edit work backed up outside repo under ~/.cache/cell411-consent-repair;
all ten pre-existing dirty-file hashes and sizes unchanged.

## Follow-up: OK did not save (2026-11-17)
The checked/enabled OK control left consent absent from the database. The custom
SDK signup path published a Cloud-returned user without setting its global
session token. Signup now uses its existing credentials through the normal
login path before publishing the authenticated current user. An isolated Java
regression executes the production signup method: successful session setup,
signup rejection, and login rejection pass; the exact HEAD method fails with
`session not established`. Run `python3 client-android/tests/test_signup_session.py`.

Consent now reads the current user at save time, shows pending/error feedback,
prevents repeat clicks while saving, and leaves navigation to FragmentSelector.
The selector requires a saved (not dirty) consent flag before advancing.
Persisted-object JSON logging was removed to avoid logging session contents.
The phone's saved currentUser file was already absent during investigation; its
server account remains intact. A fresh interactive login is required. End-to-end
consent save and post-consent services are not yet verified. No database consent
flag was manually set, no password reset was performed, and app data was not cleared.
