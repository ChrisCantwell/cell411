package cell411.push;

import java.util.Locale;
import java.util.Map;

import javax.annotation.Nullable;

/**
 * The DATA-only FCM payload contract, parsed and validated without any
 * Android or Parse dependencies so it can be unit tested headlessly.
 *
 * <p>FCM data keys (everything is a string on the wire):
 * <pre>
 *   className  Parse class, e.g. Alert / Request / ChatMsg / Response / PublicCell
 *   objectId   Parse object id of the announced object
 *   userId     Parse object id of the destination user
 *   serverUrl  Parse server URL the sender used
 *   eventId    advisory sender event id; logged only, not part of identity
 * </pre>
 *
 * <p>The FCM message body never carries private payload (names, messages,
 * locations); human-readable content is always fetched from the Parse
 * object by this client after an authenticated fetch.
 */
public class PushPayload
{
  @Nullable
  public final String className;
  @Nullable
  public final String objectId;
  @Nullable
  public final String userId;
  @Nullable
  public final String serverUrl;
  @Nullable
  public final String eventId;

  private PushPayload(String className, String objectId, String userId,
                      String serverUrl, String eventId)
  {
    this.className = className;
    this.objectId = objectId;
    this.userId = userId;
    this.serverUrl = serverUrl;
    this.eventId = eventId;
  }

  /**
   * Parse and validate a raw FCM data map. Returns {@code null} when the
   * payload does not conform; the message must then be dropped silently.
   */
  @Nullable
  public static PushPayload from(Map<String, String> data)
  {
    if (data == null) {
      return null;
    }
    String className = clean(data.get(PushContract.KEY_CLASS_NAME));
    String objectId = clean(data.get(PushContract.KEY_OBJECT_ID));
    String userId = clean(data.get(PushContract.KEY_USER_ID));
    String serverUrl = clean(data.get(PushContract.KEY_SERVER_URL));
    String eventId = clean(data.get(PushContract.KEY_EVENT_ID));
    if (className == null || objectId == null || userId == null || serverUrl == null) {
      return null;
    }
    return new PushPayload(className, objectId, userId, serverUrl, eventId);
  }

  @Nullable
  private static String clean(@Nullable String value)
  {
    if (value == null) {
      return null;
    }
    value = value.trim();
    return value.isEmpty() ? null : value;
  }

  /**
   * Compare the payload server URL against this client's server URL.
   * Comparison normalizes scheme case, host case and trailing slashes so a
   * sender using {@code https://Mail.GetCell411.com/parse} still matches for
   * a client mounted at {@code https://mail.getcell411.com/parse/}.
   */
  public boolean matchesServer(@Nullable String clientServerUrl)
  {
    return PushContract.sameServer(serverUrl, clientServerUrl);
  }

  /** @return true when {@code currentUserId} is this payload's user. */
  public boolean matchesUser(@Nullable String currentUserId)
  {
    return currentUserId != null && currentUserId.equals(userId);
  }

  /**
   * Identity used for cross-handler notification dedup: the logical object.
   * A null className/objectId never happens for a valid payload.
   */
  public String dedupKey()
  {
    return PushContract.OBJECT_KEY_PREFIX + className + ":" + objectId;
  }

  /**
   * Human-facing summary kept deliberately generic so FCM data and the
   * notification both stay free of private details.
   */
  public String genericTitle()
  {
    return "Cell 411";
  }

  public String genericMessage()
  {
    switch (className == null ? "" : className) {
      case PushContract.CLASS_ALERT:
        return "Emergency alert";
      case PushContract.CLASS_REQUEST:
        return "New request";
      case PushContract.CLASS_CHAT_MSG:
        return "New chat message";
      case PushContract.CLASS_RESPONSE:
        return "Response update";
      case PushContract.CLASS_RIDE_REQUEST:
        return "Ride request";
      case PushContract.CLASS_RIDE_RESPONSE:
        return "Ride offer";
      case PushContract.CLASS_ADDITIONAL_NOTE_4_RIDE:
        return "Ride message";
      default:
        return "Update";
    }
  }

  @Override
  public String toString()
  {
    // Intentionally excludes all values; only field presence matters here.
    return String.format(Locale.US, "PushPayload(%s#%s user=%s server=%s ev=%s)",
                         className, objectId,
                         userId == null ? "null" : "set",
                         serverUrl == null ? "null" : "set",
                         eventId == null ? "null" : "set");
  }
}
