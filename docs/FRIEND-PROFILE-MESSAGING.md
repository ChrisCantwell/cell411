# Friend profiles and private conversations

Friends can open a safe profile from the web friend list and select Message.
Android friend profiles expose Message only for a current, unblocked friend.
Both clients reuse ensureChatRoom, ChatRoom, and ChatMsg, not a separate API.

The server requires mutual friendship and no block in either direction.
Direct rooms use sorted participant IDs, participant-only read ACLs, and
server-controlled writes. Relationship changes refresh room/history ACLs.
Concurrent opens coalesce within one server process; this is not a
cross-process uniqueness guarantee.

Web profile projections omit private contact, medical, and location data.
Client navigation generations prevent delayed callbacks from opening stale
composers; Android sends capture their destination. Backend checks remain
authoritative.

## Verification (2026-12-03 recovery)

- Eleven focused backend/relation/web-policy tests passed.
- Deployed web desktop/mobile profile/composer proof passed with intercepted
  synthetic APIs, blocked/revoked cases, and zero message/data writes.
- Android build and JVM tests succeeded; app/test APKs installed using adb
  install -r, preserving account data.
- Explicit existing-account Moto G Power 2025 instrumentation passed:
  friend row -> profile -> authorized composer, unchanged message count,
  private participant identity, and discovery through the existing chat list.
  Opening a composer can create an empty private room; no ChatMsg was sent.
- LocationFixDeduplicationTest passed. A reboot exposed recursive publication
  of an identical last-known location during map initialization. Only newer
  monotonic fix timestamps now notify observers; duplicate/older fixes do not.
- PostgreSQL rejected scalar equality against the participantIds JSON array.
  Direct-room membership now uses containsAll with an array operand, covered
  by the query-double regression and the real device graph/composer proof.
- Backend and web changes are deployed through the existing SSH route.
  Live cloud.cjs signup drift was preserved. Backend health returned status ok.
  Recovery changed only cloud/lib/chat.cjs on the server after saving its
  preceding source as chat.cjs.recovery-backup.

Private screenshots and logs are temporary, outside this repository.
Prior full-server testing identified three unchanged-baseline sendAlert
location.kilometersTo failures; these are not claimed fixed.
This does not clear broader Android modernization/beta acceptance, release
signing, alert delivery, background location, or real streaming acceptance.
