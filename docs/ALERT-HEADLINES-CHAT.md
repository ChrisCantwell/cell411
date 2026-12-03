# Alert headlines and direct chat access

Alerts now have four separate fields: Category, Headline, Note, and optional Photo.
New web and Android creation forms require a one-line headline of 1–80 UTF-16
code units after trimming. Notes retain their existing longer limit and photos
retain existing recipient-only access and seven-day expiry.

The backend accepts missing headlines from older clients and preserves older
alerts. Supplied malformed, blank, multiline, control-character, and overlong
headlines are rejected before persistence. The additive Alert.headline String
schema update preserves existing class permissions and relationships. Existing
alerts are not bulk rewritten.

## Discoverability and labels

On web, selecting an alert (from its list or map) opens details with a visible
Open alert chat button. Android alert details expose a labelled Chat button.
Both route through the existing Alert → ensureChatRoom → ChatRoom/ChatMsg path,
without requiring the user to find the alert again in the Chat tab. Server
membership checks remain authoritative; unauthorized opens are rejected.
Existing chat-message expiration protections remain unchanged.

Alert lists and map tooltips prefer headlines while retaining category, issuer,
and date where available. Alert-chat names also prefer headlines; existing room
names are refreshed through the existing room-open flow. Older alerts fall back
to category and issuer/time, never a possibly long note. Web headline rendering
uses text nodes, including map tooltips, not raw HTML.

Android saves headline along with account-specific private alert drafts and
instance restoration. Successful sends reset it along with the prior form state.
Optional headline reads safely handle legacy/partial Parse objects.

## Verification

- 87 combined server/policy tests passed, including headline persistence and
  validation, legacy clients, direct alert chat membership, and schema/image
  behavior. The older GeoPoint test double was updated to implement the same
  kilometersTo API now used by production; no radius behavior was changed.
- 110 Android JVM tests passed.
- Moto instrumentation: two model/layout tests plus an existing-account alert
  detail → its authorized chat composer test passed (three total).
- Android build/lint succeeded: zero lint errors, 366 warnings.
- Rendered web desktop/mobile proof passed for headline/category/note separation,
  legacy alerts, direct alert chat routing, and denied access. Existing navigation,
  unread badges, friend profiles, and browser-notification regressions passed.
- Web test APIs and alert data were synthetic/intercepted; the phone navigation
  proof used an existing authorized alert. No real alert or chat message was sent.

## Activation

Backend files: cloud/sendAlert.cjs and cloud/lib/{alert-headline,chat,images}.cjs.
Web assets: index.html, cell411-client.mjs, map-view.mjs.
Live cloud.cjs drift was preserved. Source/static rollback backups are under
/var/backups/cell411-headline-20261203. The existing backend service was restarted,
health verified, and the live headline schema confirmed String.

The debug Android APK was installed with adb install -r on the local Moto,
preserving its login/data and Firebase configuration. No publication is implied.
