# Android API 37 modernization

## Reproducible toolchain

- Android Gradle Plugin 9.5.3; Gradle 9.6.0 wrapper with official distribution SHA-256.
- JDK 17 minimum (verification host uses JDK 21).
- Android SDK `platforms;android-37.0`, `build-tools;36.0.0`, `platform-tools`.
- All six included modules compile with API 37. App targets 37 and retains minSdk 27;
  library minSdk 26 remains unchanged. `libbase` is an unused legacy module, but its
  build configuration was inspected and updated too.
- Keep the integrated cropper 4.5.0, RootEncoder 2.7.2, Firebase Messaging 23.3.1
  and other existing dependencies unless the migration requires a change.
  AppCompat 1.8.0 / Activity 1.13.0 and AndroidX test JUnit 1.3.0 / Espresso 3.7.0
  replace legacy navigation/test integrations for current-platform support.
  Security Crypto moves from 1.1.0-alpha06 to stable 1.1.0 with the same storage API.
  This is not a comprehensive dependency/security audit. Security Crypto is now
  deprecated upstream; replacement requires a separate, data-preserving migration.

```sh
export ANDROID_HOME="$HOME/Android/Sdk"
./scripts/build-android.sh :cell411:assembleDebugAndroidTest testDebugUnitTest :cell411:lintDebug
```

The build generates a debug APK and test APK, not an app-store release. Do not use
`uploadApk` for local validation. No upload/push is part of this procedure.

## Behavioral changes

- Apply system-bar/cutout/IME insets explicitly, including server settings and
  streaming screens. Do not opt out of platform edge-to-edge protections.
- Use AndroidX back dispatch for the main fragment stack and photo editor.
- Declare the LiveQuery service's `specialUse` foreground type and permission
  with an explicit subtype describing ongoing community alert/chat subscriptions; its notification opens the launcher, not
  a Service class masquerading as an Activity. Store distribution still requires
  review of foreground-service eligibility; this is not a policy approval.
  Do not misclassify this as `remoteMessaging` (SMS continuity between devices)
  or finite `dataSync` to evade their semantic/lifecycle requirements.
- Gate location foreground startup on location grants and enabled device location;
  stop safely if eligibility changes before Service creation. Defer prohibited background
  or while-in-use starts and retry on visible Activity resume. Let Android
  determine visibility instead of rejecting Application-context callbacks from
  an otherwise foreground settings screen. Never disable
  battery/security protections to keep a connection alive.
- Camera streaming is foreground-UI-only: hiding the Activity stops broadcast,
  recording and preview; returning resumes preview only. No automatic broadcast.
- Persist camera photos on a worker and return the picker result on the UI thread.
- Android 17 requests Nearby devices access before saving literal private/.local
  servers or starting a private RTMP endpoint; retry is deliberate, not automatic.
  This does not resolve arbitrary DNS names on the UI thread. Private addresses
  behind public-looking DNS names require permission via system app settings.

## Safe device regression command

Install the same app/test APKs using `adb -s SERIAL install -r PATH`. Stop if signing
conflicts or Play Protect requests human action; do not uninstall/clear user data.

```sh
adb -s SERIAL shell am instrument -w -r -e captureProof true -e class cell411.compat.ModernAndroidTest,cell411.ui.ip.PhotoCropTest com.safearx.cell411.test/androidx.test.runner.AndroidJUnitRunner
```

The modernization suite never logs in, changes the server, sends an alert, opens
an RTMP socket, or starts a recording. Preview testing runs only when camera/mic
permissions already exist and no streaming destination is configured. It briefly
uses a synthetic loopback destination, never presses Start, and removes it in a
finally block. It recovers only its exact synthetic fixture after an interrupted
run; it never clears an unrelated destination. A skip is not a pass for that path. Photo crop tests use synthetic
images and intercept results without uploading. Do not run account-dependent
`ResumeRecoveryTest` or alert tests indiscriminately against a personal account. Opt-in screenshots are written only for account-free
server settings and the no-destination streaming screen under app external files
`modernization-proof/`; inspect them privately, not in repository history.

## Official compatibility references

Verified against the current official release notes and Maven artifact metadata:

- https://developer.android.com/build/releases/agp-9-5-0-release-notes
  (Gradle 9.6.0, build tools 36.0.0, JDK 17 minimum, maximum API 37).
- https://dl.google.com/dl/android/maven2/com/android/tools/build/gradle/maven-metadata.xml
  (9.5.3 stable; 9.6 alpha not selected).
- https://services.gradle.org/distributions/gradle-9.6.0-bin.zip.sha256
- https://developer.android.com/develop/background-work/services/fgs/service-types
- https://developer.android.com/about/versions/14/behavior-changes-14
- https://developer.android.com/about/versions/15/behavior-changes-15
- https://developer.android.com/about/versions/16/behavior-changes-16
- https://developer.android.com/about/versions/17/behavior-changes-17

## Remaining acceptance scope

Real two-account alerts, FCM delivery, background location uploads, notification
taps from an actual message, provider RTMP/RTMPS delivery and local recording need
consenting account/provider tests. A build or account-free launch does not prove
these work. Android 17 local-network permission and certificate-transparency
requirements also affect private/self-hosted endpoints: public HTTPS default
server validation does not establish LAN compatibility. Test an API-37 runtime,
minimum API 27, large screens and release signing separately. Existing SMS
permissions also require a policy/feature review before any store submission;
this modernization is not Play-distribution approval. The two available
Moto phones run API 35 and 36, not API 37.

## Verification record (2026-12-02)

Frozen debug APK SHA-256:
`b937ea0052e176e0507a4b9946a735b4a91d3d26d715c3b6bdf918ca1b35c9b5`.

- `assembleDebug`, `assembleDebugAndroidTest`, `testDebugUnitTest` and
  `:cell411:lintDebug` succeed with the checked-in wrapper. The sanitized
  `install-secrets` task uses the tracked recovery template rather than a private
  keys directory.
- JVM tests: 96 passed, zero failures/errors/skips (app 77, model 11, utils 6,
  lex 1, logic 1).
- Lint: zero errors, 362 warnings. Existing baseline was not regenerated to hide
  new migration errors. Warnings include legacy/deprecated APIs, resources and
  an older third-party custom-lint registry; this is not a zero-warning audit.
- The same frozen APK upgrades both existing Moto installations with `install -r`;
  their original install timestamps and existing permission grants are preserved.
  No uninstall, data clearing, protection changes, or signing workaround occurs.
- Devices: Moto G Power 2025 on Android 16/API 36; Moto G Power 5G 2024 on
  Android 15/API 35. Installed package metadata confirms minSdk 27 / targetSdk 37.
- The 2025 phone retains approved foreground location, camera, microphone and
  notifications; background location is not granted. The 2024 phone retains
  ungranted location/camera/microphone/notifications. No grants are fabricated.
- Private screenshots of server settings and the no-destination streaming screen
  are inspected on both phones: system bars do not cover the form or status,
  and the no-destination message is readable. System-bar contrast was corrected
  after the initial visual check. Screenshots are deliberately excluded from Git.
- The camera lifecycle regression reproduced an invalid-surface resume crash
  during development. The fix gates preview on both resumed lifecycle and valid
  surface; the regression subsequently passes on the permission-approved phone.
- After the final preview/background/resume check, the 2025 phone's camera service
  reports `Active Camera Clients: []`, with a Cell411 camera disconnect event;
  capture is actually released, not merely hidden behind another Activity.
- Final identical-APK device suite: 2025 phone 11 passed / 0 failed / 0 skipped;
  2024 phone 10 passed / 0 failed / 1 skipped (camera/microphone not granted).
  Each run includes the five modernization checks and six synthetic photo-crop
  checks. The runner prints `OK (11 tests)` even with an assumption skip, so the
  explicit per-test status counts above are authoritative.
- Normal launcher cold-start succeeds on both phones. On the permission-ungranted
  2024 phone, the real pre-login Server settings button opens ServerSettingsActivity,
  and the system Back key returns to LoginActivity without granting permissions or
  saving a server change.
