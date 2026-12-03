# Android resume, alert-draft and location recovery

## Observed failures

On returning from Maps after a failed photo-alert send, wheel taps reached `TabMapFragment.onOpaqueAreaClicked` but `FragmentFrame` threw “Cannot hide Fragment attached to a different FragmentManager.” Process-wide static tab factories retained fragments from the previous Activity. The custom frame stack did not adopt Android's restored fragments; `Cell411Activity` always pushed a new home over them, leaving the original composer behind.

`DeviceLocationService.init()` stopped entirely after the first successful provider registration. Its 5-metre minimum-distance filter could leave stationary users with timestamps older than the alert's five-minute freshness limit, even when another app had obtained a newer cached fix.

Cold/recreated-Activity testing exposed two related startup races: `NavHeaderMain` required an ImageStore before that service was constructed, and a delayed bootstrap pass could launch another home using its stale captured LoginActivity after a newer main Activity was already active. The image-store exception was swallowed into the app's nested main loop and produced a service-start ANR.

## Changes

- Keep tab factories and their Fragment/View instances local to each home fragment. Rebind factories to child fragments restored by their own FragmentManager.
- Adopt restored top-level fragments into the custom navigation stack. Reuse the restored home and composer rather than pushing another home. Restore the selected tab after view-state restoration.
- Re-read the current effective Activity on the UI thread before bootstrap navigation. Ignore finishing/destroyed Activities and close the startup screen after a successful transition.
- Bind header identity immediately without requiring ImageStore. Retry avatar binding asynchronously while attached and cancel retries on detach.
- Recheck enabled providers' last-known fixes on foreground resume and location reads. Subscribe with zero minimum distance so stationary fixes remain fresh. When needed, request current fixes through LocationManagerCompat, throttled to one acquisition pass per 15 seconds and canceled after 20 seconds. Use only real device fixes; no default or fabricated coordinates.
- On Send, wait up to 20 seconds for a fresh location rather than immediately rejecting the alert. Keep photo/note during timeout. Invalidate the pending wait on pause so returning from another app cannot trigger an unexpected send.
- Pair location observer registration/removal with composer resume/pause and stop logging exact fixes.
- Persist the unsent photo path, note, type and request UUID in account-specific private preferences as well as normal saved instance state. Store only a private cache-file path, never the bitmap/base64 string in a Bundle. Clear the saved draft on explicit cancel or confirmed success. Cache eviction still requires photo reselection; do not send missing/stale coordinates or silently drop a photo.

## Proof

`PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s client-android/tests -v` passes 23 cases. New tests execute GPS wait success/timeout/detach/background invalidation and delayed-bootstrap decisions; existing header tests now cover an initially unavailable image service.

On the Moto handset, `ResumeRecoveryTest#recreatedComposerKeepsNotePhotoAndWheelCanOpenAnotherAlert` performs real Activity recreation with a synthetic local photo and note, checks the restored composer/stack, returns home and opens another alert, then recreates home and opens another wheel action. `ResumeRecoveryTest#refreshedLocationCanBeUsedWithoutSending` confirms a fresh device fix without printing coordinates or sending an alert. Together with `AlertPhotoTest`, all five selected handset regressions pass.

The operational `recoverExistingUnsentPhoto` instrumentation method is skipped unless an exact private cache path is supplied. It verifies that the file belongs directly to the app cache and restores it into the current account's private General-alert draft. The user's cropped image from the failed send was preserved and recovered this way. A subsequent ordinary wheel tap displayed its preview and Remove photo control. No Send action or test alert was performed on the signed-in account.

The final APK was built with the temporary SDK path override restored afterward, installed with `adb install -r`, and verified on the phone. Neither phone permissions nor system Location settings were changed. Raw device diagnostics and the private photo backup are not repository artifacts.
