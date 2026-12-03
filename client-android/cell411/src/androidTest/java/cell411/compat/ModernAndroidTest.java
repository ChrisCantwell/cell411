package cell411.compat;

import static org.junit.Assert.*;
import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.view.View;
import androidx.lifecycle.Lifecycle;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import cell411.streaming.StreamDestination;
import cell411.streaming.StreamDestinationStore;
import cell411.streaming.StreamingActivity;
import com.safearx.cell411.R;
import com.safearx.cell411.ServerSettingsActivity;
import java.lang.reflect.Field;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

/** No account creation, server changes, uploads, notification sends or RTMP connections. */
@RunWith(AndroidJUnit4.class)
public class ModernAndroidTest {
  @org.junit.Before public void recoverOnlyOurInterruptedSyntheticFixture() throws Exception {
    StreamDestinationStore store = StreamDestinationStore.open(ApplicationProvider.getApplicationContext());
    StreamDestination d = store.load();
    if (d != null && "Test preview".equals(d.providerName)
        && "rtmp://127.0.0.1/live".equals(d.ingestUrl) && "synthetic-test".equals(d.streamKey)) store.clear();
  }

  @Test public void manifestTargets37AndKeepsMinimum27() throws Exception {
    Context ctx = ApplicationProvider.getApplicationContext();
    assertEquals(37, ctx.getApplicationInfo().targetSdkVersion);
    assertEquals(27, ctx.getApplicationInfo().minSdkVersion);
    android.content.pm.ServiceInfo service = ctx.getPackageManager().getServiceInfo(
        new android.content.ComponentName(ctx, cell411.logic.LiveQueryService.class), 0);
    assertEquals(android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
        service.getForegroundServiceType());
  }

  @Test public void settingsSurvivesRecreationWithoutSaving() throws Exception {
    try (ActivityScenario<ServerSettingsActivity> scenario = ActivityScenario.launch(ServerSettingsActivity.class)) {
      scenario.onActivity(a -> assertNotNull(a.findViewById(android.R.id.content)));
      scenario.recreate();
      scenario.onActivity(a -> {
        View content = a.findViewById(android.R.id.content);
        assertTrue(content.getHeight() > 0);
        assertTrue(content.getPaddingBottom() >= 0);
      });
      snapshot("server-settings");
    }
  }

  @Test public void insetsDoNotAccumulateOnRedispatch() {
    try (ActivityScenario<ServerSettingsActivity> scenario = ActivityScenario.launch(ServerSettingsActivity.class)) {
      scenario.onActivity(a -> {
        View root = a.findViewById(android.R.id.content);
        androidx.core.view.WindowInsetsCompat insets = new androidx.core.view.WindowInsetsCompat.Builder()
            .setInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars(),
                androidx.core.graphics.Insets.of(5, 30, 5, 40)).build();
        androidx.core.view.ViewCompat.dispatchApplyWindowInsets(root, insets);
        assertEquals(30, root.getPaddingTop()); assertEquals(40, root.getPaddingBottom());
        androidx.core.view.ViewCompat.dispatchApplyWindowInsets(root, insets);
        assertEquals(30, root.getPaddingTop()); assertEquals(40, root.getPaddingBottom());
      });
    }
  }

  @Test public void emptyDestinationDisablesCapture() throws Exception {
    Context ctx = ApplicationProvider.getApplicationContext();
    Assume.assumeTrue("Never replace an existing destination", StreamDestinationStore.open(ctx).load() == null);
    try (ActivityScenario<StreamingActivity> scenario = ActivityScenario.launch(StreamingActivity.class)) {
      scenario.onActivity(a -> {
        assertFalse(a.findViewById(R.id.stream_btn_start).isEnabled());
        assertFalse(a.findViewById(R.id.stream_btn_record).isEnabled());
        android.graphics.Rect bounds = new android.graphics.Rect();
        assertTrue("Disabled controls remain visible", a.findViewById(R.id.stream_btn_start).getGlobalVisibleRect(bounds));
        assertTrue(bounds.height() > 0);
      });
      snapshot("stream-no-destination");
    }
  }

  @Test public void approvedCameraPreviewStopsInBackgroundAndReturnsWithoutBroadcast() throws Exception {
    Context ctx = ApplicationProvider.getApplicationContext();
    Assume.assumeTrue("Requires permissions already approved by the user",
        ctx.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        && ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED);
    StreamDestinationStore store = StreamDestinationStore.open(ctx);
    Assume.assumeTrue("Never replace an existing destination", store.load() == null);
    // Synthetic inert endpoint. Never press Start or Record; no socket is opened.
    store.save(new StreamDestination("Test preview", "rtmp://127.0.0.1/live", "synthetic-test", null, null, null, false));
    try (ActivityScenario<StreamingActivity> scenario = ActivityScenario.launch(StreamingActivity.class)) {
      long end = android.os.SystemClock.uptimeMillis() + 15000;
      java.util.concurrent.atomic.AtomicBoolean ready = new java.util.concurrent.atomic.AtomicBoolean();
      while (!ready.get() && android.os.SystemClock.uptimeMillis() < end) {
        scenario.onActivity(a -> ready.set(bool(a, "mReady")));
        android.os.SystemClock.sleep(100);
      }
      assertTrue("Camera preview prepared", ready.get());
      java.util.concurrent.atomic.AtomicReference<StreamingActivity> current = new java.util.concurrent.atomic.AtomicReference<>();
      scenario.onActivity(current::set);
      scenario.moveToState(Lifecycle.State.CREATED);
      androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().runOnMainSync(() ->
          assertFalse("Capture releases on background", bool(current.get(), "mReady")));
      scenario.moveToState(Lifecycle.State.RESUMED);
      ready.set(false);
      end = android.os.SystemClock.uptimeMillis() + 15000;
      while (!ready.get() && android.os.SystemClock.uptimeMillis() < end) {
        scenario.onActivity(a -> ready.set(bool(a, "mReady")));
        android.os.SystemClock.sleep(100);
      }
      scenario.onActivity(a -> {
        assertTrue("Preview resumes", bool(a, "mReady"));
        try {
          Field f = StreamingActivity.class.getDeclaredField("mCamera"); f.setAccessible(true);
          com.pedro.library.rtmp.RtmpCamera1 camera = (com.pedro.library.rtmp.RtmpCamera1) f.get(a);
          assertFalse("No broadcast started", camera.isStreaming());
          assertFalse("No recording started", camera.isRecording());
        } catch (Exception e) { throw new AssertionError(e); }
      });
    } finally { store.clear(); }
  }

  private static void snapshot(String name) throws Exception {
    if (!"true".equals(androidx.test.platform.app.InstrumentationRegistry.getArguments().getString("captureProof"))) return;
    android.app.Instrumentation instrumentation = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation();
    instrumentation.waitForIdleSync();
    instrumentation.getUiAutomation().waitForIdle(500, 5000);
    android.graphics.Bitmap bitmap = instrumentation.getUiAutomation().takeScreenshot();
    assertNotNull("Screenshot available", bitmap);
    Context ctx = ApplicationProvider.getApplicationContext();
    java.io.File dir = ctx.getExternalFilesDir("modernization-proof");
    assertNotNull(dir); assertTrue(dir.isDirectory() || dir.mkdirs());
    try (java.io.FileOutputStream out = new java.io.FileOutputStream(new java.io.File(dir, name + ".png"))) {
      assertTrue(bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out));
    } finally { bitmap.recycle(); }
  }

  private static boolean bool(Object object, String name) {
    try { Field f = object.getClass().getDeclaredField(name); f.setAccessible(true); return f.getBoolean(object); }
    catch (Exception e) { throw new AssertionError(e); }
  }
}
