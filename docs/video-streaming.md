# Video streaming (BYO-RTMP) — design decisions

Decided with Chris, 2026-11-28. Contract: `cell411-video-streaming-20261128`.

## Scope decisions (owner directives)

- **Zero video on Cell411 infrastructure.** No ingest, relay, recording, or
  hosting on any host we operate — including test infrastructure. The PoC's
  custom-RTMP receiver runs on the dev machine behind `adb reverse`, never on
  the VM. "Cell411 never touches your video" must stay literally true.
- **Bring your own provider and credentials.** The user picks a streaming
  provider preset or enters a custom RTMP/RTMPS URL with a stream key and
  optional username/password (self-hosted servers often need both).
- **No gating and no paywall.** There is nothing on our side to gate: keys
  never reach our servers. If the platform is ever monetized and Ian wants a
  hosted streaming service, that is a separate future lane (parked).
- **No delete-video feature.** The original app's disclosed front-camera
  anti-delete snapshot existed to protect Cell411-hosted video evidence. We do
  not host video, so there is nothing of ours to protect. Retention disputes
  belong to the provider the user chose (YouTube, Twitch, self-hosted, ...).
- **The "Cell 411 TV" platform channel is dropped** (it was the only piece that
  ever needed a gate; a shared channel key is chaos).

## Architecture

- Android app: camera + mic -> H.264/AAC -> RTMP/RTMPS push to the
  user-chosen provider. Transport work is
  [RootEncoder](https://github.com/pedroSG94/RootEncoder) — coordinates
  verified against the upstream README 2026-11-28:
  `com.github.pedroSG94.RootEncoder:library:<version>` (JitPack). **Pinned at
  2.7.2**, the newest release with no compileSdk floor (AAR metadata measured:
  2.7.3+ require compileSdk 36, 2.8.x require 35-37) while the project stays on
  compileSdk/targetSdk 33. RTMPS is native and MP4 record-while-streaming is
  built in (the save-to-local setting). Its camera1/camera2 sources cover the
  test device; required permissions: INTERNET, CAMERA, RECORD_AUDIO.
- **No server path at all.** The optional watch link rides the existing alert
  fields; the web client opens the provider's player page. Browsers cannot
  RTMP-push; the phone streams, everyone watches through the provider.
- Save-to-local-storage while streaming (the original app's setting) is kept:
  local recording on the device, user-managed.

## Web go-live decision (2026-11-28): WHIP-only when it ships — deferred for now

**Update, later on 2026-11-28 (Chris): web streaming is deferred — go-live
stays mobile-only for now.** The WHIP client (`web/whip.mjs`), the Go-live
panel, and its Odysee preset are preserved on the branch with their proof
green; the Go live entry is hidden in the web UI (the `hidden` attribute on
its sidebar button in `web/index.html` — remove it to restore). The rest of
this section is the contract for when web streaming returns.

The original scoping decision the same day, with Chris: browsers cannot speak RTMP/RTMPS (no raw sockets);
web-native ingest is **WHIP** (WebRTC-HTTP, RFC 9725) only. Odysee exposes a
WHIP endpoint, but an RTMP-only custom provider would need a relay — which the
zero-Cell411-video-infrastructure rule forbids. The web client therefore ships
**WHIP-only go-live**:

- Browser -> provider, direct. Same "Cell411 never touches your video" claim,
  now literally true on the web path too: no Cell411 host sees media bytes.
- The provider dial on web is WHIP endpoints only: an Odysee preset (starting
  point `https://whip.odysee.live/live` — confirm the exact path in the Odysee
  live dashboard) and a Custom WHIP endpoint form (URL + stream key). The UI
  says plainly that RTMP/RTMPS providers need the Android app, because browsers
  cannot push RTMP and Cell411 runs no relay by design.
- **Key custody, web posture:** the key travels only in the `Authorization:
  Bearer` header of requests to the user's own WHIP endpoint — never in any
  Cell411 request and never logged (the test suite asserts the negative).
  Remembering endpoint+key in the browser is opt-in and default-off. Browser
  storage is not hardware-encrypted like Android Keystore, and the UI says so.
- Client mechanics: non-trickle ICE (one SDP-offer POST), RFC 9725 `Link`
  ice-server headers honored, `Location` resource DELETE on stop. WHIP servers
  must answer CORS preflights and should send
  `Access-Control-Expose-Headers: Location, Link` — without the expose header a
  browser cannot read the resource URL, so no DELETE is possible and the
  provider expires the session on its own.
- Recordings of a live stream follow docs/web-media.md (`stream-<millis>.mp4|webm`,
  save-to-device primary, opt-in browser keeping). The optional watch link is
  shared via the Web Share API.
- Nothing remote is ever deleted: stopping a stream only ends the session.

Proofs: `web/test-local-media.mjs` runs a real WebRTC offer/answer handshake
against a stand-in WHIP endpoint and asserts headers, custody, and DELETE
teardown. A live Odysee go-live proof (real key, real browser session) is the
remaining go-live gate, staged the same way the Android lane did it.

## Provider dial

`client-android/cell411/src/main/assets/stream-services.json` — our own schema
and our own maintained copy of provider *facts* (names, ingest URLs, stream-key
links, recommended encoder caps). Generated by
`tools/generate-stream-services.mjs` from OBS Studio's public
`plugins/rtmp-services/data/services.json` (format v5) data file; no OBS code
is copied. Regenerating from a newer upstream fetch is a one-liner.

- Two tiers like OBS: `common: true` shortlist (Twitch, YouTube - RTMPS,
  Facebook Live, Restream.io, Twitter) on top, then the full searchable list
  (73 RTMP-pushable services; HLS/WHIP-only services excluded).
- Each preset: ingest servers (RTMPS preferred where offered),
  "Get your stream key" deep link, and recommended encoder caps
  (bitrate ceilings, fps, resolutions, keyint) applied to the encoder with
  manual override.
- "Custom RTMP/RTMPS…" always available below the list.

## Key custody (hard rule)

Stream keys and provider credentials live only in Android
EncryptedSharedPreferences (Keystore-backed). They are never transmitted to
any Cell411 service, never included in Parse requests, and never logged — the
same iron rule as session and captcha tokens. Completion includes a custody
proof: no key material in any Cell411 server request or log during a stream.

## Proofs (see contract checks)

- Unit tests + `assembleDebug` green with verified JUnit XML discovery.
- Device proof on ZD222RY3JM: start/stop a stream from the app UI.
- Custom-RTMP stream received and playable on the dev-machine receiver
  (`adb reverse`), then torn down.
- Key-custody assertion; encoder caps honored (Facebook's bitrate matrix is
  the good test case).
- One real-provider end-to-end stream using an owner-provided test key.

## Local recordings (save-to-local)

Recordings made while streaming (save-to-local toggle, or the record button on
the streaming screen) are written to app-private external storage
(`getExternalFilesDir(Movies)/cell411/stream-<timestamp>.mp4`): about 19 MB per
minute at the default 720p profile.

That folder is invisible to the gallery and to file managers (Android 11+
restricts `Android/data`), so the app ships a Media screen (drawer → Media)
that lists, views, shares, and deletes these recordings together with photos
taken in the app. Without it the folder would quietly fill the device. See
docs/local-media.md for the full local-media doctrine.

Deliberate design points:

- Recordings are **not** written to the shared media gallery: that would expose
  sensitive incident recordings to gallery apps and cloud auto-backup. A
  recording only leaves the device when the user taps Share.
- The delete action removes only the local file the app itself wrote. Cell411
  hosts no video and deletes nothing remotely; anything streamed to a provider
  is subject to that provider's retention rules.

This does not change the "no delete-video feature" rule: that rule rejected a
feature for deleting hosted/attached video, which does not exist because we
host no video. Managing our own on-device files is ordinary local storage
hygiene.
