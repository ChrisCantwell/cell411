# Local media: photos taken and videos recorded in the app

## The rule

Media a user creates with Cell411 is **theirs**:

1. We never host it forever. Server-side photo copies expire on the documented
   retention (alert/chat photos: 7 days). We host no video at all.
2. We never silently destroy it. Every camera capture gets a permanent local
   copy the user controls.
3. We never hide it in a folder that quietly fills the device. Everything the
   app creates is listed on the **Media** screen (drawer → Media) with
   View / Share / Delete.

## Where files live

| What | Location | Why |
| --- | --- | --- |
| Camera captures (alert photos, chat images, avatars) | `getExternalFilesDir(DIRECTORY_PICTURES)/cell411/photo-<millis>.jpg` | Permanent, user-managed via Media |
| Recordings while streaming | `getExternalFilesDir(DIRECTORY_MOVIES)/cell411/stream-<millis>.mp4` | ~19 MB/min at 720p; user-managed via Media |
| Picker temp files (raw capture, crop output) | `getCacheDir()/camera/`, `getCacheDir()/crop-*.jpg` | Ephemeral by design; the Media copy is the kept one |

These directories are app-private external storage: invisible to the gallery
and to file managers (Android 11+ restricts `Android/data`). That is
deliberate — writing to the shared gallery would expose sensitive incident
media to gallery apps and cloud auto-backup (e.g. Google Photos). A file only
leaves the device when the user taps Share.

## Bug this fixed (2026-11-28)

Before this change, a photo taken in the app existed only as cache temp files
that `ImagePickerActivity.onDestroy()` deleted, plus the 7-day server copy.
After day 7 the photo was gone everywhere — silent destruction. Recordings had
the inverse problem: persistent but invisible and unmanaged.

## Delete semantics

Delete on the Media screen removes the local file the app created — nothing
else. Cell411 hosts no video and deletes nothing remotely; anything streamed to
a provider follows that provider's retention rules. This is not a
"delete-video" feature for hosted media (which does not exist, because we host
no media); it is ordinary management of our own on-device files.

## Web client

The web side follows the same doctrine with browser mechanisms: "Save to your
device" is the primary action (File System Access picker, download fallback),
keeping a copy in the browser is opt-in and default-off (IndexedDB +
`navigator.storage.persist()`), everything kept is listed on the Media screen
with view/save/share/delete and a quota meter, and an honest eviction warning
shows while `persist()` is not granted. Delete removes only the browser's kept
copy. Camera captures keep the `photo-<millis>.jpg` naming; recordings are
`recording-<millis>.<mp4|webm>` and `stream-<millis>.<mp4|webm>`. See
docs/web-media.md for the full mapping and proofs.
