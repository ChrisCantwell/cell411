# Web media: capture, recording, and local copies

The web side of the local-media doctrine (docs/local-media.md), mirroring
Android. Decided with Chris, 2026-11-28. Nothing here uploads media anywhere:
Cell411 hosts no video, alert/chat photos keep their 7-day server expiry, and
nothing remote is ever deleted.

## Function-by-function mapping

| Function | Android | Web |
| --- | --- | --- |
| Camera capture | CameraX / picker intent | `getUserMedia` dialog ("Take photo"), plus a `capture="environment"` file-input shortcut ("Device camera") that opens the phone's camera app |
| Edit and attach | shared crop picker | the existing crop editor (`photo-editor.mjs`) and the same `sendAlert` `imageData` / chat / avatar contracts |
| Standalone recording | record button (RootEncoder) | `MediaRecorder` — `video/mp4` where supported (Safari, recent Chromium), `video/webm` fallback, always via `isTypeSupported` |
| Save to device | Share (FileProvider) | **primary action**: File System Access `showSaveFilePicker` on Chromium, download fallback elsewhere |
| Keep a copy | app-private `Pictures|Movies/cell411` | opt-in, default-off "Keep in this browser" toggle -> IndexedDB blobs (`cell411-local-media`) + `navigator.storage.persist()` |
| Storage meter | Media screen total | `navigator.storage.estimate()` meter on the Media screen |
| List / manage | drawer -> Media | sidebar -> Media: view / save / share / delete |
| Share | FileProvider intent | Web Share API (`navigator.share` with files) on mobile; the UI says so honestly when a browser cannot share files |
| Eviction | not possible (user files) | honest warning while `persist()` is not granted: the browser may clear this storage — keep a copy on your device |
| Go-live | RTMP/RTMPS (RootEncoder) | deferred — mobile-only for now (Chris, 2026-11-28); WHIP client preserved in `whip.mjs`, UI hidden — see docs/video-streaming.md |

## Where copies live and what delete means

- **Save to your device** writes into the user's own files. That is the
  doctrine-true path: maximally visible, survives "clear site data", zero
  trust required.
- **Keep in this browser** (default off) stores blobs in IndexedDB behind the
  Media screen. Turning it on requests `navigator.storage.persist()`; a
  refusal is shown, never papered over ("Ask this browser to keep them"
  re-asks). Turning it off stops new keeps; items already kept stay until the
  user deletes them.
- **Delete** removes only this browser's kept copy. Nothing on the device is
  touched and nothing is deleted remotely — provider retention is the
  provider's business.
- Camera captures keep their Android naming (`photo-<millis>.jpg`); recordings
  are `recording-<millis>.<mp4|webm>`, and recordings of a live stream are
  `stream-<millis>.<mp4|webm>`.

## Never-silent capture handling

With the keep toggle off (the default) a camera capture is not stored in the
browser, so the capture surfaces an explicit bar: **"Save capture to your
device"** (primary) with the note "This capture is not stored in this
browser." The bar survives a canceled crop and stays until saved or dismissed —
the web equivalent of Android's capture-time copy duty, made explicit instead
of silent. With the toggle on, the raw capture is auto-kept and the bar says so
and links to the Media screen. Gallery/file picks show no capture bar: those
files already live on the user's device.

Recordings get their own finish dialog: **Save to your device** is the primary
button; the secondary button is "Done" (kept) or "Discard" (nothing kept),
matching the same honesty rule.

## Key points and browser requirements

- `showSaveFilePicker` needs a secure context (https or localhost); the
  download fallback covers everything else and picker cancellation is silent.
- IndexedDB/`persist()`/`estimate()` degrade honestly: unsupported browsers get
  plain statements instead of a fake meter.
- The `capture` attribute must be set as a content attribute
  (`setAttribute("capture", "environment")`); assigning the IDL property does
  not reflect it in Chromium and silently degrades to a plain file picker.
- The camera preview and captured review scale to fit their frame
  (`object-fit: contain` inside `.photo-editor-stage`): a bare `<video>`/`<img>`
  overflows the fixed stage onto the status text (reported by Chris,
  2026-11-28). Both fit states are asserted in `test-local-media.mjs`.

## Tests

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node web/test-local-media.mjs
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node web/test-photo-editor.mjs
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node web/test-navigation.mjs
node --test js/cell411-server/test/*.test.cjs
```

`test-local-media.mjs` proves, against in-memory API fixtures and real browser
media APIs (Chrome fake-device): the camera -> crop -> `sendAlert.imageData`
contract (plain base64 JPEG, 1280px cap), the `capture=` shortcut, the capture
bar surviving a canceled crop, save-to-device via picker / download fallback /
silent cancel, the default-off keep toggle, `persist()` refusal and grant with
the eviction warning, the quota meter, Media view/save/share/delete, MediaRecorder
keep/discard flows with `video/mp4` -> `video/webm` feature detection, a real
WHIP handshake (WebRTC offer/answer against a second page playing the provider)
with `Authorization` custody — the stream key appears in no Cell411 request —
and the WHIP `DELETE` teardown. Physical touch/pinch and Safari are not covered
by the Chromium proof.

## Publication

Web assets only: publish `index.html`, `local-media.mjs`, `camera.mjs`,
`recorder.mjs`, `whip.mjs` (keep publishing it even while Go live is hidden —
`index.html` imports it statically), and the versioned docs with
the same backup-and-atomic-replace procedure as docs/WEB-PHOTO-EDITOR.md. No
Parse/backend change is required. The nginx `/app/` `types` block needs no new
entries (JS/MJS/CSS are already mapped).

Deployed live 2026-11-28 (Chris's "I'm not seeing any of this" report was the
local checkout vs. the live web root): assets in `/var/www/cell411-web/`,
backups in `/root/cell411/pre-web-media-20261128/`.
