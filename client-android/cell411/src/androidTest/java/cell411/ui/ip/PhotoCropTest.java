package cell411.ui.ip;

import static org.junit.Assert.*;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.net.Uri;
import android.os.SystemClock;
import android.view.View;
import android.widget.Button;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import com.canhub.cropper.CropImageView;
import com.safearx.cell411.R;
import java.io.File;
import java.io.FileOutputStream;
import java.lang.reflect.Method;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Uses synthetic local images and intercepts the picker result: never uploads to an account. */
@RunWith(AndroidJUnit4.class)
public class PhotoCropTest {
  private ActivityScenario<ImagePickerActivity> open(boolean avatar) throws Exception {
    Context context = ApplicationProvider.getApplicationContext();
    File file = new File(context.getCacheDir(), "crop-test-source.jpg");
    Bitmap bitmap = Bitmap.createBitmap(800, 400, Bitmap.Config.ARGB_8888);
    Canvas canvas = new Canvas(bitmap);
    canvas.drawColor(Color.BLUE);
    Paint paint = new Paint(); paint.setColor(Color.RED);
    canvas.drawRect(0, 0, 300, 400, paint);
    try (FileOutputStream stream = new FileOutputStream(file)) {
      bitmap.compress(Bitmap.CompressFormat.JPEG, 95, stream);
    }
    bitmap.recycle();
    Intent intent = new Intent(context, ImagePickerActivity.class);
    new PicPrefs(avatar ? "avatar" : "chat", "image/*").addToIntent(intent);
    ActivityScenario<ImagePickerActivity> scenario = ActivityScenario.launchActivityForResult(intent);
    scenario.onActivity(activity -> {
      try {
        Method show = ImagePickerActivity.class.getDeclaredMethod("showCrop", Uri.class);
        show.setAccessible(true);
        show.invoke(activity, Uri.fromFile(file));
      } catch (Exception error) { throw new AssertionError(error); }
    });
    awaitReady(scenario);
    return scenario;
  }

  private void awaitReady(ActivityScenario<ImagePickerActivity> scenario) {
    long deadline = SystemClock.uptimeMillis() + 15000;
    AtomicBoolean ready = new AtomicBoolean();
    while (!ready.get() && SystemClock.uptimeMillis() < deadline) {
      scenario.onActivity(a -> ready.set(a.findViewById(R.id.photo_use_crop).isEnabled()));
      if (!ready.get()) SystemClock.sleep(50);
    }
    assertTrue("Photo editor becomes ready", ready.get());
  }

  private Bitmap finish(ActivityScenario<ImagePickerActivity> scenario, int button) {
    scenario.onActivity(a -> a.findViewById(button).performClick());
    android.app.Instrumentation.ActivityResult result = scenario.getResult();
    assertEquals(Activity.RESULT_OK, result.getResultCode());
    PicPrefs prefs = ImagePickerContract.claimPicPref(result.getResultData().getIntExtra("index", -1));
    assertNotNull(prefs.mBitmap);
    return prefs.mBitmap;
  }

  @Test public void selectedCropChangesPixelsAndDimensions() throws Exception {
    try (ActivityScenario<ImagePickerActivity> scenario = open(false)) {
      scenario.onActivity(a -> {
        CropImageView view = a.findViewById(R.id.photo_crop_view);
        view.setCropRect(new Rect(0, 0, 200, 400));
      });
      Bitmap result = finish(scenario, R.id.photo_use_crop);
      assertEquals(200, result.getWidth(), 3);
      assertEquals(400, result.getHeight(), 3);
      assertTrue("Selected red area, not the blue center", Color.red(result.getPixel(result.getWidth()/2,result.getHeight()/2)) > 200);
    }
  }

  @Test public void skipKeepsWholeChatImage() throws Exception {
    try (ActivityScenario<ImagePickerActivity> scenario = open(false)) {
      Bitmap result = finish(scenario, R.id.photo_skip_crop);
      assertEquals(800, result.getWidth());
      assertEquals(400, result.getHeight());
    }
  }

  @Test public void avatarStaysSquareAndCapped() throws Exception {
    try (ActivityScenario<ImagePickerActivity> scenario = open(true)) {
      Bitmap result = finish(scenario, R.id.photo_use_crop);
      assertEquals(result.getWidth(), result.getHeight());
      assertTrue(result.getWidth() <= 512);
    }
  }

  @Test public void skipAvatarUsesCenteredSquare() throws Exception {
    try (ActivityScenario<ImagePickerActivity> scenario = open(true)) {
      Bitmap result = finish(scenario, R.id.photo_skip_crop);
      assertEquals(400, result.getWidth());
      assertEquals(400, result.getHeight());
      assertTrue(Color.blue(result.getPixel(200, 200)) > 200);
    }
  }

  @Test public void rotateAndRecreateKeepEditorUsable() throws Exception {
    try (ActivityScenario<ImagePickerActivity> scenario = open(false)) {
      scenario.onActivity(a -> a.findViewById(R.id.photo_rotate).performClick());
      scenario.recreate();
      awaitReady(scenario);
      Bitmap result = finish(scenario, R.id.photo_skip_crop);
      assertEquals(400, result.getWidth());
      assertEquals(800, result.getHeight());
    }
  }

  @Test public void cancelReturnsToPickerWithoutDeliveringImage() throws Exception {
    try (ActivityScenario<ImagePickerActivity> scenario = open(true)) {
      scenario.onActivity(a -> {
        a.findViewById(R.id.photo_cancel_crop).performClick();
        assertEquals(View.GONE, a.findViewById(R.id.photo_crop_panel).getVisibility());
        assertEquals(View.VISIBLE, a.findViewById(R.id.photo_source_panel).getVisibility());
        a.getOnBackPressedDispatcher().onBackPressed();
      });
      assertEquals(Activity.RESULT_CANCELED, scenario.getResult().getResultCode());
    }
  }
}
