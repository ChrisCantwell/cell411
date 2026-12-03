package cell411.streaming;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

import java.io.IOException;
import java.security.GeneralSecurityException;

/**
 * Keystore-backed storage for the user's streaming destination and provider
 * credentials. Hard rule (docs/video-streaming.md): these values never reach
 * any Cell411 service, never appear in Parse requests, and are never logged.
 * The store's own toString() is redacted for the same reason.
 */
public final class StreamDestinationStore {

  private static final String FILE = "cell411_stream_destination";
  private static final String K_PROVIDER = "provider";
  private static final String K_URL = "ingest_url";
  private static final String K_KEY = "stream_key";
  private static final String K_USER = "username";
  private static final String K_PASS = "password";
  private static final String K_WATCH = "watch_url";
  private static final String K_LOCAL = "save_local_copy";

  private final SharedPreferences prefs;

  private StreamDestinationStore(SharedPreferences prefs) {
    this.prefs = prefs;
  }

  public static StreamDestinationStore open(Context context)
      throws GeneralSecurityException, IOException {
    MasterKey key = new MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build();
    SharedPreferences prefs = EncryptedSharedPreferences.create(
        context, FILE, key,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
    return new StreamDestinationStore(prefs);
  }

  public synchronized void save(StreamDestination d) {
    prefs.edit()
        .putString(K_PROVIDER, d.providerName)
        .putString(K_URL, d.ingestUrl)
        .putString(K_KEY, d.streamKey)
        .putString(K_USER, d.username)
        .putString(K_PASS, d.password)
        .putString(K_WATCH, d.watchUrl)
        .putBoolean(K_LOCAL, d.saveLocalCopy)
        .apply();
  }

  /** Null when nothing is configured or the stored pair is unusable. */
  public synchronized StreamDestination load() {
    String provider = prefs.getString(K_PROVIDER, null);
    String url = prefs.getString(K_URL, null);
    String key = prefs.getString(K_KEY, null);
    if (StreamDestination.validate(provider, url, key) != null) return null;
    return new StreamDestination(provider, url, key,
        prefs.getString(K_USER, null),
        prefs.getString(K_PASS, null),
        prefs.getString(K_WATCH, null),
        prefs.getBoolean(K_LOCAL, false));
  }

  public synchronized void clear() {
    prefs.edit().clear().apply();
  }

  /** Redacted: never a way to read secrets through logging. */
  @Override
  public String toString() {
    StreamDestination d = load();
    return "StreamDestinationStore{" + (d == null ? "empty" : d.toString()) + "}";
  }
}
