# LAN build and first phone — 2026-11-17

Supersedes localhost-only and not-installed statements in LOCAL-BACKEND.md.

- Backend HTTP listeners: 127.0.0.1:14411 and 192.168.1.156:14411 only.
- Phone API base: http://192.168.1.156:14411/recovery/.
- LiveQuery WebSocket server: ws://192.168.1.156:14411/recovery.
- PostgreSQL remains loopback-only at 127.0.0.1:15441.
- No firewall, router, boot-service or production-server changes.
- Master-key requests remain restricted to loopback.
- New debug-only manifest/network security resources allow HTTP solely to this LAN IP.
- Gitignored secrets.xml now contains generated LOCAL application/client configuration;
  it does not contain the backend master key or database password.
- Preflight backups and SHA-256 ledger: /home/user/.cache/cell411-lan-preflight-1794932677.
- All previously dirty repo files match their preflight hashes.

## Proof

Phone Wi-Fi address 192.168.1.195 reached /recovery/health with HTTP 200 and status ok
using its own TCP client, without USB forwarding. LAN LiveQuery event check passed.
HTTP smoke checks for signup/login/default-cell persistence/auth/reset rejection passed.

Gradle assembleDebug succeeded in 25 seconds (103 tasks). APK signature verified with
SDK build-tools 33.0.2 apksigner. APK SHA-256:
afa0a360307c4cd3d13974948a8541c193ea34123e4fdae98e2b1573fc6757da.

Connected Moto G Power 5G (2024), serial ZY22KCWGCL, had no previous Cell411 package.
adb install returned Success. Package com.safearx.cell411 version 20.100.20 / 2010020
was installed. am start -W .LoginActivity returned Status ok; process remained running
and LoginActivity was top-resumed. Startup requested SMS and other permissions;
permission choices are separate from verifying backend functionality.

Play Protect showed its older-target-SDK warning. The per-app Install anyway path
was used for this authorized debug installation. Play Protect was not disabled and
no global device security settings were changed.

This proves Wi-Fi backend reachability and app installation/launch, not successful
login in the app, signup UI, alert audience logic, or phone-to-phone notifications.
The restricted cloud allowlist in LOCAL-BACKEND.md is unchanged. No production
credentials/data/providers were enabled. The computer's LAN IP must remain unchanged
for this APK; rebuild if DHCP changes it. Keep the temporary API process running.
