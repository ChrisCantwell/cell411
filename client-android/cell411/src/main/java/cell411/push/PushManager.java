package cell411.push;

import android.content.Context;
import android.content.SharedPreferences;

import com.parse.LoginState;
import com.parse.Parse;
import com.parse.ParseCloud;

import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;
import com.parse.model.ParseUser;
import cell411.utils.reflect.XTAG;
import java.util.UUID;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.utils.collect.ValueObserver;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.io.XLog;
import cell411.utils.reflect.XTAG;

/**
 * Owns Firebase app readiness and push device registration.
 *
 * <p>Contract (server side, cloud functions):
 * <ul>
 *   <li>{@code registerPushDevice({token, deviceId})} - authenticated session only</li>
 *   <li>{@code unregisterPushDevice({deviceId})} - authenticated session only</li>
 * </ul>
 *
 * <p>Behavior:
 * <ul>
 *   <li>{@code deviceId} is a random UUID persisted per install; never reused
 *       across users/servers on the wire except as the same physical install id.</li>
 *   <li>The FCM token is registered whenever it rotates, whenever the logged-in
 *       user appears, and opportunistically on activity resume ("repair").</li>
 *   <li>Registration is skipped silently while nobody is logged in; a later
 *       login or resume retries it. No credentials or tokens are logged.</li>
 *   <li>{@link #deregisterBestEffort()} must be called while the session is
 *       still valid, i.e. before {@code ParseUser.logOut()}.</li>
 * </ul>
 *
 * <p>Firebase is initialized from manual options read from string resources
 * (generated google-services-style names) so the google-services Gradle
 * plugin is not required.
 */
public class PushManager
{
  private static final XTAG TAG = new XTAG();
  private static final String PREFS_FILE = "push-state";
  private static final String KEY_DEVICE_ID = "deviceId";
  private static final String KEY_LAST_TOKEN = "lastToken";
  private static final String KEY_REG_TOKEN = "registeredToken";
  private static final String KEY_REG_SERVER = "registeredServer";
  private static final String KEY_REG_USER = "registeredUser";
  private static final long TOKEN_RETRY_INTERVAL_MS = 60_000;

  private static final Object LOCK = new Object();
  private static volatile boolean smInitStarted;
  private static long smLastTokenRequestMs;

  private PushManager()
  {
  }

  /** Called from Application.onCreate; never blocks the main thread. */
  public static void init(@Nonnull Context appContext)
  {
    synchronized (LOCK) {
      if (smInitStarted) {
        return;
      }
      smInitStarted = true;
    }
    setAppContext(appContext.getApplicationContext());
    ThreadUtil.onExec(() -> initBg(appContext.getApplicationContext()));
  }

  private static void initBg(@Nonnull Context appContext)
  {
    try {
      deviceId(appContext);
      initFirebase(appContext);
      Parse.getLoginState().addObserver(
        (ValueObserver<LoginState>) (newValue, oldValue) -> {
          if (newValue == LoginState.UserLoggedIn) {
            scheduleRegistration();
          }
        });
      if (Parse.getLoginState().get() == LoginState.UserLoggedIn) {
        scheduleRegistration();
      }
      requestCurrentToken(appContext);
    } catch (Throwable t) {
      XLog.w(TAG, "PushManager init failed: %s", t.getClass().getSimpleName());
    }
  }

  /** @return the persistent per-install device id, creating it on first use. */
  @Nonnull
  public static String deviceId(@Nonnull Context context)
  {
    synchronized (LOCK) {
      SharedPreferences prefs = prefs(context);
      String deviceId = prefs.getString(KEY_DEVICE_ID, null);
      if (deviceId == null || deviceId.isEmpty()) {
        deviceId = UUID.randomUUID().toString();
        prefs.edit().putString(KEY_DEVICE_ID, deviceId).apply();
      }
      return deviceId;
    }
  }

  /**
   * Build FirebaseOptions from manual Android string resources (the
   * generated google-services resource names) without requiring the
   * google-services plugin.
   */
  private static void initFirebase(@Nonnull Context appContext)
  {
    if (!FirebaseApp.getApps(appContext).isEmpty()) {
      return;
    }
    String appId = resString(appContext, "google_app_id");
    String apiKey = resString(appContext, "google_api_key");
    String projectId = resString(appContext, "project_id");
    if (projectId == null) {
      projectId = resString(appContext, "google_project_id");
    }
    String senderId = resString(appContext, "gcm_defaultSenderId");
    if (appId == null || apiKey == null || projectId == null || senderId == null) {
      XLog.i(TAG, "Firebase config resources missing; push disabled until supplied");
      return;
    }
    FirebaseOptions.Builder builder =
      new FirebaseOptions.Builder().setApplicationId(appId)
        .setApiKey(apiKey)
        .setProjectId(projectId)
        .setGcmSenderId(senderId);
    String bucket = resString(appContext, "google_storage_bucket");
    if (bucket != null && !bucket.isEmpty()) {
      builder.setStorageBucket(bucket);
    }
    FirebaseApp.initializeApp(appContext, builder.build());
    XLog.i(TAG, "FirebaseApp initialized for background push");
  }

  @Nullable
  private static String resString(@Nonnull Context context, @Nonnull String name)
  {
    int id = context.getResources()
      .getIdentifier(name, "string", context.getPackageName());
    return id == 0 ? null : context.getString(id);
  }

  /** Ask Firebase for the current registration token (async). */
  private static void requestCurrentToken(@Nonnull Context appContext)
  {
    if (FirebaseApp.getApps(appContext).isEmpty()) {
      return;
    }
    synchronized (LOCK) {
      long now = System.currentTimeMillis();
      if (now - smLastTokenRequestMs < TOKEN_RETRY_INTERVAL_MS) {
        return; // throttle resume-time retries
      }
      smLastTokenRequestMs = now;
    }
    FirebaseMessaging.getInstance()
      .getToken()
      .addOnSuccessListener(
        token -> PushManager.onNewToken(appContext.getApplicationContext(), token))
      .addOnFailureListener(
        // Failure objects may embed the request (never the token value,
        // but be strict): log the exception type only.
        t -> XLog.w(TAG, "getToken failed: %s", t.getClass().getSimpleName()));
  }

  /** Called by PushService on token rotation, and by the initial token fetch. */
  public static void onNewToken(@Nonnull Context context, @Nonnull String token)
  {
    // Never log the token value.
    synchronized (LOCK) {
      prefs(context).edit().putString(KEY_LAST_TOKEN, token).apply();
    }
    scheduleRegistration();
  }

  /** Repair hook called when any activity resumes. */
  public static void onResume()
  {
    Context context = appContext();
    if (context == null) {
      return;
    }
    // If the initial getToken attempt failed (or the token has not arrived
    // yet), resume is the periodic chance to retry acquiring it.
    requestCurrentToken(context);
    scheduleRegistration();
  }

  /** Coalesce registration attempts onto the exec pool. */
  public static void scheduleRegistration()
  {
    ThreadUtil.onExec(PushManager::registerNow);
  }

  /**
   * Register the current token/deviceId for the current user/server.
   * Requires Parse to already be initialized; returns quietly otherwise
   * (callers retry on login state changes and activity resumes).
   */
  static void registerNow()
  {
    try {
      if (!Parse.isInitialized()) {
        return;
      }
      ParseUser user = Parse.getCurrentUser();
      if (user == null) {
        return;
      }
      Context context = appContext();
      if (context == null) {
        return;
      }
      String token;
      String deviceId;
      synchronized (LOCK) {
        token = prefs(context).getString(KEY_LAST_TOKEN, null);
        deviceId = deviceId(context);
      }
      if (token == null || token.isEmpty()) {
        return;
      }
      String server = Parse.getServer();
      String userId = user.getObjectId();
      synchronized (LOCK) {
        SharedPreferences prefs = prefs(context);
        if (userId.equals(prefs.getString(KEY_REG_USER, null)) && server.equals(
            prefs.getString(KEY_REG_SERVER, null)) && token.equals(
            prefs.getString(KEY_REG_TOKEN, null))) {
          return; // already registered in this exact state
        }
      }
      ParseCloud.run(PushContract.FN_REGISTER,
                     PushContract.registerParams(token, deviceId));
      synchronized (LOCK) {
        prefs(context).edit()
          .putString(KEY_REG_TOKEN, token)
          .putString(KEY_REG_SERVER, server)
          .putString(KEY_REG_USER, userId)
          .apply();
      }
      XLog.i(TAG, "Push device registered");
    } catch (Throwable t) {
      // Left unregistered; login/resume repairs automatically. No payload logged.
      // Exceptions may echo request params; log type only, never raw.
      XLog.w(TAG, "Push registration failed: %s", t.getClass().getSimpleName());
    }
  }

  /**
   * Deregister before logout while the session can still authorize the call.
   * Best effort: failures are swallowed (session/about-to-be-cleared anyway).
   */
  public static void deregisterBestEffort()
  {
    try {
      if (!Parse.isInitialized() || Parse.getCurrentUser() == null) {
        return;
      }
      Context context = appContext();
      if (context == null) {
        return;
      }
      String deviceId;
      synchronized (LOCK) {
        deviceId = prefs(context).getString(KEY_DEVICE_ID, null);
      }
      if (deviceId == null) {
        return;
      }
      Runnable work = () -> {
        try {
          ParseCloud.run(PushContract.FN_UNREGISTER,
                         PushContract.unregisterParams(deviceId));
          synchronized (LOCK) {
            SharedPreferences.Editor editor = prefs(context).edit();
            editor.remove(KEY_REG_TOKEN);
            editor.remove(KEY_REG_SERVER);
            editor.remove(KEY_REG_USER);
            editor.apply();
          }
          XLog.i(TAG, "Push device deregistered");
        } catch (Throwable t) {
          XLog.w(TAG, "Push deregistration ignored: %s",
                 t.getClass().getSimpleName());
        }
      };
      // Never block the UI thread waiting on the network: hand the work to
      // the exec pool from here, or run it directly when already off-main.
      // Callers that must keep ordering (logout after deregister) sequence
      // both steps inside a single background runnable, e.g. NavListener.
      if (ThreadUtil.isMainThread()) {
        ThreadUtil.onExec(work);
      } else {
        work.run();
      }
    } catch (Throwable t) {
      XLog.w(TAG, "deregisterBestEffort failed: %s",
             t.getClass().getSimpleName());
    }
  }

  @Nullable
  private static Context appContext()
  {
    android.content.Context base = BaseContextHolder.get();
    if (base != null) {
      return base.getApplicationContext();
    }
    return null;
  }

  @Nonnull
  private static SharedPreferences prefs(@Nonnull Context context)
  {
    return context.getApplicationContext()
      .getSharedPreferences(PREFS_FILE, Context.MODE_PRIVATE);
  }

  /** Tiny indirection so this class never holds a leaked Activity context. */
  static void setAppContext(@Nonnull android.content.Context appContext)
  {
    BaseContextHolder.set(appContext.getApplicationContext());
  }

  private static final class BaseContextHolder
  {
    static android.content.Context smContext;

    static void set(@Nonnull android.content.Context context)
    {
      smContext = context.getApplicationContext();
    }

    static android.content.Context get()
    {
      return smContext;
    }
  }
}
