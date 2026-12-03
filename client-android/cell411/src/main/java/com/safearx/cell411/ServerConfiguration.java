package com.safearx.cell411;

import android.content.Context;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Properties;

/** Endpoint survives a server reset, but is deliberately excluded from Android backup. */
public final class ServerConfiguration {
  private static final String FILE = "server-address.properties";
  private ServerConfiguration() {}

  private static AtomicFile file(Context context) {
    return new AtomicFile(new File(context.getNoBackupFilesDir(), FILE));
  }
  private static Properties read(Context context) throws IOException {
    Properties result = new Properties();
    AtomicFile storage = file(context);
    if (storage.getBaseFile().exists()) {
      try (java.io.FileInputStream stream = storage.openRead()) { result.load(stream); }
    }
    return result;
  }
  private static void write(Context context, String endpoint, boolean pending) throws IOException {
    Properties values = new Properties();
    values.setProperty("endpoint", endpoint);
    values.setProperty("resetPending", Boolean.toString(pending));
    AtomicFile storage = file(context);
    FileOutputStream stream = null;
    try {
      stream = storage.startWrite();
      values.store(stream, "Cell411 server selection");
      storage.finishWrite(stream);
    } catch (IOException ex) {
      if (stream != null) storage.failWrite(stream);
      throw ex;
    }
  }
  public static String endpoint(Context context) {
    try { return ServerAddress.normalize(read(context).getProperty("endpoint", ServerAddress.DEFAULT)); }
    catch (IOException ex) { throw new IllegalStateException("Cannot read server selection", ex); }
  }
  public static boolean select(Context context, String endpoint) throws IOException {
    String normalized = ServerAddress.normalize(endpoint);
    if (normalized.equals(endpoint(context))) return false;
    write(context, normalized, true);
    return true;
  }

  /** Must run before superclass attachBaseContext starts any application services/Parse. */
  public static void prepareBeforeStartup(Context context) {
    try {
      Properties values = read(context);
      if (!values.containsKey("endpoint") || Boolean.parseBoolean(values.getProperty("resetPending"))) {
        String endpoint = ServerAddress.normalize(values.getProperty("endpoint", ServerAddress.DEFAULT));
        // First upgrade also resets the legacy hard-coded server's identity and cached data.
        write(context, endpoint, true);
        File[] children = context.getDataDir().listFiles();
        if (children == null) throw new IOException("Cannot enumerate application storage");
        for (File child : children) {
          String name = child.getName();
          if (name.equals("files") || name.equals("cache") || name.equals("code_cache")
              || name.equals("databases") || name.equals("shared_prefs") || name.startsWith("app_"))
            delete(child);
        }
        for (File dir : context.getExternalFilesDirs(null)) if (dir != null) delete(dir);
        for (File dir : context.getExternalCacheDirs()) if (dir != null) delete(dir);
        write(context, endpoint, false);
      }
    } catch (IOException ex) {
      // Do not initialize Parse against a new server with an old token if cleanup fails.
      throw new IllegalStateException("Server reset failed; retry opening Cell411", ex);
    }
  }
  private static void delete(File path) throws IOException {
    if (path.isDirectory() && !Files.isSymbolicLink(path.toPath())) {
      File[] children = path.listFiles();
      if (children == null) throw new IOException("Cannot enumerate " + path);
      for (File child : children) delete(child);
    }
    if (path.exists() && !path.delete()) throw new IOException("Cannot remove " + path);
  }
}
