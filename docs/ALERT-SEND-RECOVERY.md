# Alert send recovery — 2026-11-17

## Report and causes

On second Moto G Power (2025), Crime Send recognized taps but remained on the composer. Logs showed repeated failed cloud requests with null location; no visible failure.

- `Cell411` instantiated `LocationServiceMock`, which always returned null and requested no location permissions.
- Recovery cloud allowlist did not load `sendAlert`; old handler was unfinished and its response keys disagreed with Android.
- Android did not catch request exceptions or prevent repeated sends, and audience initialization was not invoked when opening the composer.
- Nested cloud request GeoPoints arrive as JSON wire objects, requiring validation/conversion.
- Global audience proximity originally required PostGIS, absent from the PostgreSQL alpine recovery container.

## Repair scope

Android now uses actual device fixes without synthetic/default fallback; rejects missing or older-than-five-minute locations; displays initial audience choices, disables Send while pending, preserves the composer on failure, and reports confirmed saved alerts distinctly from push delivery. Photo/video remain unsupported. A per-composer UUID supports safe retries. Map location controls also reject null fixes rather than throwing.

Global patrol selection is capped at 1001 candidates and rejects overflow above 1000; validated device points are filtered with the SDK distance function at an inclusive 50-mile radius, without PostGIS.

Backend validates authentication, problem type, numeric GeoPoint, note, UUID and selected audiences. Explicit cells must be owned/joined by caller; friends/public cells/global opt-in patrol recipients are deduplicated. Read ACL is restricted to audience, write to owner. Persistence completes before success, with deterministic IDs for retry deduplication. No push, upload, or external delivery is enabled.

Runtime changes: recovery cloud allowlist adds `sendAlert.cjs`, SDK custom object IDs enabled alongside existing server option. Original runtime cloud file backed up; existing secrets/network/database settings retained. This remains a temporary recovery process, not a boot service.

## Evidence and limitations

- Android Java-harness tests exercise production send success, errors, invalid responses, initialization, duplicate taps, and missing/fresh/stale/out-of-order locations.
- Backend tests cover authorization, audience/ACL, validation, save failure, retry collision, and wire GeoPoints.
- Real HTTP canary uses a separate synthetic test account and a clearly marked self-only alert. Verifies rejection, persistence, retry identity and ACL without replaying the user's Crime alert or invoking push.
- Installed repaired APK on serial `ZD222RY3JM` with replacement install, preserving account. Device confirmed location access granted, system Location enabled, and GPS/network/fused fixes delivered to app. UI showed readable location/server errors instead of silently staying put.
- Evidence, original dirty-file copies, patch manifests and build logs: `/home/user/.cache/cell411-alert-repair`.

Successful user-driven send from the repaired phone and two-phone alert receipt remain to be verified. The first phone still needs this newer location/send APK. No commit/push.

Final verification: four Android Java-harness tests and 23 backend tests passed; final APK SHA-256 `be6da3238fcbb16e98084708ebf9c602f8a278737551fc5166d425cba235d143`. Global + friends + public-cells real HTTP canary passed after a read-only preflight guaranteed no other account near the synthetic point. Recovery backend process session `ember-sable` is healthy. All pre-existing dirty-file hashes remained unchanged.
