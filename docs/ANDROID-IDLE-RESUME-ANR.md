# Idle-resume crash/ANR diagnosis

Captured on the local Moto G Power 2025 while the Android “Application Not
Responding” prompt was still visible. The prompt was not dismissed and the
process was not force-stopped for this investigation. No app code, settings,
permissions, account data, or installed APK was changed.

## Observed sequence

1. At 11:58:46 local time, process 19341 crashed on the UI thread:
   IllegalStateException: MapBrowseFragment not attached to a context.
   The stack runs through MapBrowseFragment.drawPatrolRing (line 741), its
   mFixObserver callback (line 125), DeviceLocationService.accept/init, and a
   subsequent MapBrowseFragment.onViewCreated location lookup.
2. At 11:58:51, replacement process 21372 crashed on the main thread while
   Android was constructing ImageStore:
   NetworkOnMainThreadException → ParseSyncUtils.checkLogin →
   CurrentData.loadInitialData → Parse.initialize → BaseApp.initParse →
   ImageStore constructor (line 66).
3. At 11:59:33, Android reported an ANR because LocationShareService had been
   requested via startForegroundService but had not reached startForeground.
   Its own onCreate normally promotes immediately. The preceding main-thread
   failure prevents normal service startup; the ANR is downstream of the
   earlier failures, not proof of a slow location network upload.
4. The ANR trace shows the main OS thread waiting in ART
   WaitForOtherNonDaemonThreadsToExit / DestroyJavaVM, consistent with a failed
   process shutdown rather than an ordinary responsive Java UI loop.

## Code evidence

- MapBrowseFragment registers its location observer in onViewCreated. It
  removes that observer in onPause, but not onDestroyView, and leaves mMap
  non-null. Its callback checks mPatrolOn/mMap but not attachment/view lifecycle,
  then drawPatrolRing calls requireContext. An offscreen/recreated view can
  therefore leave a stale callback. The stack confirms this failure occurred;
  the exact Android view-reclamation trigger was not reconstructed.
- ImageStore constructor calls synchronized initParse directly on Android's
  main service-creation thread. That initialization can perform checkLogin
  network I/O. A previously warm process can hide this ordering problem, while
  a restarted process or cold bind exposes it.

## Evidence and limits

Full dropbox ANR report and logcat snapshots are private temporary artifacts:
  /tmp/cell411-dropbox-anr.txt
  /tmp/cell411-anr-logcat.txt
  /tmp/cell411-anr-crash.txt
  /tmp/cell411-anr-activities.txt

Do not commit or share these raw files; they can contain account/device data.
dumpsys activity lastanr misleadingly reported no stored ANR, but DropBox,
logcat, and the currently focused ANR dialog independently establish this event.

Repair (local, not a multi-hour idle replay):

- Map location and alert observers are bound to the current map view and removed
  on pause/destroy. Detached patrol drawing returns before requireContext.
- ImageStore no longer initializes Parse or the image cache in the service
  constructor. Initialization runs off the main thread and the binder is available
  immediately so a foreground-service deadline is not blocked by checkLogin.
- Installed with adb install -r on Moto ZD222RY3JM. IdleResumeRegressionTest: 2/2.
  Cold launch reached Cell411Activity with no FATAL, NetworkOnMainThread, detached
  fragment, or ANR lines in the following log window.
- Not proven: the original multi-hour idle return was not replayed. Login, drafts,
  and location-sharing preferences were not cleared.
