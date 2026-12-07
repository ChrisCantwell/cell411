# Cell411 legacy iOS source archive

Historical, unmaintained Objective-C/Swift client. This is a sanitized, incomplete recovery snapshot, not a current supported app. It is NOT build-verified, tested, deployment-ready, or safe for emergency use. No macOS/Xcode build was available. Backend adaptation and a full security review are required.

## Recovery limitations

Many inherited image, font, sound and other resource files are zero-byte placeholders in the recovered Git snapshot. They have not been recovered or visually verified. Vendored Pods and proprietary PSLocation/Wowza SDK frameworks were excluded, rather than approving opaque artifacts. Project references to excluded dependencies and Firebase deployment plists remain as historical setup clues; they are not proof of a working project. No signing identities, provision profiles or service accounts are provided.

## Setup for maintainers (not a verified recipe)

1. Use a separate macOS/Xcode development environment. Review all project targets (Cell411, iER, GTA, ro112 and notification extensions). Do not ship old white-label identifiers/assets without permission.
2. Review `Podfile` and `Podfile.lock` before running CocoaPods. They record historical dependencies, not current compatibility or security approval. Resolve dependencies from verified upstream sources and regenerate generated project support locally. This recovery executed no inherited scripts and installed no dependencies.
3. Replace missing/empty resources with licensed assets. Reimplement proprietary location/streaming integrations, or obtain SDKs under suitable licenses; do not assume permission to redistribute old SDKs.
4. Configure an isolated backend. All recovered runtime HTTP/streaming endpoints were redirected to reserved `example.invalid` placeholders. Review Parse authentication/data models, Firebase rules/auth/storage, map provider configuration, alert delivery, media, and phone verification before use. Public third-party attribution links remain.
5. `cell411/Utilities/Secrets.h.example` is a safe example with an intentional compile-time error. Copy it to the ignored local `Secrets.h` only while adapting the integration. Remove that error only after completing integration review. Never embed provider/server secrets in a client. Firebase example plists require fresh local non-production configuration; the original deployment files were removed. Historical project references must be updated locally.
6. Select your own bundle IDs, app groups, signing team and provisioning. All inherited shell build phases were disabled. Regenerate CocoaPods support phases after reviewing their contents; do not re-enable obsolete Fabric upload commands.
7. Build and test on Xcode/device/simulator; check dependency vulnerabilities, privacy permissions, transport security, runtime logging, push handling, and server authorization. Historical iOS 10 settings do not imply compatibility with current toolchains.

## Disabled/removed integrations

Direct client-side Twilio SMS and obsolete white-label photo multipart calls now fail closed and require authenticated, rate-limited backend implementations. Streaming login/SDK license literals and commented API credentials were removed. Fabric/Crashlytics upload build actions were disabled; their imports/dependency declarations may still require migration/removal. Runtime Parse, Firebase, maps, media and white-label integrations are legacy code to adapt, not configured services. No credentials were tested, rotated, revoked or sent to any service.

## Provenance and licensing

Source was exported from the inherited `client-ios` tree without Git history. Preserve the repository root customized LICENSE, original copyright headers, translator/author attribution and `THIRD_PARTY_NOTICES`. The repository root license does not relicense third-party code. `Podfile.lock` records historical versions/checksums and the Parse upstream Git revision; these are provenance clues, not authentication of recovered dependency payloads. Preserved dependency license/acknowledgment files are under `THIRD_PARTY_NOTICES/Pods`. Embedded third-party helper source retains its notices. Missing or ambiguous redistribution rights remain a release blocker.

## Review status

Automated whole-file text scans plus targeted contextual review and an independent source review were performed. Parent review ran Gitleaks on the final snapshot: its sole finding was a CocoaPods FirebaseAuth dependency checksum in Podfile.lock, not a credential. This is not a claim of a complete semantic/manual review of every line, a clean secret-scanner attestation, or a secure/reproducible build. Independent publication review must approve the exact final tree. Runtime code still handles sensitive contacts, location, alerts, health/profile and chat data; privacy and logging remediation remain necessary before any use.

### Simulator sign-in checks

From the iOS checkout, install the locked CocoaPods dependencies with
`pod install` and open `cell411.xcworkspace`. Keep local secrets and the iOS
Firebase configuration out of Git. The Cell411 scheme builds the app as
`com.safearx.cell411` and its notification extension as
`com.safearx.cell411.notificationservice`; the CocoaPods embed phase copies
MapLibre into the app during the build.

Use a signed-out Simulator and grant the location access needed for the test.
Before running UI tests from an ad-hoc Simulator build, sign the app with
`scripts/sign-cell411-simulator.sh /path/to/cell411.app`. That helper preserves
the minimal `com.apple.application-identifier` entitlement from
`cell411/simulator-keychain.entitlements`; without it, Parse cannot persist the
session token in the Simulator keychain and the session will not survive a
relaunch.

In the shared Cell411 scheme, run
`cell411UITests/cell411UITests/testSignInForm` for a credential-free smoke
test. For the live `testSessionSurvivesRelaunch` test, supply
`TEST_RUNNER_CELL411_UI_TEST_EMAIL` and
`TEST_RUNNER_CELL411_UI_TEST_PASSWORD` in the Xcode test environment so the
values reach the UI-test runner. Use a dedicated test account.
Do not commit credentials, the populated run configuration, or test artifacts
that may contain account data. These tests do not validate delivery of push
notifications or chat messages.
