# Cell411 — community revival (experimental beta)

Android and web clients for community-coordinated assistance. This is experimental software, not a replacement for emergency services. Do not rely on it for guaranteed alert delivery or response. Test with coordinated, non-emergency exercises and consenting participants.

## Attribution and license

Derived from [Copblock.App / Cell411](https://gitlab.com/copblock.app/cell411), baseline commit `9ecde276` (2023-09-07). Original author notices and bundled third-party licenses remain applicable. Revival changes include Android recovery, server selection, OpenStreetMap maps, and a browser client.

**The root LICENSE is a customized Boost license, not unmodified Boost-1.0.** It contains additional restrictions on use by organizations funded primarily through specified coercive means, explicitly including governments, law enforcement, and military contractors. Read [LICENSE](LICENSE) in full. Do not describe this repository as standard Boost-licensed or OSI-approved. Third-party components retain their own licenses.

## Try the experimental preview

Tester landing page: https://app.cell411.org/beta.html — web app, debug-signed Android APK, checksums, limitations, and reporting guidance. This is a development preview, not a production-signed Android release. Use branch `community-beta`; inherited upstream branches/tags are not this audited snapshot.

## Android debug build

Install JDK 17 or 21, Android SDK platform 37.0 (API 37), build-tools 36.0.0, and platform-tools. The checked-in toolchain is AGP 9.5.3 / Gradle 9.6.0; all modules compile against API 37, the app targets 37, and its minimum remains API 27. Dependency resolution requires internet access; use the checked-in Gradle wrapper. On Linux/macOS:

```sh
export ANDROID_HOME="$HOME/Android/Sdk"
./scripts/build-android.sh
```

The script creates ignored legacy resource placeholders from `docs/recovery-secrets.xml` only if absent. These placeholders contain no production credentials; runtime server selection and public client identifiers are tracked in `server_settings.xml`. No private Firebase file, production keystore, master key, or database dump is required. SDK paths are local configuration, not source.

For unit tests and lint, run `ANDROID_HOME="$HOME/Android/Sdk" ./scripts/build-android.sh testDebugUnitTest :cell411:lintDebug`. Device regression instructions and compatibility notes: [Android modernization](docs/ANDROID-MODERNIZATION.md).

APK: `client-android/cell411/build/outputs/apk/debug/cell411-debug.apk`.

```sh
adb devices -l
adb -s DEVICE_SERIAL install -r client-android/cell411/build/outputs/apk/debug/cell411-debug.apk
```

Approve USB debugging on your own device when prompted. Debug builds are development-signed, not app-store releases. Do not uninstall an existing installation to bypass a signing conflict without first preserving its data.

The default server is `https://app.cell411.org/parse/`; review the destination before signing in or sharing location. See [Android server settings](docs/ANDROID-SERVER-SETTINGS.md). Public application/client identifiers are not privileged server credentials. Never embed a Parse master key in a client.

## Web client

Live beta: https://app.cell411.org. Source is in `web/`; serve through HTTPS for browser location and media permissions. Feature scope: [WEB-FEATURE-LIST.md](docs/WEB-FEATURE-LIST.md).

## Beta limitations and reporting

- Push/background delivery is not guaranteed; do not assume an alert reaches a sleeping phone.
- Location sharing exposes sensitive information: use test accounts and deliberate permissions.
- iOS and legacy credential/data archives are excluded from this focused publication; no iOS revival build is offered.
- Historical investigation documents describe earlier snapshots and are not current setup instructions.
- Report reproduction steps, platform/build, expected/actual behavior, and redacted screenshots. Do not post passwords, session tokens, precise private locations, or other people's personal data.

Start with signup/login, denied permissions, cell membership, map selection, and coordinated two-device alerts. A successful build or launch alone does not prove end-to-end delivery.

## Legacy iOS contributor source

See [client-ios](client-ios/README.md) for the sanitized inherited iOS snapshot. It is incomplete, unmaintained, not Xcode/build-verified, and not adapted to the revived backend. Credentials and proprietary SDK payloads are excluded. macOS/Xcode integration and security work are needed before use.
