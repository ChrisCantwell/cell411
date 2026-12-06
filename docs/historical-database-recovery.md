# September 2023 recovery: staging evidence and rollout gate

## Status (2026-12-04 America/New_York)

Non-production database recovery and migration rehearsal passed. No production writes,
notifications, outbound media fetches, application-code execution, or account activation
were performed. This document is safe aggregate evidence, not a data export.
Sensitive artifacts live outside Git in the operator's restricted recovery directory.
No production rollout is authorized by this document.

Both preserved physical archives matched SHA-256:
`dac716d81aecce0134d2d25065be85efe41d2a49553f121a9081495c85a135da`.

## Proven recovery path

1. Extract only regular files under the archive's PG14 cluster into a disposable copy;
   reject traversal and links. Preserve directory entries, including empty directories.
   Remove stale postmaster.pid only from the copy.
2. Start the copy with a fresh external configuration: Unix socket only, no inherited
   preload libraries, archive/restore commands, or application processes. Docker network
   is none, there are no published ports, and the server runs as postgres without
   capabilities. Never load historical extension libraries or invoke inherited functions.
3. Do not trust archived text indexes across libc/collation environments. A public-cell
   owner join initially produced a false orphan count through an archived index.
   Disable index, index-only and bitmap scans for historical reads; cross-check against
   freshly loaded PG16 data. Final confirmed public owner-orphan count is eight.
4. Export an explicit table allowlist as CSV through builtin types. Generate fresh DDL
   from reviewed builtin column types, without historical defaults, triggers, functions,
   extensions, roles, ACL grants, schema metadata, or executable dump contents.
5. Import into a network-disabled PG16 instance. Compare sorted COPY output using C
   collation: all 14 selected tables have identical SHA-256 before/after.
6. Build a separate, non-public candidate schema with live production column types.
   Create primary keys and a unique generated-username index. Do not attach Parse.
7. Export the reviewed staging DB with pg_dump and restore into another disposable
   database with --no-owner --no-acl --exit-on-error. This also passed.

Original physical cluster contains legacy extension/function catalogs; none were
restored into PG16. Historical roles, 23 sessions, jobs, hooks, push state and _SCHEMA
were not logically imported. Raw historical information is retained only in restricted,
offline evidence, never in an exposed backend.

## Recount and relationships

- Users: 31,363; private cells: 149,058; public cells: 2,136.
- Alert, ChatMsg and ChatRoom: empty. This archive cannot recover their history.
- Requests: 116; legacy Update rows: 10; neither is replayed as an event.
- Passwords: 25,909 bcrypt hashes, cost 10; 5,454 absent. No hash values exposed.
  Hash presence does not authorize legacy-password login.
- Historical user/private/public ACL arrays are NULL. Never interpret that as safe:
  explicitly generate new permissions before any deployment.
- All private-cell owners resolve; eight public-cell owners do not.
- Private memberships: 17,918 rows; 14,302 have both endpoints. 3,570 reference a
  missing cell and 56 a missing user (categories can overlap).
- Public memberships: 15,778 rows; 11,532 have both endpoints. 4,218 reference a
  missing cell and 34 a missing user (categories can overlap).
- Friend relationships: 15,059; 62 have at least one missing user.
- 2,622 nonempty avatar links and 2,622 thumbnail links; no media URL was fetched,
  redirected, published or presumed to refer to an existing owned file.
- Location and medical columns exist in the archive; these were excluded from the
  candidate and must not silently reappear.

## Read-only production comparison

At inspection: 69 users, 541 private cells, seven public cells, 36 alerts, 35 chat
messages, 129 sessions. These are time-bounded counts, not a frozen production snapshot.
Normalized email and username, user objectId, private-cell objectId and public-cell
objectId comparisons found zero distinct overlaps. Only salted equality digests were
compared locally; neither live PII nor historical hashes were printed.

This does not prove future conflict freedom, alternate identifiers or identity ownership.
Recompute against a transactionally consistent snapshot immediately before any merge.
Production backup/quarantine tables were not included in identity matching.

Schema differences prevent wholesale restore: current ChatRoom uses entityClass/entityId,
not historical entity; current Update has marker, while relationships use RelationshipUpdate;
thumbNailURL is historical-only. Current schema also has additional chat, media, push and
profile fields. Preserve all current classes, _SCHEMA, cloud behavior and live data.

## Tested candidate (NOT production-ready)

A separate candidate schema conforms to the current column types:
- 31,363 account placeholders with historical IDs and generated recovery usernames.
- No email, password/hash/history, authData, verification/reset tokens, phone,
  emergency contacts, health data, location, media, privileges or consent flags copied.
  Every user field outside the explicit six-column allowlist was verified NULL.
- Explicit self-only user ACLs and owner-only cell ACLs.
- 149,058 private cells and 2,128 owner-linked public cells. Public cells remain
  owner-only until a separate privacy/publication review, regardless of their old label.
- Eight public cells quarantined. No memberships/friend edges activated.
- No sessions, roles, device tokens, event queues or mail jobs.
- Candidate schema access revoked from PUBLIC.
- Separate dump/restore returned 31,363 raw users, 31,363 candidate users,
  149,058 candidate private cells and 2,128 candidate public cells.

The placeholder design is a rehearsal, NOT sufficient account lockout. Keep it outside
Parse-visible schemas until a tested claim gate prevents login/reset/signup linking,
enumeration, accidental default-group duplication and notification fan-out. That staging rehearsal alone did not exercise APIs or mobile clients. Subsequent
synthetic web/Parse integration is documented below; mobile-client recovery remains
unverified.

## Approved reclamation requirements

The user approved implementation and isolated testing, not production import or
activation. Launch is public, limited by promotion rather than an invite-only gate.
A compatible old password PLUS fresh email confirmation may reclaim a historical
identity. Old-password possession alone never permits login or historical reads.
Email-only signup creates a genuinely fresh account and must never grant historical
private access. Once that account's email is confirmed, and no unexpired password
proof is outstanding, the matching historical identity is retired: its password can
no longer restore history. An operator-only undo copy stays in the restricted vault
and is never projected to users. Ambiguous email matches stay for human review.

Use this exact duplicate-email prompt, with enumeration rate limits:
"We already have this email. If you remember your password, sign in and confirm this email to restore your account. If you don’t, create a new account with a new password and confirm this email. A new account permanently replaces the old one and does not restore its history."

Keep historical identities in a restricted vault, NOT dormant Parse-visible users.
Current accounts are authoritative; never overwrite or silently merge them. Use
explicit claim mappings and conflict review. Unclaimed identities must be invisible
in searches, lists, counts and notifications, not merely hidden behind profile ACLs.
Friendship becomes visible/active only after both endpoints reclaim and confirm.
Recover private owner groups only after the owner claims; activate memberships only
after the member reclaims and the owner confirms. Public groups remain undiscoverable
until owner claim AND an explicit current publication action. Never resurrect old
sessions, device tokens, roles, medical/location/contact information or media.

## Bounded implementation increment (2026-12-04)

Existing components were inspected before implementation: Parse's password wrapper
(bcryptjs with optional @node-rs/bcrypt), configured Parse email confirmation and
unverified-login gate, Nodemailer adapter, branded mail builders, captcha signup gate,
and resend-verification limiter. Reuse those components; do not invent a second
password hashing, SMTP or general account-authentication system.

Implemented locally:
- The existing signup collision branch uses the exact approved prompt.
- cloud/lib/historicalRecovery.cjs defines a disabled-by-default domain service,
  with injected restricted transaction store, existing-compatible password comparer,
  dummy-hash work for unknown identities, generic responses, required rate-limit
  callback, 256-bit email proof tokens (only digests in the proof ledger), 15-minute
  expiry, single consumption with sibling-token invalidation, and account freshness/
  confirmed-email checks. Transactional outbox insertion is required, not direct mail.
- A pure allowlist projection gates groups, memberships and friendship by confirmed
  mappings; public discovery is always false. No historical sensitive profile fields
  are projected. A rollback selector retains later edits/dependencies and other batches.
- Synthetic tests exercise concurrency, expiry, replay, collision/fresh-account
  separation, preclaim emptiness, endpoint gates, idempotent projection, outbox failure,
  rate-limit adapter contract, and unchanged-row rollback selection.
- Existing Parse bcrypt wrapper tested using generated synthetic cost-10 hashes with
  2a, 2b and 2y prefixes and wrong-password rejection. No historical hash was used.

The integrated synthetic lane now exercises real PostgreSQL, Parse HTTP/session and
browser form behavior (details below). Production cloud.cjs still does not install
it: no production endpoint, vault access, deployment, mail sender or importer has
been activated. Do not mistake isolated integration for protected-production proof.

### Exact remaining rollout gates

1. Review production schema, dedicated role isolation, large-vault throughput and
   abuse/timing behavior. The snapshot vault and coarse locks favor correctness,
   not production throughput. Do not use a shared Parse superuser for vault custody.
2. Bind the opt-in recovery page and CAPTCHA widget through a trusted production
   bootstrap; the standalone page is disabled without explicit configuration.
   Assign reviewed recovery support ownership for unavailable/recycled-email cases.
3. Approve and build any outbound outbox sender separately: current implementation
   is capture-only. Used proofs are erased; expired custody is pruned on transaction
   access, but unattended periodic retention/retry/dead-letter handling is not wired.
4. Review generic/string dependency types beyond pointers/ChatRoom before rollback.
   Group rollback is conservative and preserves changed/dependent rows; claims and
   friendships are intentionally retained for manual adjudication because identical
   relation rows cannot prove absence of intervening remove/re-add activity.
5. Supply an approved protected production clone/source snapshot and rehearse the
   exact batch, all live cloud hooks/chat/list/count/notification surfaces, real
   default-group conflicts, background workers and role permissions. No local
   /etc/cell411-backend/config.json exists on this execution host, and no protected
   production-clone connection/snapshot was supplied to this implementation run.
6. Verify fresh backup/restore and off-host protection, then separately approve the
   exact production batch/change window. No production writes or deployment yet.

## Rollback and stop conditions

Use a migration batch ledger containing only owned inserted IDs, mappings and before
images of explicitly approved changes. Prefer additive INSERT-only behavior; abort on
unexpected conflicts/counts, missing owner mappings, ACL failures or trigger side effects.
For a transactional batch, validate before COMMIT and ROLLBACK on failure. Re-run must
be idempotent and must never replace current rows.

After activation, stop only the recovery/claim lane if necessary. Reverse only rows still
owned and unchanged by that migration batch, with a dependency-aware transaction.
Never roll the whole live DB back over new user activity; preserve post-import changes
and resolve them manually. A full-backup restore is disaster recovery into an isolated
target, not routine merge rollback. Test this before approval.

## Human decisions still required

The ownership proof, relationship gating, public launch policy and exclusions above
are approved; do not ask the user to reapprove the superseded invite-only/fresh-only
proposal. A reviewed-recovery support owner and the exact production batch/change
window remain unapproved. Outreach/promotion itself has not been executed.

## Resume

Restricted operator evidence includes inventory.json, candidate-proof.json,
roundtrip-proof.json, reviewed-tables.sql, candidate-transform.sql, migration test scripts,
PG14 recovery logs and reviewed-stage16.dump. Both staging containers are stopped at
checkpoint. Their network settings must remain none if restarted. Revalidate production
counts/schema before further planning. The disabled integrated synthetic web/Parse lane below is implemented; protected
production-clone verification and production activation remain incomplete. Off-host disaster-recovery protection also remains unproven.

## Integrated synthetic implementation and verified limits

- recoveryPostgres.cjs persists restricted vault/proofs/claims/capture outbox under
  SQL row locks. Durable IP/email attempts are charged before proof transactions.
  Used/sibling proof custody is erased and expired custody pruned on access.
- recoveryAccounts.cjs reads actual Parse _User fields inside the same transaction,
  holding a SHARE table lock that excludes concurrent signup/verification writes.
  The integration test proves a conflicting SQL update waits/fails its lock timeout.
- recoveryEndpoints.cjs registers session-bound claim and optional explicit owner
  publication handlers only with injected enablement. Production cloud.cjs does
  not install them. Client parameters cannot select the account being claimed.
- recoveryMaterialize.cjs inserts new private groups and gated relation rows into
  actual Parse tables inside the proof transaction, with owner/member read ACLs and
  owner-only writes. It copies no profile, role, session, device, medical, contact,
  coordinate or media fields and invokes no save/notification hooks. Exact canonical typed defaults are mapped to existing current groups without
  replacing their fields or claiming ownership for rollback; other name/ID clashes
  require review rather than overwriting current groups. Relation ledger tombstones
  prevent retries resurrecting subsequently removed friendship/member edges.
- recoveryPublication.cjs keeps historical public groups only in the restricted
  vault until a claimed, email-confirmed owner explicitly supplies fresh name,
  description, category and current coordinates. Unrelated accounts cannot list or
  publish them. Published rows alone become world-readable; only claimed members
  activate. No historical coordinates/media are read for publication.
- rollbackGroups freezes reviewed Parse classes/join tables while checking current
  row equality and pointer/ChatRoom/relation dependencies. It removes unchanged,
  dependency-free batch groups and retains changed/dependent rows. Tombstones stop
  retry resurrection. It does NOT automatically reverse claims or friendships.
- web/recovery.html and recovery-journey.mjs provide opt-in request, fresh-signup and
  confirmed-login/claim forms using the existing client signup/login components.
  The page is disabled without trusted explicit configuration. An owner-publication
  UI is not wired; publication currently has authenticated backend handlers. CAPTCHA is injected
  from the existing UI; tests use a synthetic provider, not a Google network call.
  Proof/session/password values are kept in memory and cleared from forms, not URLs
  or persistent storage. Real mail is replaced by capture-only adapters.

Security regression found through real HTTP tests: captcha.strip previously emitted
an unset operation for an absent SQL captchaToken column, causing email verification
to fail. It now strips only a present token. Unit and real Parse confirmation tests
cover this. No production fix has been deployed.

Verification: focused integration/auth suites 41/41 pass. Full offline suite 80 tests:
77 pass, three unchanged sendAlert/GeoPoint baseline failures, no skips. Logs remain
in the restricted reclamation-synthetic directory. The real integration test runs
Parse 9.11.0, PostgreSQL 16 over a network-none container Unix socket, actual current
signUp cloud code, synthetic CAPTCHA/capture email adapters, and headless Chrome.
It verifies raw REST signup denial, unconfirmed login/claim denial, confirmation link,
login/session binding, replay denial, private ACL reads from owner/unrelated accounts,
both-claimed friendship/member activation, explicit public publication, subsequent
friend removal preservation, browser form journey and group rollback retaining later
edits/dependencies. Synthetic cluster_name guards refuse destructive tests on an
unmarked cluster. Test server and browser are closed and synthetic container stopped.

The tests run the production-shaped cloud entry points with the trusted
CELL411_OFFLINE_REHEARSAL=1 process rehearsal gating: image sweeper and push
background work stay off, and the friendMirror hook now requires master key
(a real lockout fix verified by regression). Protected production-clone rehearsal:
a read-only pg_dump of the live cell411_backend (69 users, 541 private cells at
capture) was restored into a disposable local PostgreSQL cluster marked
cluster_name=cell411-protected-clone and driven by
js/cell411-server/test/protectedCloneRehearsal.cjs with synthetic-only inputs. It
proved 3 materialized groups, 2 claimed synthetic accounts, rollback removing only
the subsequently untouched group while retaining an edited group and a ChatRoom-
dependent group, and byte-for-byte preservation of all 34 original public tables
(keyed whole-row digests before/after). Proof JSON (no PII, no raw identity data)
is retained as clone-rehearsal-proof.json; the restricted dump copy was deleted
after the rehearsal. Delivery and retention: recoveryOutbox.cjs executes
at-least-once lease-based claim-mail delivery through an explicit injected adapter
with capture-only custody enforcement, bounded retry/dead-letter and no retained
exception bodies; recoveryRetention.cjs prunes expired proofs, outbox messages and
attempt rows only from trusted bootstrap (opt-in sweep). Owner publication UI is
wired in web/recovery-journey.mjs with explicit load-then-publish steps; an
authenticated publication handler is exercised in tests. The live
live-alert-image-proof.cjs canary intentionally fails without ALLOW_LIVE_CANARY=1
and a live backend; it is unrelated to reclamation. Full offline suite without
env-locked runners: 82/83 pass, the single failure being that live canary.
A full production cloud.cjs boot with real mail/push delivery, true production
notification suppression at live scale, and the exact approved change window remain
the remaining production gates. No historical vault loading, production access/write,
deployment, outbound email, push/media activation or GitLab push was performed.
MCP tools remain policy-omitted.

## Relationship vault load — 2026-12-06

Reviewed historical friendships and memberships are now in the live restricted
recovery store, batch relations-20261206. This did not create live friendships,
memberships, or public cells. Before the load those live tables contained 32
friend rows, 7 public cells, and 8 public memberships; afterward the counts were
unchanged and recovery_vault.live_ledger remained empty.

The restricted backup is /root/cell411/pre-relations-20261206T000431Z. Its dump
SHA-256 begins ed34feea2deddc4b. A separate disposable PostgreSQL 16 instance,
cluster_name=cell411-recovery and no TCP listener, restored that backup and proved
the load, refusal to roll back after a later vault change, and a clean reload.
That instance and its source file were removed after the live load.

Loaded: 6,962 canonical friendships and 22,552 memberships, of which 10,053 belong
to public cells. Excluded: 5,912 duplicate reverse friend rows, 20 friendships
present in the historical spam tables, self-friend rows, rows with an endpoint
outside the 25,909 password-bearing identities, and memberships whose cell or owner
is absent. Passwordless historical accounts remain unloaded.

No relationship becomes visible merely because it is in the vault. A friendship
appears only after both accounts are reclaimed and email-confirmed. A public cell
stays hidden until its claimed owner explicitly republishes it. Current spam
decisions are checked again at activation. No historical user was emailed or
notified. The loader commit is e4a0f2f0; its two selection tests passed.

Reproduce only on a disposable PostgreSQL cluster marked
cluster_name=cell411-reclamation-synthetic, over an isolated socket:
`NODE_PATH=/home/user/.cache/cell411-recovery-backend/node_modules RECOVERY_TEST_SOCKET=<isolated socket> node --test js/cell411-server/test/recoveryParse.test.cjs js/cell411-server/test/recoveryPostgres.test.cjs js/cell411-server/test/recoveryClient.test.cjs js/cell411-server/test/historicalRecovery.test.cjs js/cell411-server/test/historicalBcrypt.test.cjs js/cell411-server/test/captcha.test.cjs js/cell411-server/test/userGate.test.cjs js/cell411-server/test/verify.test.cjs js/cell411-server/test/signUp.test.cjs js/cell411-server/test/setPassword.test.cjs`

Protected-clone rehearsal (disposable cell411-protected-clone cluster, explicit
env inputs; see the runner header for the exact ALLOW_PROTECTED_CLONE_REHEARSAL,
RECOVERY_CLONE_SOCKET and RECOVERY_CLONE_PROOF requirements):
`NODE_PATH=/home/user/.cache/cell411-recovery-backend/node_modules node js/cell411-server/test/protectedCloneRehearsal.cjs`
