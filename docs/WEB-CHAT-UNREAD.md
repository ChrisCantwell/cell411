# Web Chat unread badge

The web Chat tab and sidebar show a red badge with the exact incoming unread
message count. Zero hides the badge. Screen readers receive the count through
the Chat label and a polite live region. It does not depend on Notification
permission, PushManager, service workers, or browser push registration.

A session-authenticated app-wide ChatMsg LiveQuery requests fresh counts when
messages arrive; the existing 15-second refresh also polls counts if LiveQuery
is unavailable. Returning focus or visibility refreshes the count. Outgoing
messages are excluded, and authenticated server count queries are not limited
to the 100 messages used for previews/composer rendering.

## Read semantics and authorization

ChatReadState records are per account and room, with master-only class permissions
and empty ACLs. chatUnreadState lists ChatRoom and counts ChatMsg using the
caller's session (current ACL enforcement), never master authority for messages.
The count includes accessible incoming history until that conversation is opened.
Message/room reads use scoped loopback REST requests carrying the configured
application/client key and caller session. The Cloud SDK initializes its JavaScript
key to "unused" when this deployment has no JavaScript key, so non-master SDK
queries fail authentication. Do not use master authority for message reads or
change global SDK credentials to work around this.

A displayed conversation is acknowledged only when the app, Chat panel, and
composer are visible and the browser document has focus. Background previews,
hidden conversations, other app tabs, and unfocused browser tabs do not mark
arrivals read. Loading the latest 100 messages preserves chronological rendering;
older messages through the newest displayed cursor are treated as read when
the conversation is viewed.

markChatRead accepts up to 100 displayed message IDs, fetches them and their room
under the caller's session, and derives the timestamp from server message data.
The client cannot submit a trusted timestamp or choose another account's state.
Monotonic per-room writes ignore delayed older views. IDs at the cursor timestamp
are tracked separately, so simultaneous unseen messages remain unread. Messages
arriving after the displayed snapshot are not cleared by that acknowledgement.

Read positions persist on the server across reloads and browsers. Construct the
Node SDK room pointer with `new Parse.Object("ChatRoom")` and assign its `id`.
The base Node `Parse.Object.createWithoutData` accepts only one object-ID argument;
it is not the Java two-argument class-name/ID API. Verify actual SDK pointer
serialization as well as mocked tests when changing this path.

A read-acknowledgement failure is nonfatal to loaded messages and successful
sends. Show it separately as a read-status warning, retain the unread count, and
retry without implying that the user should resend a persisted message. No ChatMsg,
friendship, or request is modified by the badge; only the account's read metadata.
Initial historical messages cannot be retrospectively classified as previously
read because older clients did not keep read positions.

## Verification and deployment

- Five backend regressions cover required auth, scoped REST credentials, session-ACL message queries,
  exact counts above 100, cursor ties/monotonicity, forged timestamp/user fields,
  and rejected unauthorized room access.
- Rendered desktop/mobile test verifies 3 → 1 → 2 unread transitions, disabled
  browser notifications, hidden-conversation arrivals, reload persistence, and
  hiding at zero. Deployed assets are tested with isolated synthetic message
  APIs, with no real message sent.
- The combined relevant backend/worker/policy suite passes 33 tests; existing
  web profile, browser notification, and navigation regressions pass.
- Backend source: cloud/lib/chat-unread.cjs, installed by chat.cjs.
- Deploy the two backend files, restart the existing backend service, then
  deploy web/index.html and web/cell411-client.mjs. Preserve live cloud.cjs drift.
- Source/static backups are under /var/backups/cell411-unread-20261203.
- Test screenshots stay outside Git under /tmp/cell411-unread-proof.

Unread-count failures display a warning and an initial ! badge instead of silently
appearing as zero. A successful refresh restores the numeric badge. Browser tests
cover failed authenticated requests and recovery. Live client requests changed
from HTTP 400 to HTTP 200 after the credential repair; production unread data was
inspected read-only.

Brave's “Registration failed - push service error” does not disable this badge.
Check Brave Settings for “Use Google services for push messaging” if OS push
is desired; a site notification permission alone does not configure its provider.
