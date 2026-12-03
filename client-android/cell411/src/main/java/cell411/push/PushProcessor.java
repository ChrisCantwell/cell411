package cell411.push;

import android.content.Context;

import com.parse.ParseException;
import com.parse.Parse;
import com.parse.http.ParseSyncUtils;
import com.parse.model.ParseObject;

import java.util.Map;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;


import cell411.utils.io.XLog;
import cell411.utils.reflect.XTAG;
import cell411.utils.push.PushDedup;

/**
 * Validates a data-only FCM message against the local session and server,
 * performs an authenticated Parse fetch (ACL enforced by the server), and
 * only then posts a generic local notification. Never logs payload values.
 *
 * <p>Order of defense:
 * <ol>
 *   <li>structural validation of the data map ({@link PushPayload#from});</li>
 *   <li>Parse readiness: without blocking the main thread, initialize Parse
 *       in-place when the process cold-started in the background;</li>
 *   <li>user match: {@code payload.userId} must be the current user;</li>
 *   <li>server match: {@code payload.serverUrl} must match the configured
 *       Parse server;</li>
 *   <li>cross-handler dedup against LiveQuery notifications;</li>
 *   <li>authenticated fetch; failure to fetch (ACL, network, missing
 *       object) silently suppresses the notification.</li>
 * </ol>
 */
public class PushProcessor
{
  private static final XTAG TAG = new XTAG();
  private static final long PARSE_INIT_TIMEOUT_MS = 20_000;

  private PushProcessor()
  {
  }

  public static void process(@Nonnull Context context,
                             @Nonnull Map<String, String> data)
  {
    PushPayload payload = PushPayload.from(data);
    if (payload == null) {
      XLog.i(TAG, "push dropped: payload failed validation");
      return;
    }
    try {
      if (!ensureParseReady()) {
        XLog.i(TAG, "push dropped: Parse not ready");
        return;
      }
      if (Parse.getCurrentUser() == null) {
        XLog.i(TAG, "push dropped: no logged-in user");
        return;
      }
      if (!payload.matchesUser(Parse.getCurrentUser().getObjectId())) {
        XLog.i(TAG, "push dropped: user mismatch");
        return;
      }
      if (!payload.matchesServer(Parse.getServer())) {
        XLog.i(TAG, "push dropped: server mismatch");
        return;
      }
      // Repair automatic re-registration after a background cold start.
      PushManager.scheduleRegistration();
      ParseObject object = fetchObject(payload);
      if (object == null) {
        XLog.i(TAG, "push dropped: object not fetchable (%s)", payload.eventId);
        return;
      }
      // The network fetch can outlive a concurrent logOut() or server
      // switch; re-verify the session immediately before announcing.
      String userId = Parse.getCurrentUser() == null
                        ? null : Parse.getCurrentUser().getObjectId();
      if (userId == null || !payload.matchesUser(userId)
            || !payload.matchesServer(Parse.getServer())) {
        XLog.i(TAG, "push dropped: session changed during fetch");
        return;
      }
      // Claim across LiveQuery + push only once the authenticated fetch
      // has succeeded, so ACL/network failures never consume the claim.
      if (!PushDedup.get().shouldNotify(payload.dedupKey())) {
        XLog.i(TAG, "push suppressed: already announced (%s)", payload.eventId);
        return;
      }
      PushNotifier.notify(context.getApplicationContext(), payload);
    } catch (Throwable t) {
      XLog.w(TAG, "push processing error: %s", t.getClass().getSimpleName());
    }
  }

  /**
   * Make Parse usable on this background thread. When the process was
   * started by a broadcast/push, no activity has run yet, so we initialize
   * Parse ourselves here (synchronous, but never on the main thread).
   */
  private static boolean ensureParseReady()
  {
    if (Parse.isInitialized()) {
      return true;
    }
    long deadline = System.currentTimeMillis() + PARSE_INIT_TIMEOUT_MS;
    do {
      try {
        cell411.ui.base.BaseApp baseApp =
          (cell411.ui.base.BaseApp) cell411.ui.base.BaseApp.opt();
        if (baseApp == null) {
          return false;
        }
        baseApp.initParse(); // idempotent; synchronized
        return Parse.isInitialized();
      } catch (Throwable t) {
        XLog.w(TAG, "Parse init attempt failed: %s", t.getClass().getSimpleName());
      }
      try {
        Thread.sleep(500);
      } catch (InterruptedException ie) {
        Thread.currentThread().interrupt();
        return false;
      }
    } while (System.currentTimeMillis() < deadline);
    return Parse.isInitialized();
  }

  /**
   * Fetch the announced object with the user's session so class-level ACLs
   * and object ACLs are enforced server-side.
   *
   * @return the fetched object, or null when it cannot be fetched.
   */
  @Nullable
  private static ParseObject fetchObject(@Nonnull PushPayload payload)
  {
    Class<? extends ParseObject> type =
      ParseSyncUtils.getClassForTable(payload.className);
    if (type == null) {
      XLog.i(TAG, "push dropped: unknown className %s", payload.className);
      return null;
    }
    //noinspection StaticPseudoFunctionalStyleMethod,unchecked
    ParseObject object =
      Parse.getOrStub(payload.objectId, (Class<? extends ParseObject>) type);
    try {
      return object.fetch();
    } catch (ParseException pe) {
      // ACL denial, deleted object, or network problem: stay silent.
      return null;
    }
  }
}
