# TestFlight Runbook (cell411 iOS)

## Prerequisites

- Apple Developer account with **2FA restored** — currently **BLOCKED**; restore 2FA before anything below will work.
- Xcode with `xcodebuild`, `altool` (or `iTMSTransporter`) on the build Mac.
- Distribution certificate + App Store provisioning profiles for both bundle ids (see Bundle-ID Dance).
- Filled-in `ExportOptions-testflight.plist` (replace `TEAM_ID_HERE`, `SIGNING_IDENTITY_HERE`, and the two profile placeholders).

## Bundle-ID Dance (known quirk)

- Xcode builds the app as `org.example.cell411`.
- The Simulator install rewrites the finished app to `com.safearx.cell411`.
- The notification service extension **MUST stay** `org.example.cell411.notificationservice` during validate/build. Never rewrite it.
- The `provisioningProfiles` keys in `ExportOptions-testflight.plist` must exactly match the `CFBundleIdentifier` values of the app being exported. The world-facing App Store id is expected to be `com.safearx.cell411`: if the distribution build is rewritten to it, change the plist key `org.example.cell411` to `com.safearx.cell411` and use that App ID's profile. The extension key stays `org.example.cell411.notificationservice`.

## Archive and Export

```sh
cd client-ios

xcodebuild -project cell411.xcodeproj -scheme cell411 \
  -destination 'generic/platform=iOS' \
  -archivePath build/cell411.xcarchive archive

# Optional re-sign pass (uses scripts/sign-cell411-device.sh):
# SIGNING_IDENTITY='Apple Distribution: <name> (<TEAM_ID>)' TEAM_ID=XXXXXXXXXX \
#   scripts/sign-cell411-device.sh build/cell411.xcarchive/Products/Applications/cell411.app

xcodebuild -exportArchive \
  -archivePath build/cell411.xcarchive \
  -exportOptionsPlist ExportOptions-testflight.plist \
  -exportPath build/export
```

## Upload to App Store Connect

```sh
xcrun altool --upload-app -f build/export/cell411.ipa \
  -t ios --apiKey <KEY_ID> --apiIssuer <ISSUER_ID>
```

(Or `xcrun iTMSTransporter` with the same credentials. No notarization step — `xcrun notary` is not part of the App Store Connect flow.)

## Do Not Commit

- `Secrets.h`
- `GoogleService-Info.plist`
- The NoMac key (any file containing it)

Keep these local or in the secret store only.

## First Device Install

1. Install the TestFlight build on the iPhone. TestFlight builds do **not** require Developer Mode.
2. If instead installing a dev-signed build straight from Xcode, enable **Developer Mode**: Settings > Privacy & Security > Developer Mode (reboot required).
3. Launch, accept the notification permission prompt, verify alerts arrive on the notification service extension path.
