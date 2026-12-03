# Friend acceptance and list refresh repair

## Root cause and server parity

Android's `DataService.RequestHandler` reported Cloud success without reconciling
its request relations or reloading the relationship graph. `RequestFragment` and
`FriendFragment` implemented observer callbacks but never registered them with
the relations they displayed. Navigating could redraw cached data, not reload the
new membership. The friend adapter also attempted profile hydration on the UI
thread through direct `_User` access, which can be denied by the server's CLPs.

The accepted friendship was not lost in persistence. Read-only inspection through
the phone's existing authenticated session verified one canonical friend, one
approved incoming request from that friend, and no remaining open incoming
request from that friend. A cold reload populated the Android cache. The web
client already reloads `functions/relations` after accepting, then reads
`_User:friends:_User:objectId:<currentUserId>`; Android's key layer correctly
normalizes the current-user suffix to `*`. No server schema/ACL change or data
repair was needed.

## Changes

- Reconcile successful request responses before delivering the completion callback:
  prune resolved request IDs from both child relations, reload the authenticated
  authoritative graph, save the cache and refresh subscriptions.
- Do not mutate lists after server rejection. Distinguish a committed write with a
  failed follow-up read from a rejected write, so the UI does not invite duplicate
  acceptance of a request that already succeeded.
- Subscribe the displayed request/friend adapters during view creation, unsubscribe
  during view destruction, and marshal adapter changes to the UI thread.
- Fetch the graph off-thread when either list opens and redraw even when only
  profile data changed. Retain the previous graph on read failure; do not turn an
  inaccessible/offline read into an empty friends list.
- Drop UI-thread direct profile queries; use profiles hydrated by the canonical
  graph. Do not loosen server ACLs or introduce privileged client credentials.
- Render the no-requests state from actual request rows, not the two section headers.
- Release request dialogs with the view and ignore stale view-generation callbacks;
  the data-layer reconciliation still completes when the original view is gone.

## Verification (2026-12-02)

APK SHA-256:
`a0194efdb24b2f98875f9b0066a56148f5f3e5b853ac1ac1470b816f76380091`.

- Debug APK and instrumentation build succeed. 102 JVM tests pass, including six
  focused completion-policy regressions. Lint has zero errors and 363 warnings;
  the existing baseline was not regenerated.
- Data-preserving `install -r` on the local Moto G Power 2025 retains its original
  installation timestamp and signed-in account. No uninstall, data clearing,
  relationship removal, second approval, or new friend request occurs.
- `FriendPersistenceProofTest` compares the intended existing account and accepted
  friend with runtime arguments. Canonical graph and Android cache both contain
  one friend; the matching received request is approved, with zero open requests.
  Direct friend `_User` querying is denied; the authorized graph works without
  weakening that policy.
- `FriendUiRefreshTest` creates only an in-memory synthetic pending row, never a
  server request. The production completion coordinator removes it while the
  same Requests view remains visible. It then creates a local empty-friends cache
  fixture and reloads the real graph; the same Friends view updates to one item.
  It checks exact observer removal on view destruction and restores/cache-saves
  only the actual graph in `finally`.
- Both focused instrumentation tests pass. Privately inspected screenshots show
  `Received (0)`, no friend requests, and the accepted test friend in the one-item
  Friends list. Account data and screenshots remain outside repository history.

## Repeatable focused verification

Build with `scripts/build-android.sh :cell411:assembleDebugAndroidTest
 testDebugUnitTest :cell411:lintDebug`, then install app/test APKs with `install -r`.
Run only against an explicitly authorized existing account:

```sh
adb -s DEVICE_SERIAL shell am instrument -w -r -e friendProof true -e expectedSelf RECIPIENT_EMAIL -e expectedFriend ACCEPTED_FRIEND_EMAIL -e class cell411.ui.friend.FriendPersistenceProofTest,cell411.ui.friend.FriendUiRefreshTest com.safearx.cell411.test/androidx.test.runner.AndroidJUnitRunner
```

Without the explicit `friendProof=true` flag these live-account tests skip.
The UI regression serializes against graph refreshes, removes its synthetic object
from the local Parse registry, and does not call any server mutation endpoint.
Screenshot capture refuses a foreground window belonging to another app.

The already-approved live request was not approved a second time just for testing.
Fresh end-to-end network acceptance and broader modernization/beta acceptance
remain separate, rather than creating unrelated relationships to reproduce them.

A separate normal-launch UI check after instrumentation also confirms
`Received (0)`, `Sent (0)`, and a one-item Friends list; the phone is left on that
Friends screen. The final cached friend IDs match the pre-repair persisted friend
IDs, and no synthetic fixture is present in the saved cache.
