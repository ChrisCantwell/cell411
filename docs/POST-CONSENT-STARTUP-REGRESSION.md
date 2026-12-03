# Post-consent startup repair — 2026-11-17

Observed on USB Moto G Power: consent persisted but LoginActivity remained on rotating-logo screen.

## Causes and repairs

- `AggMap.get` used `TreeMap.computeIfAbsent` with an `AggRel` factory that inserts into the same map. Android threw `ConcurrentModificationException`, leaving LiveQueryService unready. Use explicit lookup then the existing self-registering factory.
- `relations.cjs` called `user.fetch()` without awaiting or preserving request authentication. The detached rejection terminated the recovery backend. Use the already authenticated and fetched `req.user` supplied by Parse; retain anonymous rejection.

## Evidence

- Backend confirmed consent true before repair; account and login data were not cleared.
- Aggregate regression executes production Java map against a self-registering aggregate double. Original source throws the same exception; repair passes cache identity and distinct-key checks.
- Two Android Java-harness tests and eight backend tests passed; Android debug build, JS syntax check and diff whitespace check passed.
- Replacement APK installed successfully. Recovery backend restarted with repaired handler, same config and LAN scope.
- Phone reached Cell411 main UI with Map, Friends, Cells, Alerts and Chat tabs. Log records `FragmentSelector.run: We are done!`; actual relationship request completed in 0.104 seconds with five private cells. Screenshot and preflight evidence under `/home/user/.cache/cell411-agg-repair`.
- All pre-existing dirty-file hashes remained unchanged. New scope: AggMap.java, relations.cjs, their regression tests and this document. No commit or push.

This proves startup, not maps, push delivery, alert sending, or two-phone response behavior. Backend remains a temporary recovery process, not a boot service.
