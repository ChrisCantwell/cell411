package cell411.ui.alert;

import static org.junit.Assert.*;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.util.Base64;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.io.File;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Local synthetic photos only: no account changes, network uploads, or alert sends. */
@RunWith(AndroidJUnit4.class)
public class AlertPhotoTest {
  @Test public void draftIsBoundedJpegAndSurvivesPathRestoration() throws Exception {
    Context context = ApplicationProvider.getApplicationContext();
    Bitmap source = Bitmap.createBitmap(1600,800,Bitmap.Config.ARGB_8888);
    source.eraseColor(Color.RED);
    String path = null;
    try {
      path = AlertPhotoDraft.write(context.getCacheDir(),source);
      byte[] bytes = Base64.decode(AlertPhotoDraft.imageData(path),Base64.DEFAULT);
      assertEquals(255,bytes[0]&255); assertEquals(216,bytes[1]&255);
      Bitmap restored=BitmapFactory.decodeByteArray(bytes,0,bytes.length);
      assertEquals(1280,restored.getWidth()); assertEquals(640,restored.getHeight());
      assertTrue(Color.red(restored.getPixel(100,100))>220);
      assertNotNull(AlertPhotoDraft.preview(path));
      AlertPhotoDraft.remove(path);
      assertFalse(new File(path).exists());
      try { AlertPhotoDraft.imageData(path); fail("missing draft accepted"); } catch (IllegalStateException expected) { }
    } finally {source.recycle();AlertPhotoDraft.remove(path);}
  }
  @Test public void noPhotoRemainsOptional() throws Exception {
    assertNull(AlertPhotoDraft.imageData(null)); assertNull(AlertPhotoDraft.preview(null));
    AlertPhotoDraft.remove(null);
  }
  @Test public void mapHasNoDeadPhotoControl() {
    Context context = ApplicationProvider.getApplicationContext();
    assertEquals(0,context.getResources().getIdentifier("img_upload_photos","id",context.getPackageName()));
  }
}
