# Cell411 web build guide

Taken from the Android client in `client-android`. The web client must call the same Parse classes, fields, and cloud functions. Do not add a second API.

Status is against `web/` as of 2026-12-02 (mirrors the Android work of 2026-11-30 and 2026-12-01).

## Already in the web client

- Sign up and log in (`functions/signUp`, `GET login`).
- List private cells the user owns or belongs to.
- Send an alert (`functions/sendAlert`) to selected private cells, `global`, `allCells`, or `allFriends`.
- Camera capture for alert photos, chat images, and profile photos: a getUserMedia dialog plus a `capture="environment"` device-camera shortcut, both feeding the shared crop editor and the same upload contracts. Standalone recording via MediaRecorder (video/mp4 with webm fallback). A Media screen: save-to-device (primary), opt-in default-off keeping in this browser (IndexedDB + persist + quota meter + eviction warning), and view/save/share/delete. Video streaming stays mobile-only for now; the web WHIP client is preserved for later (docs/video-streaming.md). See docs/web-media.md.
- Save `patrolMode`, `patrolRadiusKm`, and user `location`, and send a global alert to patrol users within each user's patrol radius (`sendAlert` uses `patrolRadiusKm`, falling back to 80.4672 km / 50 miles and clamping at 400 km).
- List alerts the user owns or is in the audience for, including LiveQuery updates.
- Profile fields, consent, log out, password change, and account deletion on the logged-in user. Auto location sharing (toggle + manual "Send my location now" fallback, ~60s cadence while the page is open) and the Save & Close / Cancel editor flow with the leave-without-saving prompt.
- Cell profile photos (`functions/saveCellImage`, owner-only; the circular thumb on cell rows) and cell coverage (circle radius or Nominatim jurisdiction boundary: `coverage`, `radiusMeters`, `areaName`, `bounds`).
- A street-level map (Leaflet + OSM tiles): cell coverage rings, typed alert badges with live refresh, my-location dot, patrol toggle with radius ring, radius-mode cycle (all cells / selected cell), and per-cell bubbles with Join and View-profile actions.

## 1. Account

Android: `LoginActivity`, `LoginFragment`, `RegisterFragment`, `UserConsentFragment`, `PermissionFragment`, `ServerSettingsActivity`.

- Consent, profile, log out, password, and delete account are on the web page. Password is a direct user update; `functions/setPassword` requires the master key and is not used.
- Server address. Android can point at another HTTPS Parse URL. The web page is fixed to this server while served locally.
- Spammed users and download my data are still Android-only.
- Known gap: `web/cell411-client.mjs` still hard-codes `mail.getcell411.com` while Android defaults to `app.cell411.org` (same backend today), and bare-username login still auto-appends `@copblock.app`.

## 2. Map

Android: `MapBrowseFragment` (osmdroid). Web: `web/map-view.mjs` + `web/coverage.mjs` (Leaflet + OSM raster tiles, same "© OpenStreetMap contributors" attribution).

- Show the user's location (browser geolocation dot + accuracy halo).
- Patrol-mode toggle with the green radius ring around the current fix; radius comes from `patrolRadiusKm` (fallback 80.4672 km).
- Cell coverage rings: `bounds` polygons for area cells, `radiusMeters` circles, faint gray 50-mile disks for legacy cells. Blue stroke/fill matches Android.
- Alert markers with typed colored badges, refreshed live and on every return to the map.
- Radius-mode cycle button (green = all cells' rings, grey = the selected cell's ring only), persisted per browser.
- Cell bubbles: name + coverage label with "+" (join request; hidden for members/owner) and "👁" (cell profile dialog with members and join/leave). Stacked pins fan out like Android's golden-angle spiral.
- Patrol radius control is under Settings; miles/kilometers labels follow the Settings unit.

## 3. Alerts

Android: `TabAlertFragment`, `AlertCreateFragment`, `AlertIssuingFragment`, `AlertDetailFragment`.

- Issue an alert. The alert-type chooser lives behind the **Create alert** button on the Alerts page (Android moved the wheel there on 2026-11-30). Problem types already accepted by the server: BrokenCar, Bullied, Crime, General, PulledOver, Danger, Fire, Medical, CopBlocking, Arrested, Hijack, Panic, Trapped, CarAccident, NaturalDisaster, PhysicalAbuse. Photo and Video are rejected by the current server.
- Audience, matching Android: Global, All cells, All friends, plus each private cell. Public cells are included by the server for `allCells` and for an explicit public-cell id.
- Alert carries a GeoPoint, optional note, status `ACTIVE`, and a UUID `alertId` used as the object id.
- Received and sent alerts. Android queries alerts whose `audience` contains the user, and alerts the user owns.
- Alert detail on the web page matches the working Android screen: sender, type and color, status, note, time, and location. Spam writes the signed-in user's `spamUsers` relation, the same relation Android uses. Directions opens those coordinates in a map. Photo, video, save, and delete are not offered. Chat is offered from the chat list. `reverseGeocode` is not loaded, so the page shows coordinates instead of a city name.
- Respond / chat on an alert. `sendAlert` creates the alert's `chatRoom`. The web chat list opens it with `ensureChatRoom`.

## 4. Cells

Android bottom tab: `TabCellFragment`, `PrivateCellFragment`, `PublicCellFragment`.

- Private cells. Signup already creates Family, Coworkers, School Friends, Neighborhood Watch, and Friends (types 1–5).
- Open a private cell and list `members`. On the web page.
- Add and remove members from the owner's friends list. On the web page. Adding does not ask again and does not add the owner to the other person's cell.
- Create and delete a private cell. On the web page. Create saves `owner` and `name`, the same fields Android writes. Family, Coworkers, School Friends, and Neighborhood Watch (types 1–4) cannot be deleted. Android also allows deleting the Friends cell and any custom cell, because both are type 5. There is no private-cell rename in the Android UI.
- Public cells: create and edit (`PublicCellCreateOrEditFragment`), search (`PublicCellSearchFragment`), join, leave, and list members. On the web page. Create saves `owner`, `name`, `description`, `category`, `location`, and coverage fields, with `verificationStatus` 0. The owner's photo uploads through `functions/saveCellImage` (circular crop; replacing deletes the old file). Coverage mirrors Android: legacy (no fields, historical 50-mile disk), `circle` (`radiusMeters`), or `area` (Nominatim lookup via `web/area-geocoder.mjs`, `areaName` + `bounds` ring, `radiusMeters` fallback when no boundary). Join calls `sendRequest` type `CellJoinRequest`. The owner approves or rejects with `sendRequestResponse`. Leave calls `sendRequest` type `CellLeave`, which removes the caller from `members`. The owner can also remove a member directly. Search can be a name, nearby cells, or both. Nearby does not require a name. It hides cells the caller owns, keeps matches within the chosen miles, and includes cells with no location. The live server rejects geo queries, so distance is checked on the returned cells rather than by the database. A nameless nearby search looks at the first 50 cells.
- Friend requests that are tied to cell membership (`Request` objects, `functions/relations`).

## 5. Friends

Android bottom tab: `TabFriendFragment`, `FriendSearchFragment`, `SelectFriendsFragment`.

- Friends relation on `_User`. On the web page, through `functions/sendRequest`, `functions/sendRequestResponse`, and `functions/relations`.
- Search for a user by first or last name and send a friend request. A saved name is required. Email and medical fields stay hidden from non-friends.
- Incoming and outgoing requests (`Request`, status `PENDING`).
- Accept, reject, and cancel.
- Remove Friend still uses Android's `friends` relation write. The server mirrors that removal onto the other user, so either client ends the friendship both ways. Android drops that person from the local friends list only after its own save succeeds. The other phone drops the friend when its live friends query reports that they left; otherwise the next relations reload does. A private-cell add is rejected unless both users currently list each other as friends. Android shows that refusal instead of applying the add, and a removal in the same save is kept. Search shows Add Friend for someone who is not on your list, and Remove Friend when they are.
- `allFriends` audience already exists on send.

## 6. Chat

Android bottom tab: `TabChatFragment`, `ChatFragment`, `NewChatFragment`.

- Chat rooms belong to an alert, a private cell, or a public cell. `ensureChatRoom` creates the room once. `sendAlert` creates the alert room. There is no separate conversation with selected friends; the phone's new-chat screen lists those same cells and alerts.
- Text messages are stored `ChatMsg` rows. A photo is resized and kept for seven days, then the message says "Image expired" and the file is deleted. Profile photos do not expire; replacing one deletes the previous file. Locations, edits, and deletes are refused. An alert stops taking new messages after three days; the stored messages stay.
- Membership is the alert audience, the private-cell owner plus current mutual friends, or the public-cell owner plus members. Someone who leaves loses access, including to messages already stored.
- On the web page: the chat list includes private cells the user owns and private cells they were added to. Someone else's cell is labeled with that person's name. It is not the viewer's own Friends cell, and a message is not copied there. The latest line shows without opening the room. LiveQuery and a 15-second refresh update an open room.

## 7. Profile, safety, and extras

Android drawer and settings.

- Generate a QR code for this user (`nav_generate_qr`).
- Know your rights (`nav_know_your_rights`).
- Share this app, FAQ and tutorials, About. These leave the app.
- Notifications inbox.
- Settings that are real user fields: new-public-cell alerts, patrol mode.
- Settings that are device-only and should not become server features: ringtone, dark mode, video streaming, delete-local-video, GPS accuracy, location-update interval. Auto location sharing and distance units are browser-local toggles here too.
- Reload cache. Android-only local store. The web client can just refetch.

## Suggested build order

1. Log out, consent, and profile read.
2. Private-cell members: list, add, remove. Done for cells the signed-in user owns.
3. Friend search and requests. Done.
4. Alert detail, without a map: show the coordinates and distance.
5. Public cells.
6. Chat. Text rooms for alerts, private cells, and public cells are on the web page and use the same `ensureChatRoom` function as Android.
7. Map display last. It is a view of locations the API already stores.

## Out of scope until the server grows

- Photo and video as alert types. A photo inside an alert's chat is a chat photo, not a photo alert.
- Push notifications.
- Live video streaming (web go-live deferred 2026-11-28; WHIP client preserved for later). Streaming stays on the mobile apps; Cell411 runs no relay.
- Anything that needs a master key or a new cloud function when an existing class, field, or function already does the job.

## 8. Ride hailing

Android: `cell411/ui/ride/RideRequestFragment`, `RideOffersFragment`, `RideStatusFragment`, `RideDetailFragment`, `RideRequestsFragment`, `RideRequestDetailFragment`, `RideSettingsFragment`, `RideReviewsFragment`, `RideCloud`, `RideUiFormat`, `RideMapHelper`. iOS: `C411RequestRideVC`, `C411ReceivedRideResponsesVC`, `C411RideStatusOverlay`, `C411RideDetailVC`, `C411RideRequestsVC`, `C411RideSettingsVC`, `C411RideReviewsVC`. Web: `web/ride-ui.mjs` (screens) + `web/ride.mjs` (pure math/format) + the ride wrappers in `web/cell411-client.mjs`. The whole feature sits behind `RIDE_HAILING_ENABLED` in `web/ride-ui.mjs` (Android `ConfigDepot` parity).

Screens and their mobile counterparts:

- **Request a ride** (Map button → `panel-ride-request`): Leaflet map with movable Pickup/Drop pins, Nominatim address search with a Pickup/Drop target radio (`web/area-geocoder.mjs`), radius slider 1–100 mi (live "Driver search radius: N mi" label), additional note, `functions/sendRideRequest` with a `crypto.randomUUID()` request id. Android `RideRequestFragment` / iOS `C411RequestRideVC`.
- **My Rides** (`panel-my-rides`): one status card per own request with `requestStatusText`, offers count and per-state actions — View offers / View trip / Submit review / Cancel Request / Dismiss — plus the post-completion prompt "How was your ride with X?". Android `RideStatusFragment` / iOS `C411RideStatusOverlay`.
- **Ride Offers** (`panel-ride-offers`): per-offer driver name with review summary (stars + count), cost via `formatCost` with the driver's `DriverProfile.currency`, note, `responseStatusText`, Accept / Reject (`functions/resolveRideResponse`), Cancel Request. Each offer marks `functions/markRideResponseSeen` by `'rider'` exactly once. Android `RideOffersFragment` / iOS `C411ReceivedRideResponsesVC`.
- **Trip** (`panel-ride-detail`, rider and driver modes): counterparty + review summary, Call (`tel:`), Navigate to pickup/drop (Google Maps links with the stored points), the `AdditionalNote4Ride` thread with `functions/addRideNote`, and driver-only "I've arrived" (`pickupReached`) / "Ride completed" (`rideCompleted`) which reveals the review form ("How was your ride with X?" → `functions/submitReview`). The driver marks the rider's decision seen with `markRideResponseSeen` by `'driver'`. Android `RideDetailFragment` / iOS `C411RideDetailVC`.
- **Ride Requests** (`panel-ride-requests`, driver side): targeted open requests with requester name, note and "Expires in N min" / "Expired" (30-min TTL, `TTL_MS`), a "My active trip" shortcut while one of my offers is CONFIRMED and the ride is unfinished, and per-request detail (`panel-ride-request-detail`) with route preview, Offer ride (cost dialog prefilled from my `DriverProfile` via `estimateOffer`, iOS 2.0/0.2/2.0 defaults without one, always editable) and Not interested (`functions/declineRideRequest`). Android `RideRequestsFragment` + `RideRequestDetailFragment` / iOS `C411RideRequestsVC` + `C411RequestRidePopup`.
- **Ride Settings** (`panel-ride-settings`): "Receive ride requests (drive mode)" (`_User.rideRequestAlert` via `saveUser`), pickup cost / cost per minute / cost per distance (shown per-km through `perMileToPerKm` when the Settings unit is kilometers, converted back at save), currency symbol, and the five payment toggles; Save calls `functions/saveDriverProfile` with every field. Android `RideSettingsFragment` / iOS `C411RideSettingsVC`.
- **Reviews** (`panel-ride-reviews`): per-user review list with average, and the rate form (1–5 stars, title 1–120, comment ≤ 2000) against the newest completed shared ride the caller has not reviewed yet (`functions/submitReview` with `rideRequestId`; the server upserts one review per reviewer→target pair, so a resubmission updates it and both sides of a ride review each other). Android `RideReviewsFragment` / iOS `C411RideReviewsVC`.

Wire notes (locked, iOS-compatible): `RideRequest.status` "Pending"|"Selected"|"Cancelled", `RideResponse.status` "WAITING"|"CONFIRMED"|"REJECTED"; `pickupLocation` is a GeoPoint, `dropLocation` is the historical "lat,lng" string (`formatLatLon`/`parseDropLatLon`); `updateRideStatus` flags are `pickupReached`, `rideCompleted` (driver-only — the server throws on violation and the UI surfaces the message as status text) and `overlayDismissed` (rider dismissing the status card); soft-fails `{success:false,message}` surface as text and never drop form input; offer ids and request ids are `crypto.randomUUID()` and are reused across retries of one action, matching the server's deterministic-id retry contract. Display names fall back to username/email — "null null" is never rendered.

List visibility: the driver request list keeps open, unexpired rows only (`requestOpen` + `requestExpired`), and My Rides hides expired pending rows and dismissed (`overlayDismissed`) cards. Declined requests stay in the driver list — that is iOS parity (iOS never filters `rejectedBy`), kept deliberately.

Live refresh choice: every ride screen refetches on panel entry plus a lightweight 15-second poll while a ride panel is visible (skipped while the offer dialog is open). The alternative was a LiveQuery subscription modelled on `subscribeAlerts` (classes `RideRequest`, `RideResponse`, `AdditionalNote4Ride` are LiveQuery-registered server-side); the poll was chosen because a single timer cannot silently miss events across socket flaps, it mirrors Android's refetch-on-observer cadence, and it degrades to ordinary freshness when WebSockets are blocked.

Tests: `web/test-ride-ui.mjs` (Playwright, route-mocked Parse fixtures only — never a live account) covers the request wire params, offers rendering with rider mark-seen, accept/reject, the driver list and both offer-dialog prefills, `sendRideResponse`/`declineRideRequest`, the trip notes thread, `updateRideStatus` flags with soft-fail and thrown-guard surfacing, the review prompt and `submitReview`, settings (`rideRequestAlert` + full `saveDriverProfile`), TTL labels, and name fallback. `node --test web/test-ride-math.mjs` keeps the wire math pinned (9 tests).
