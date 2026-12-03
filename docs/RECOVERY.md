# Cell411 recovery investigation — 2026-11-17

## Source and scope

- Upstream: https://gitlab.com/copblock.app/cell411
- Baseline: `9ecde276` (2023-09-07), branch `main`.
- Local work branch: `recovery/initial-audit`.
- Clean clone before edits. No live backend, DNS, website, upstream branch, or app-store changes.

## Verdict

The repository includes native Android and iOS clients, a Parse backend, cloud functions,
and PostgreSQL schema artifacts. A revival is plausible, but this checkout is not a
self-contained deployable release. Android is the best first target; a website recovery
does not restore the API, account service, geolocation, or background alert delivery.

## Backend findings

| Area | Evidence | Consequence |
| --- | --- | --- |
| Runtime | `js/cell411-server/index.mjs` | Requires `PARSE_FLAVOR` and private `$HOME/.parse/config-*.json`; no usable documented development bootstrap. |
| Dependency age | `js/lib/parse-server/package.json` | Vendored `5.0.0-xxx` declares Node <18; host Node is 24.22.2. Do not assume compatibility. |
| Maintained alternative | npm registry checked 2026-11-17 | Parse Server 9.11.0 supports the host Node release; assess custom fork/schema behavior before replacing it. Prefer maintained Parse, not an unrelated custom backend rewrite. |
| Cloud startup | `cloud/main.cjs`, `cloud/geocode.cjs` | Loads all cloud modules; geocoder reads additional private credential files at load time and calls a separate service on port 1336. |
| Authentication | `cloud/logIn.cjs` | Debug code calls `process.exit(0)`; subsequent code references undefined `loadData`. This function is not usable. Android's login screen uses the Parse SDK login API instead. |
| Signup | `cloud/signUp.cjs` | Five group saves were unawaited; the fifth save mistakenly saved group four again. Fixed locally, tested. This is not a transactional provisioning implementation: earlier groups/account may remain after a later failure. |
| Password reset | `cloud/setPassword.cjs` | No caller authorization before a master-key password write; credentials logged; save not awaited. Fixed locally to require `req.master === true`, remove logs, and await save. Public user password reset should use Parse's verified reset flow instead. |
| Uploads | `cloud/sendUpload.cjs` | Builds a shell command with caller-supplied purpose/object ID, starts a separate upload executable, lacks demonstrated object-ownership authorization. Must replace/repair before exposure. |
| Alerts | `cloud/sendAlert.cjs`, `cloud/lib/createAudience.cjs` | Audience and alert code exists but requires behavioral integration tests, membership/authorization checks, and a real receiving-device test. |
| Replies | `cloud/sendAlertResponse.cjs` | Calls `sendPush`, for which this inspection did not locate a definition. Needs reconciliation with Android LiveQuery notification flow. |
| Sync | `cloud/getUserData.cjs` | Module-global `lastLoadTime` shared by concurrent requests, unawaited fetch, and alert filtering after query execution need review. |
| Storage | `sql/empty.sql`, `json-schema/` | Schema artifacts exist, but no verified repeatable bootstrap/migration has been executed. Do not import archived user data as a development fixture. |

## Local changes and proof

Changed only:

- `js/cell411-server/cloud/signUp.cjs`
- `js/cell411-server/cloud/setPassword.cjs`
- Added corresponding tests under `js/cell411-server/test/`.
- Added this recovery record.

Run from repository root:

```sh
node --test js/cell411-server/test/*.test.cjs
git diff --check
```

Signup baseline: 1 passed, 2 failed. Password reset baseline: 0 passed, 3 failed.
After fixes: 6 passed, 0 failed. These are isolated cloud-handler tests using VM/Parse
stand-ins, not a claim of database, HTTP, or mobile end-to-end success.
31 backend JavaScript source/test files passed `node --check` at the signup checkpoint;
subsequent password-reset changes also passed parser checks.

## Recovery milestones

1. Reproducible isolated Parse/PostgreSQL development stack with generated test credentials,
   environment configuration, schema bootstrap, and no dependency on old production services.
2. HTTP integration proof: signup/login, five groups, two-user friendship/cell membership,
   scoped alert persistence/audience, recipient subscription, and response.
3. Android debug APK connected only to that stack. Test on two devices, including screen-off,
   network loss/reconnect, denied/revoked location and notification permissions, and restart.
4. Repair uploads/geocoding and prove reliable background notification delivery; reconnect
   modern external providers only where the client actually needs them.
5. Port/repair iOS on a Mac with Xcode and separate Apple signing/push setup.
6. Only after those proofs: deployment, onboarding, and store/distribution work.

The revival target should first be a private two-phone demonstration, not restoration
of old production accounts or an immediately public emergency-response service.

## Android build observations

- Gradle wrapper 8.2.1 downloaded and ran successfully.
- Debug build attempted with JDK 17; Gradle configuration reached compile-task
  dependency resolution, then failed because no Android SDK is installed.
- An isolated SDK is being prepared at `/home/user/.cache/cell411-android-sdk`.
- No APK or device-level functionality has yet been verified.

## Independent mobile source review

A read-only mobile audit confirmed that Android and iOS target different backend
generations: Android builds the API path by appending `parse_api_flavor` to
`parse_api_url`, whereas iOS initializes against Back4App. A single restored hostname
is not enough. Android also vendors its own Parse SDK under `lex/`; preserve protocol
behavior when modernizing either side. LiveQuery WebSocket routes are required for
Android's alert/chat updates, not merely HTTP endpoints.

Android baseline: Gradle 8.2.1 / AGP 8.0.2 / compile and target SDK 33 / minimum SDK 27.
iOS baseline: Objective-C, iOS 10 deployment target, Parse 1.19.2, Firebase 8.9.1,
Google Maps/Places 4.2.0, retired Fabric/Crashlytics, and bundled binary frameworks.
iOS needs a Mac/Xcode build and significant dependency reconciliation; Android-first
is a materially smaller path to a demonstration.

Do not use old production configuration for test builds. A development APK must use
inert or local endpoint resources and fresh credentials. No production account, push,
or map credentials were loaded as part of this investigation.

### Reproduce the isolated Android build

`docs/recovery-secrets.xml` contains deliberately nonfunctional `example.invalid`
endpoints and non-production identifiers, not recovered production credentials.
The generated app resource is gitignored. Do not install this configuration over an
existing real configuration. From `client-android`, with JDK 17 and SDK 33 available:

```sh
test -f cell411/src/main/res/values/secrets.xml || cp ../docs/recovery-secrets.xml cell411/src/main/res/values/secrets.xml
JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64 ANDROID_HOME=/home/user/.cache/cell411-android-sdk ./gradlew :cell411:assembleDebug --no-daemon --console=plain
```

First SDK-equipped build compiled the library modules but the app compile failed on
four missing Parse resource names, confirming that secret-resource generation is a
separate build prerequisite. A second build includes the inert configuration above.
Logs are in `/home/user/.cache/cell411-android-sdk/assemble-debug*.log`.

### Verified Android result

Configured build **succeeded** in 27 seconds (103 tasks). Debug APK:
`client-android/cell411/build/outputs/apk/debug/cell411-debug.apk` (about 11 MiB).
`apksigner verify` succeeded. Package identity is `com.safearx.cell411`, version
`20.100.20` / `2010020`, minimum SDK 27, target SDK 33.
SHA-256: `c7b82da33c070a6beae1824f27c786a64e4738962f949de544df221b8fa9a615`.

This supersedes the earlier build-in-progress notes: an APK is now verified as built
and signed, **not** as running on a device or connected to a functioning backend.
Its endpoints intentionally do not resolve. No emulator/device test or real alert
was performed. Next executable milestone is the isolated backend and two-client
integration demonstration described above.
