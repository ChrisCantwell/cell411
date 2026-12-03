package cell411.services;

import java.util.concurrent.Executor;

import cell411.utils.concurrent.ThreadUtil;

/**
 * Persists location updates off the caller's thread. Device location
 * callbacks arrive on the main thread, and Parse networking is forbidden
 * there (it throws ParseException "On Main Thread" / NetworkOnMainThread),
 * so every save hops to the shared exec pool before touching the network.
 */
public final class LocationSaveDispatcher {
  /**
   * Executor used for the hop. The default defers to {@link ThreadUtil}'s
   * exec pool. Replaceable so unit tests never touch Android's Looper.
   */
  private static volatile Executor sExecutor =
    command -> ThreadUtil.onExec((Runnable) command);

  private LocationSaveDispatcher() {
  }

  /** A save operation; allowed to throw so model save() signatures adapt. */
  public interface SaveCall {
    void save() throws Exception;
  }

  /** Runs the save on the exec pool; never inline on the caller's thread. */
  public static void dispatch(final SaveCall save) {
    sExecutor.execute(() -> {
      try {
        save.save();
      } catch (Exception e) {
        // Location persistence is best-effort: a failed save must never
        // crash the caller. No URL, key, or endpoint material is logged.
      }
    });
  }

  /** Test seam: replace the executor; null restores the exec-pool default. */
  public static void setExecutor(Executor executor) {
    sExecutor = executor == null
      ? command -> ThreadUtil.onExec((Runnable) command)
      : executor;
  }
}
