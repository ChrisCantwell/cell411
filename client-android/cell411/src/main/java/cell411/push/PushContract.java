package cell411.push;

import java.util.Locale;
import java.util.Map;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

/**
 * Wire constants and small pure helpers for the background push contract.
 * Cloud functions live on the Cell411 contract server; both require an
 * authenticated session (session token is attached automatically by the
 * Parse fork's REST commands).
 */
public final class PushContract
{
  /** FCM data keys. */
  public static final String KEY_CLASS_NAME = "className";
  public static final String KEY_OBJECT_ID = "objectId";
  public static final String KEY_USER_ID = "userId";
  public static final String KEY_SERVER_URL = "serverUrl";
  public static final String KEY_EVENT_ID = "eventId";

  /** Contract server cloud functions. */
  public static final String FN_REGISTER = "registerPushDevice";
  public static final String FN_UNREGISTER = "unregisterPushDevice";

  /** Register cloud function parameters. */
  public static final String PARAM_TOKEN = "token";
  public static final String PARAM_DEVICE_ID = "deviceId";

  /** Unregister cloud function parameter. */
  public static final String PARAM_DEVICE_ID_ONLY = "deviceId";

  /** Known Parse class names used for channel routing. */
  public static final String CLASS_ALERT = "Alert";
  public static final String CLASS_REQUEST = "Request";
  public static final String CLASS_CHAT_MSG = "ChatMsg";
  public static final String CLASS_RESPONSE = "Response";
  public static final String CLASS_PUBLIC_CELL = "PublicCell";
  public static final String CLASS_RIDE_REQUEST = "RideRequest";
  public static final String CLASS_RIDE_RESPONSE = "RideResponse";
  public static final String CLASS_ADDITIONAL_NOTE_4_RIDE = "AdditionalNote4Ride";

  /** Prefix for object identity dedup keys. */
  public static final String OBJECT_KEY_PREFIX = "obj:";

  private PushContract()
  {
  }

  /** @return registration parameters {token, deviceId}. */
  @Nonnull
  public static Map<String, Object> registerParams(@Nonnull String token,
                                                   @Nonnull String deviceId)
  {
    java.util.Map<String, Object> params = new java.util.HashMap<>();
    params.put(PARAM_TOKEN, token);
    params.put(PARAM_DEVICE_ID, deviceId);
    return params;
  }

  /** @return unregister parameter {deviceId}. */
  @Nonnull
  public static Map<String, Object> unregisterParams(@Nonnull String deviceId)
  {
    java.util.Map<String, Object> params = new java.util.HashMap<>();
    params.put(PARAM_DEVICE_ID_ONLY, deviceId);
    return params;
  }

  /**
   * Server URL comparison that tolerates trailing-slash and case
   * differences. Both inputs may be null/empty; null vs null is a match.
   */
  public static boolean sameServer(@Nullable String a, @Nullable String b)
  {
    String na = normalizeForCompare(a);
    String nb = normalizeForCompare(b);
    return na.equalsIgnoreCase(nb);
  }

  @Nonnull
  static String normalizeForCompare(@Nullable String url)
  {
    if (url == null) {
      return "";
    }
    String value = url.trim().toLowerCase(Locale.US);
    while (value.endsWith("/")) {
      value = value.substring(0, value.length() - 1);
    }
    // These exact HTTPS endpoints serve the same production Parse deployment.
    // Do not accept arbitrary hosts, paths, schemes or ports as aliases.
    if (value.equals("https://app.cell411.org/parse")) {
      return "https://mail.getcell411.com/parse";
    }
    return value;
  }
}
