package cell411.streaming;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Media the app itself created on this device: photos captured through the
 * in-app camera flow (Pictures/cell411) and videos recorded while streaming
 * (Movies/cell411).
 *
 * <p>Storage is app-private external on purpose: writing to the shared gallery
 * would hand sensitive incident photos and videos to gallery apps and cloud
 * auto-backup. But app-private storage is invisible to the user, so the Media
 * screen is the window onto it: everything here is listed, viewable,
 * shareable and deletable. The app never expires or deletes these files; only
 * the user does.
 *
 * <p>This store manages ONLY local files this app created. Cell411 hosts no
 * video and deletes nothing remotely; server-side photo copies expire on the
 * documented retention (see docs/local-media.md).
 */
public final class LocalMediaStore {
  public static final String DIR_NAME = "cell411";

  public enum Kind {
    PHOTO,
    VIDEO
  }

  public static final class Item {
    public final File file;
    public final Kind kind;
    public final long bytes;
    public final long modified;

    Item(File file, Kind kind, long bytes, long modified) {
      this.file = file;
      this.kind = kind;
      this.bytes = bytes;
      this.modified = modified;
    }
  }

  private LocalMediaStore() {
  }

  public static File directory(File baseDir) {
    return new File(baseDir, DIR_NAME);
  }

  public static Kind kindOf(File file) {
    return isVideoName(file.getName()) ? Kind.VIDEO : Kind.PHOTO;
  }

  static boolean isMedia(File file) {
    String name = file.getName().toLowerCase(Locale.US);
    return isVideoName(name) || name.endsWith(".jpg") || name.endsWith(".jpeg")
        || name.endsWith(".png") || name.endsWith(".webp");
  }

  private static boolean isVideoName(String name) {
    String lower = name.toLowerCase(Locale.US);
    return lower.endsWith(".mp4") || lower.endsWith(".3gp") || lower.endsWith(".mkv");
  }

  /** Combined photos + recordings, newest first. */
  public static List<Item> list(File picturesDir, File moviesDir) {
    List<Item> out = new ArrayList<>();
    collect(out, directory(picturesDir));
    collect(out, directory(moviesDir));
    out.sort((a, b) -> Long.compare(b.modified, a.modified));
    return out;
  }

  private static void collect(List<Item> out, File dir) {
    if (dir == null || !dir.isDirectory()) {
      return;
    }
    File[] files = dir.listFiles(LocalMediaStore::isMedia);
    if (files == null) {
      return;
    }
    for (File f : files) {
      out.add(new Item(f, kindOf(f), f.length(), f.lastModified()));
    }
  }

  /** A fresh destination file for a new capture, e.g. photo-1700000000000.jpg. */
  public static File newCaptureFile(File picturesDir, String prefix, String ext) {
    File dir = directory(picturesDir);
    //noinspection ResultOfMethodCallIgnored
    dir.mkdirs();
    return new File(dir, prefix + "-" + System.currentTimeMillis() + "." + ext);
  }

  public static void persistCopy(File src, File dest) throws IOException {
    try (FileInputStream in = new FileInputStream(src);
         FileOutputStream out = new FileOutputStream(dest)) {
      byte[] buf = new byte[8192];
      int n;
      while ((n = in.read(buf)) > 0) {
        out.write(buf, 0, n);
      }
    }
  }

  public static long totalBytes(List<Item> items) {
    long total = 0;
    for (Item item : items) {
      total += item.bytes;
    }
    return total;
  }

  public static String humanSize(long bytes) {
    if (bytes < 1024) {
      return bytes + " B";
    }
    double kb = bytes / 1024.0;
    if (kb < 1024) {
      return String.format(Locale.US, "%.1f KB", kb);
    }
    double mb = kb / 1024.0;
    if (mb < 1024) {
      return String.format(Locale.US, "%.1f MB", mb);
    }
    return String.format(Locale.US, "%.2f GB", mb / 1024.0);
  }

  public static boolean deleteQuietly(File file) {
    return file != null && file.isFile() && file.delete();
  }
}
