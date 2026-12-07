# Cell411 iOS — Modernization Audit and Build Checklist

Date: 2026-12-06
Repo: `~/.openclaw/workspace/main/cell411/client-ios`
Purpose: make the legacy iOS client build with Xcode 26 / iOS 26 SDK and ship via TestFlight.

## 1. Snapshot

- Native Objective-C (168 `.m`, 179 `.h`) with 1 Swift file (`C411Interop.swift`). Not cross-platform.
- 7 targets: `cell411`, `iER`, `GTA`, `ro112`, two notification-service extensions, plus tests. White-label variants duplicate the same pod set.
- CocoaPods 1.11.2; 81 pod entries; no `.xcworkspace` checked in.
- `IPHONEOS_DEPLOYMENT_TARGET = 10.0` (extensions 9.2), `SWIFT_VERSION = 5.0`, `ENABLE_BITCODE = NO`.
- `EXCLUDED_ARCHS[sdk=iphonesimulator*] = arm64` — blocks Apple-silicon simulators.
- Bundle identifiers are sanitized to `org.example.cell411`; signing team is blank. Real identifiers/team must be restored for a device build.
- App icons exist in four asset catalogs, each with a 1024×1024 entry. Launch screen storyboard is configured.
- `NSAppTransportSecurity → NSAllowsArbitraryLoads = true`.
- No `PrivacyInfo.xcprivacy` anywhere.
- Entitlements: push (`aps-environment = development`) and app group `group.org.example.cell411`.

## 2. Hard blockers

1. **Deployment target below Apple's floor.** Xcode 26 uploads require an iOS 26 SDK build and a minimum deployment target of iOS 13. This project is 10.0/9.2.
2. **Dead dependency: Fabric/Crashlytics 3.14.** Fabric was shut down in 2020; the pod no longer exists as a supported product. Must migrate to Firebase Crashlytics.
3. **Firebase 8.9.1.** Current Firebase is a major-version jump with API changes and a much newer minimum iOS version. Plan on iOS 15+; confirm against release notes during migration.
4. **GoogleMaps/GooglePlaces 4.2.0.** Current SDK is many majors ahead; Places was split into its own SDK with a different API.
5. **Simulator architecture hack.** `EXCLUDED_ARCHS arm64` was a workaround for fat-framework pods; on Apple silicon it prevents the Simulator from running at all. Removing it forces a real pod modernization.
6. **ATS disabled.** `NSAllowsArbitraryLoads` must go, or be replaced with narrow exceptions after an endpoint audit.
7. **No privacy manifest.** Required for third-party SDKs and required-reason APIs; App Store review checks it.
8. **`UIRequiredDeviceCapabilities = armv7`.** armv7 is not buildable with current Xcode; remove.

## 3. Deprecated code inventory

| Area | Files | Action |
|---|---|---|
| `UIAlertView` | 5 | Replace with `UIAlertController` |
| `openURL:` | 14 | Replace with `UIApplication openURL:options:completionHandler:` |
| `NSURLConnection` | 2 | Move to `NSURLSession`/AFNetworking |
| `AddressBook` | 3 | Replace with Contacts framework |
| `AssetsLibrary` | 3 | Replace with Photos framework |
| `UIGraphicsBeginImageContext` | 2 | Use `UIGraphicsImageRenderer` |
| `keyWindow` | 1 | Use scene/window lookup |

## 4. Dependency disposition

| Pod | Locked | Status | Plan |
|---|---|---|---|
| Firebase/{Core,Auth,Database,Storage} | 8.9.1 | old | Upgrade to current; verify API changes |
| Fabric + Crashlytics | 1.10.2 / 3.14.0 | **dead** | Remove; adopt Firebase Crashlytics |
| GoogleMaps / GooglePlaces | 4.2.0 | very old | Upgrade; split Places SDK |
| SDWebImage | 3.7.x | ancient | Upgrade to 5.x (API renames) |
| MBProgressHUD | 0.9.1 | ancient | Upgrade to 1.2.x |
| AFNetworking | 3.2.1 | maintenance | Keep initially; consider URLSession later |
| JSQMessagesViewController | pinned | **abandoned 2017** | Replace with MessageKit, or vendor and patch |
| Parse (git) | pinned | maintenance mode | Keep for now; plan ParseSwift long term |
| OpenInGoogleMaps | pinned | abandoned | Replace with `UIApplication.open` URL scheme |
| OBShapedButton, MAGCheckbox, LGPlusButtonsView | pinned | ancient | Replace with small local UI code |

## 5. Phased checklist

### Phase 0 — Account and signing (blocker, no code)
- [ ] Identify the Apple Developer team that owns the Cell411 App Store Connect record and bundle IDs.
- [ ] Confirm whether Chris can be added to that team, or a new bundle ID/app record is required.
- [ ] Decide team ID, bundle IDs per target, and provisioning strategy.
- [ ] Create App Store Connect API key (scoped) for CI/agent use. Never use the account password.

### Phase 1 — Toolchain baseline (first paid Mac session)
- [ ] `pod install` on Xcode 26; capture the exact failure list.
- [ ] Raise deployment targets to iOS 15 (or 13 if Firebase allows) in project and Podfile.
- [ ] Remove `EXCLUDED_ARCHS[sdk=iphonesimulator*]`, `armv7` capability, and bitcode leftovers.
- [ ] Delete the `post_install` deployment-target hack once pods are current.
- [ ] Get a clean Simulator build of `cell411` only. Ignore white-label targets until the base builds.

### Phase 2 — Dependency modernization
- [ ] Remove Fabric/Crashlytics; add Firebase Crashlytics; replace `[Fabric with:]` in `AppDelegate`.
- [ ] Upgrade Firebase; fix Auth/Database/Storage call sites.
- [ ] Upgrade GoogleMaps and migrate Places to the current SDK.
- [ ] Upgrade SDWebImage 3→5; fix `sd_setImageWithURL` variants.
- [ ] Upgrade MBProgressHUD; replace removed APIs.
- [ ] Replace JSQMessagesViewController with MessageKit, or vendor the pod and patch for Xcode 26.
- [ ] Replace OpenInGoogleMaps, OBShapedButton, MAGCheckbox, LGPlusButtonsView with local code.

### Phase 3 — Platform compliance
- [ ] Replace `UIAlertView`, `openURL:`, `NSURLConnection`, AddressBook, AssetsLibrary, `UIGraphicsBeginImageContext`.
- [ ] Restore ATS: remove `NSAllowsArbitraryLoads`; add narrow exceptions only where endpoints require them.
- [ ] Add `PrivacyInfo.xcprivacy` for the app and each third-party SDK; declare required-reason APIs.
- [ ] Update Info.plist usage strings; add any missing purpose strings (contacts, tracking).
- [ ] Verify background modes are still justified (`audio`, `bluetooth-central`, `location`, `remote-notification`).
- [ ] Confirm app icon and launch screen under current asset rules.

### Phase 4 — Build, sign, ship
- [ ] Device build with the real team and bundle ID.
- [ ] Archive, export, upload to TestFlight via App Store Connect API key.
- [ ] Smoke test on Chris's iPhone: login, alerts, chat, map, push, photo upload.
- [ ] Automate: GitHub Actions macOS runner or NoMac session running `xcodebuild` + `altool`/`notarytool` equivalent for upload.

### Phase 5 — White-label targets
- [ ] After `cell411` is green, repeat for `iER`, `GTA`, `ro112`.
- [ ] Consider consolidating shared pods into a single target with xcconfigs to cut maintenance.

## 6. Effort estimate (Mac-hours)

| Phase | Estimate |
|---|---|
| Phase 0 account/signing | 1–2 h (mostly waiting on account access) |
| Phase 1 toolchain baseline | 3–6 h |
| Phase 2 dependencies | 12–25 h |
| Phase 3 platform compliance | 6–12 h |
| Phase 4 build/sign/TestFlight | 3–6 h |
| Phase 5 white-label | 6–12 h |
| Testing and regressions | 8–15 h |
| **Total** | **40–80 Mac-hours** |

At NoMac's $0.90/hour that is $36–72 of compute, plus the $99 Apple Developer membership. Well below hardware purchase, and it fails cheaply if the estimate is wrong.

## 7. First paid session plan (target: 90 minutes)

1. Provision NoMac; install Xcode 26 and CocoaPods.
2. Clone the repo; run `pod install`; record every resolver/build error verbatim.
3. Produce a dependency resolution report: which pods still resolve, which are gone from the spec repo.
4. Attempt the minimal patch set: deployment target 15, remove arm64 exclusion, remove Fabric, add Firebase Crashlytics.
5. Stop at the first irreducible blocker (likely JSQMessagesViewController or GoogleMaps) and report exact errors.
6. Do not attempt signing until Phase 0 is answered.

## 8. Open questions for Chris

- Who owns the App Store Connect record and the real bundle IDs?
- Is the app currently live on the App Store, or TestFlight-only, or unpublished?
- Does the backend (`app.cell411.org`) still serve the legacy client's API version?
- Which white-label variants actually need to ship?
