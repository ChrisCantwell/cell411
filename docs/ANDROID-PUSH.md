# Android Background Push (Firebase Cloud Messaging)

Status: background incoming-chat notification delivery verified on the local Moto
G Power 2025. Firebase configuration is local and ignored; backend ChatMsg
afterSave hooks enqueue recipient notifications using the existing FCM transport.

## Scope and ownership

- Android-only in this change set: no backend, browser, or web changes.
- The device used for proving delivery is a Moto running Android; the user
  authorized background push on that device.

## Firebase configuration (no google-services plugin)

The `com.google.gms.google-services` Gradle plugin is deliberately **not**
applied. `PushManager` instead builds `FirebaseOptions` at runtime from
manual Android string resources using the same names the plugin generates:

- `client-android/cell411/src/main/res/values/firebase.xml` (UNTRACKED;
  ignored at the top-level `.gitignore`) — generated from the Firebase
  console download `google-services.json` for project `cell411-5fa0a`
  (Analytics not enabled):
  - `google_app_id` (mobilesdk app id)
  - `google_api_key` (current key of the android client)
  - `project_id` (exact name required: Firebase's built-in
    `FirebaseInitProvider` auto-initializes `FirebaseApp` before
    `Application.onCreate` and only recognizes `project_id`. A different name
    (e.g. `google_project_id`) leaves the default app without a project ID
    and `FirebaseMessaging.getToken()` fails with `IllegalArgumentException`.)
  - `gcm_defaultSenderId` (project number)
  - `google_storage_bucket` (optional, informational)

If any required value is missing, `PushManager.initFirebase()` logs once and
push stays disabled until the resource file is supplied; the rest of the app
is unaffected. Alternative supported path: drop a `cell411/google-services.json`
and re-enable the plugin — not used here.

## Wire contract

FCM **data-only** messages (no `notification` block), high priority:

```
className : Parse class           (required) e.g. Alert, Request, ChatMsg, Response, PublicCell
objectId  : Parse object id       (required)
userId    : destination _User id  (required)
serverUrl : Parse server URL used by the sender (required)
eventId   : advisory event id     (optional; logged only, never shown)
```

FCM never carries private payload (names, messages, locations). The visible
notification is generic ("Emergency alert", "New request", ...) and human
readable content remains inside the app, which fetches the fresh object.

Cloud functions on the contract server (authenticated session only; the Parse
fork attaches the session token to every REST call):

- `registerPushDevice({token, deviceId})`
- `unregisterPushDevice({deviceId})`

## `deviceId`

Random UUID persisted in app-private shared prefs (`push-state`, key
`deviceId`) at first use, per install. It is never logged. It is reused
across users/servers only as that same install identity; the server contract
is responsible for rejecting cross-user/device misuse. Limitation noted
below on server switching.

## Delivery pipeline (`cell411.push`)

1. `Cell411.onCreate` calls `PushManager.init()` — non-blocking; Firebase app
   init, persistent `deviceId`, token fetch, and login-state observer all run
   on the exec pool. Supports cold starts.
2. `.PushService` (manifest, `com.google.firebase.MESSAGING_EVENT`,
   exported=false) receives messages / new tokens. FCM runs this callback
   on a background thread and holds the service wakelock only while the
   callback runs, so processing is **synchronous inside the callback**
   (bounded network work, no detached executor) — a detached thread could
   be killed mid-fetch when the wakelock drops.
3. `PushProcessor.process()` (already on the FCM background thread):
   - structural validation (`PushPayload.from`), drop on anything unexpected;
   - **cold-start readiness**: if Parse is uninitialized (background start),
     `BaseApp.initParse()` runs right here on the worker thread — not the
     main thread — with a 20 s bounded retry;
   - reject when no user is logged in, when `userId` does not match the
     current user, or when `serverUrl` does not match `Parse.getServer()`
     (case/trailing-slash tolerant compare);
   - authenticated `ParseObject.fetch()` (ACL enforced server-side) through
     the Parse fork's subclass registry; ACL denial/network failure means no
     notification and no dedup consumption;
   - **post-fetch recheck**: user id and server URL are re-verified right
     before announcing, because the network wait can outlive a concurrent
     logout or server switch;
   - only after the fetch and recheck succeed is the `PushDedup` claim
     taken (see below), then `PushNotifier` posts via a per-class channel.

Registration lifecycle:
- token rotation (`onNewToken`) → register;
- login (LoginState observer) → register;
- activity resume (`LifeCycleIH` → `PushManager.onResume()`) → repair/reattempt
  **and re-request the token from Firebase** (throttled to one attempt per
  60 s) so a failed or missing initial `getToken` is retried instead of
  waiting forever on a null cached token;
- logout: the `NavListener` logout action stops LiveQuery on the current
  thread, then runs push deregistration and `ParseUser.logOut()` **in order
  in the background** (no main-thread network waits); the session-expiry path
  in `BaseApp.showSessionExpiredDialog` fires deregistration best-effort on
  the exec pool. Failures never block logout.

## Cross-handler dedup

`cell411.utils.push.PushDedup` is a small TTL (5 min) claim registry shared
by both notification producers:

- push path fetches first (authenticated, ACL-checked) and claims
  `obj:<className>:<objectId>` only after the fetch and post-fetch session
  recheck succeed — a failed or dropped fetch never consumes the claim;
- `NotificationAgent` (LiveQuery path in `liblogic`) claims the same key
  before showing. First one wins; the other stays silent. Object identity,
  not `eventId`, is the key — one server event per object.
- Note the asymmetry (push claims post-fetch, LiveQuery claims pre-show) is
  intentional: the LiveQuery path has no fragile network phase to survive.

Notification ids are `dedupKey.hashCode()`, so an object replaces its own
earlier notification.

## Small icon and tap destination

`Cell411.getSmallIcon()` no longer returns null: it returns
`IconCompat` for the new vector drawable `res/drawable/ic_push_stat.xml`
(monochrome ring + dot). The NotificationCompat builder always receives a
valid small icon; `PendingIntent`s are immutable. Tapping opens
`Cell411Activity` (the main activity) with extras `className`, `objectId`,
`eventId` and routes through normal startup, so a cold start from a
notification cannot crash. `Cell411.getActivityClass()` now returns the main
activity class, which also fixes the pre-existing null class handed to the
LiveQuery notification intents.

## Manifest / build changes

- `firebase-messaging:23.3.1` retained during the API-37 uplift; no Analytics
  dependencies added. Firebase provider migration remains a separate task.
- `<service android:name="cell411.push.PushService" android:exported="false">`
  with the `MESSAGING_EVENT` intent filter.
- POST_NOTIFICATIONS permission already declared; runtime gating happens in
  `PushNotifier` (silently skips when not granted — cannot prompt from the
  background).

## Tests

- `cell411/src/test/.../PushPayloadTest` — payload validation, user/server
  match normalization, register/unregister params, generic notification text
  never contains payload data.
- `utils/src/test/.../PushDedupTest` — claim-once semantics, TTL expiry,
  eviction, cross-handler suppression.
- Full build: `make assembleDebug` (JDK 17; this host needs
  `ANDROID_HOME=/home/user/Android/Sdk` because the tracked
  `client-android/local.properties` points at a stale path).

Run scoped tests with:

```
./gradlew :cell411:testDebugUnitTest :utils:testDebugUnitTest
```

## Known limitations

1. **Build configuration matters.** Sanitized checkouts omit ignored firebase.xml.
   Restore the existing local resource file before building a push-enabled APK;
   use `REQUIRE_FIREBASE=1 ANDROID_HOME="$HOME/Android/Sdk" ./scripts/build-android.sh`.
   The build warns when absent and fails in required mode. Do not commit the file.
   Recovery verified actual background FCM receipt and a posted generic Chat
   notification for an existing authorized incoming message, without creating or
   sending a chat message. Other handsets must install a Firebase-enabled APK.
2. **Server switch**: the client registers against whatever server Parse is
   configured for at the time; when the user switches servers the process is
   restarted and a fresh registration happens against the new server, but the
   old server's device row survives until its cloud function is notified
   (client cannot reach it). The server contract must treat deviceId reuse
   across servers as expected.
3. `eventId` is advisory only; dedup uses object identity, so a re-sent event
   for the same object within 5 minutes is suppressed by design.
4. Token values are never logged anywhere; failure logs are generic.
5. `firebase.xml` must stay ignored (contains the Firebase API key); parent
   owns `.gitignore`.

## Production endpoint identity

The exact HTTPS `/parse` endpoints on app.cell411.org and mail.getcell411.com
serve the same production backend. PushContract normalizes these two aliases
only. HTTP, other ports, other paths, and lookalike hosts remain rejected;
regression tests cover these negative cases. User matching and authenticated
object fetching remain mandatory. A push carries no message body or sender name.

Chat notification taps fetch the message and its room under the current session
and open ChatFragment directly, rather than the map. Cold launch and warm
onNewIntent delivery are handled, with notification extras preserved through
startup/login handoff. User/server changes and failed authorization prevent
navigation; paused/stale callbacks cannot open a conversation. PendingIntents
update their bound account/server extras when reposted. Existing older tray
notifications without account/server extras still require authenticated fetches.

The opt-in ChatNotificationNavigationTest verifies room identity for fresh
Activity launch, warm intent delivery, and Activity recreation using an existing
incoming message without sending or changing any message. A real tray tap on
the local Moto also rendered the conversation composer after FCM delivery.
