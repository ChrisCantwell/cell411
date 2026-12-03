# Local recovery backend — 2026-11-17

## Historical endpoint discovery (read-only)

The tracked Android template `keys/secrets.xml.empty` sets `parse_api_url` to
`https://dev.copblock.app/` and flavor to `empty`, yielding the API base
`https://dev.copblock.app/empty/`. The hostname resolves to `173.255.237.17`.
ARIN RDAP identifies its network as LINODE; account ownership is not established.

At inspection, root HTTPS returned 200 with a placeholder page, while `/empty/health`,
`/empty/serverInfo` and `/empty/functions/relations` returned generic nginx 500 pages.
This establishes a reachable host and broken tested API routes, not the failure's cause.
No login, account creation, remote config change or restart was attempted.
`pro.copblock.app` did not resolve. iOS instead references the shared Back4App API;
its unauthenticated health request returned 401, which does not establish that the
particular Cell411 application on that shared provider exists or works.

## Temporary local stack

Runtime directory: `/home/user/.cache/cell411-recovery-backend`.
PostgreSQL container: `cell411-recovery-postgres`, image `postgres:16-alpine`.
Only host binding: `127.0.0.1:15441` to database port 5432.
Database is fresh synthetic test data; no old user database imported.
Container writable-layer storage survives stop/start, but NOT container removal;
this is a disposable test database, not production storage.

API: Parse Server 9.11.0, Parse SDK 8.7.0, Express 5.2.1.
Only host binding: `http://127.0.0.1:14411/recovery/`.
Cloud allowlist: repository `signUp`, `setPassword`, `checkLogin`, `relations`.
Other original cloud handlers and before-save hooks deliberately are not loaded.
`relations` is loaded but has not passed an integration test yet.
No upload, geocoding, external push or actual sendAlert handler is enabled.

Generated test credentials live in `config.json` and `postgres.env` (mode 0600),
not this repository. Never copy those files to documentation or build artifacts.
`server.cjs`, `cloud.cjs`, `smoke.cjs`, `livequery-smoke.cjs`, `package.json` and
`package-lock.json` in the runtime directory capture the runnable harness.
The server loads cloud sources from this checkout; this is not a standalone release.

Parse's default `directAccess:true` produced a ClassesRouter undefined-params error
on real signup. Setting `directAccess:false` routes cloud SDK operations through HTTP
and passes signup/login/persistence checks without editing installed dependencies.

Start (if stopped):

```sh
docker start cell411-recovery-postgres
cd /home/user/.cache/cell411-recovery-backend
node server.cjs
```

The current API was launched as a temporary background process, not a boot service.
Stop the API process and `docker stop cell411-recovery-postgres` to stop the test stack.
Do not stop unrelated services. No host firewall or system scheduler was changed.

## Verified checks

- `/recovery/health` returns `{"status":"ok"}`.
- Cloud signup persists a real fresh test user.
- Standard REST login returns a session token.
- Five distinct default PrivateCell objects persist in PostgreSQL.
- Authenticated checkLogin succeeds.
- Anonymous setPassword is rejected.
- WebSocket LiveQuery subscription receives a persisted Alert create event.
- Existing six VM cloud regression tests still pass.

Run `node smoke.cjs` and `node livequery-smoke.cjs` from the runtime directory.
These create new synthetic test rows. The Alert event check directly writes a test
object with the local master key; it does NOT test sendAlert, audience selection,
notifications, or receipt on a phone.

## Remaining phone milestone

Both phones and this computer share Wi-Fi per Chris. Neither the APK nor local
backend is currently configured for LAN access. The existing APK still uses inert
example.invalid endpoints and was not installed this turn. Next: implement/test
missing schema and mobile cloud contracts, configure an isolated debug-only LAN
endpoint, rebuild/install, then test two real users and actual alert/response flow.
No claim of end-to-end app functionality is warranted from these server checks.
