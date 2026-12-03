package cell411.ui.alert;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import cell411.utils.ImageUtils;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.file.Files;

/** Private cache only; the bounded JPEG is sent inline under the Alert ACL. */
final class AlertPhotoDraft {
  private AlertPhotoDraft() {}
  static String write(File directory, Bitmap bitmap) throws Exception {
    byte[] jpeg = ImageUtils.jpegBytes(ImageUtils.limitEdge(bitmap, 1280), 80);
    if (jpeg == null || jpeg.length == 0 || jpeg.length > 2 * 1024 * 1024)
      throw new IllegalStateException("Could not prepare that photo.");
    File file = File.createTempFile("alert-photo-", ".jpg", directory);
    try (FileOutputStream stream = new FileOutputStream(file)) { stream.write(jpeg); }
    return file.getAbsolutePath();
  }
  static String imageData(String path) throws Exception {
    if (path == null) return null;
    File file = new File(path);
    if (!file.isFile() || file.length() == 0 || file.length() > 2 * 1024 * 1024)
      throw new IllegalStateException("The selected photo is unavailable. Select it again.");
    return Base64.encodeToString(Files.readAllBytes(file.toPath()), Base64.NO_WRAP);
  }
  static Bitmap preview(String path) { return path == null ? null : BitmapFactory.decodeFile(path); }
  static void remove(String path) { if (path != null) new File(path).delete(); }
}
