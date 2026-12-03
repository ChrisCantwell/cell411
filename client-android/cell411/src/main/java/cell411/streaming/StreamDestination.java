package cell411.streaming;

import java.util.Locale;

/**
 * A user-configured streaming destination for the bring-your-own-RTMP video
 * feature. Credentials are user-owned secrets: they live only in
 * {@link StreamDestinationStore} (Keystore-backed prefs) and go only to the
 * user's chosen provider. They must never reach any Cell411 service or log —
 * {@link #toString()} and {@link #redactedPushUrl()} exist so accidental
 * logging can never leak them.
 */
public final class StreamDestination {

  /** Preset name from stream-services.json, or "Custom RTMP/RTMPS". */
  public final String providerName;
  /** rtmp:// or rtmps:// ingest URL WITHOUT the stream key. */
  public final String ingestUrl;
  /** Secret; appended as the RTMP stream name. */
  public final String streamKey;
  /** Optional; some self-hosted servers authenticate beyond the key. */
  public final String username;
  /** Secret; optional. */
  public final String password;
  /** Optional watch page shared on alerts. */
  public final String watchUrl;
  /** Keep a local recording on the device while streaming. */
  public final boolean saveLocalCopy;

  public StreamDestination(String providerName, String ingestUrl, String streamKey,
      String username, String password, String watchUrl, boolean saveLocalCopy) {
    this.providerName = providerName;
    this.ingestUrl = ingestUrl;
    this.streamKey = streamKey;
    this.username = username;
    this.password = password;
    this.watchUrl = watchUrl;
    this.saveLocalCopy = saveLocalCopy;
    if (validate() != null) throw new IllegalArgumentException(validate());
  }

  /** Null when valid, else the reason. */
  public String validate() {
    return check(ingestUrl, streamKey);
  }

  private static String check(String ingestUrl, String streamKey) {
    if (ingestUrl == null || ingestUrl.trim().isEmpty()) return "ingest URL is required";
    String u = ingestUrl.trim().toLowerCase(Locale.ROOT);
    if (!u.startsWith("rtmp://") && !u.startsWith("rtmps://")) {
      return "ingest URL must start with rtmp:// or rtmps://";
    }
    if (streamKey == null || streamKey.trim().isEmpty()) return "stream key is required";
    return null;
  }

  public static String validate(String providerName, String ingestUrl, String streamKey) {
    if (providerName == null || providerName.trim().isEmpty()) return "provider is required";
    return check(ingestUrl, streamKey);
  }

  /** The push URL handed to the encoder; contains the key — never log this. */
  public String pushUrl() {
    String base = ingestUrl.trim();
    while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
    return base + "/" + streamKey.trim();
  }

  /** Safe for logs and UI: scheme + host + path only. */
  public String redactedPushUrl() {
    String base = ingestUrl.trim();
    while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
    return base + "/<key>";
  }

  /** Never includes secrets (keys, password); safe to log. */
  @Override
  public String toString() {
    return "StreamDestination{provider=" + providerName
        + ", url=" + redactedPushUrl()
        + ", key=<redacted>"
        + ", username=" + (username == null || username.isEmpty() ? "<none>" : username)
        + ", password=" + (password == null || password.isEmpty() ? "<none>" : "<redacted>")
        + ", watchUrl=" + (watchUrl == null ? "<none>" : watchUrl)
        + ", saveLocalCopy=" + saveLocalCopy + "}";
  }
}
