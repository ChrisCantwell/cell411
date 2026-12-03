package cell411.ui.base;

import static org.junit.Assert.*;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import cell411.ui.MainFragment;
import cell411.ui.alert.AlertIssuingFragment;
import cell411.ui.alert.AlertCreateFragment;
import cell411.ui.ip.PicPrefs;
import cell411.ui.ip.ImagePickerContract;
import cell411.enums.ProblemType;
import com.safearx.cell411.Cell411Activity;
import com.safearx.cell411.Cell411;
import com.safearx.cell411.R;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.Before;
import org.junit.runner.RunWith;

/** Never clicks Send or calls cloud APIs. Exercises Activity recreation using local draft state. */
@RunWith(AndroidJUnit4.class)
public class ResumeRecoveryTest {
  @Before public void startThroughLauncher() throws Exception {
    android.content.Context context=ApplicationProvider.getApplicationContext();
    android.content.Intent intent=new android.content.Intent(context,com.safearx.cell411.LoginActivity.class);
    intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
    context.startActivity(intent);
    long deadline=android.os.SystemClock.uptimeMillis()+20000;
    while((!com.parse.Parse.isInitialized() || com.parse.Parse.getCurrentUser()==null) && android.os.SystemClock.uptimeMillis()<deadline) android.os.SystemClock.sleep(100);
    assertNotNull("Existing signed-in account restores before opening main",com.parse.Parse.getCurrentUser());
  }

  @Test public void recreatedComposerKeepsNotePhotoAndWheelCanOpenAnotherAlert() throws Exception {
    try(ActivityScenario<Cell411Activity> scenario=ActivityScenario.launch(Cell411Activity.class)) {
      AtomicReference<String> path=new AtomicReference<>();
      scenario.onActivity(activity -> {
        FragmentFrame frame=activity.getFragmentFrame();
        while(frame.getDepth()>1) frame.pop();
        MainFragment main=(MainFragment)frame.peek();
        main.selectFragment(AlertCreateFragment.class);
        FragmentFactory factory=FragmentFactory.fromClass(AlertIssuingFragment.class);
        factory.setProblemType(ProblemType.General); activity.push(factory);
        AlertIssuingFragment composer=(AlertIssuingFragment)frame.peek();
        ((android.widget.EditText)composer.getView().findViewById(R.id.et_additional_note)).setText("local recreation proof");
        try {
          Bitmap bitmap=Bitmap.createBitmap(64,40,Bitmap.Config.ARGB_8888);bitmap.eraseColor(Color.GREEN);
          Class<?> codec=Class.forName("cell411.ui.alert.AlertPhotoDraft");Method write=codec.getDeclaredMethod("write",java.io.File.class,Bitmap.class);write.setAccessible(true);
          path.set((String)write.invoke(null,activity.getCacheDir(),bitmap)); bitmap.recycle();
          Field field=AlertIssuingFragment.class.getDeclaredField("mPhotoPath");field.setAccessible(true);field.set(composer,path.get());
          Method refresh=AlertIssuingFragment.class.getDeclaredMethod("refreshPhoto");refresh.setAccessible(true);refresh.invoke(composer);
        } catch(Exception e) {throw new AssertionError(e);}
      });
      scenario.recreate();
      scenario.onActivity(activity -> {
        FragmentFrame frame=activity.getFragmentFrame();
        assertEquals(2,frame.getDepth());
        assertTrue(frame.peek() instanceof AlertIssuingFragment);
        AlertIssuingFragment composer=(AlertIssuingFragment)frame.peek();
        assertEquals("local recreation proof",((android.widget.EditText)composer.getView().findViewById(R.id.et_additional_note)).getText().toString());
        try {
          Field f=AlertIssuingFragment.class.getDeclaredField("mPhotoPath");f.setAccessible(true);assertEquals(path.get(),f.get(composer));
        } catch(Exception e){throw new AssertionError(e);}
        frame.pop();
        MainFragment main=(MainFragment)frame.peek();main.selectFragment(AlertCreateFragment.class);
        AlertCreateFragment map=(AlertCreateFragment)main.getChildFragmentManager().getFragments().stream().filter(f->f instanceof AlertCreateFragment && f.isAdded()).findFirst().get();
        map.onOpaqueAreaClicked(map.getView().findViewById(R.id.img_general),"General");
        assertEquals(2,frame.getDepth());assertTrue(frame.peek() instanceof AlertIssuingFragment);
        frame.pop();
      });
      scenario.recreate();
      scenario.onActivity(activity -> {
        FragmentFrame frame=activity.getFragmentFrame();assertEquals(1,frame.getDepth());
        MainFragment main=(MainFragment)frame.peek();main.selectFragment(AlertCreateFragment.class);
        AlertCreateFragment map=(AlertCreateFragment)main.getChildFragmentManager().getFragments().stream().filter(f->f instanceof AlertCreateFragment && f.isAdded()).findFirst().get();
        map.onOpaqueAreaClicked(map.getView().findViewById(R.id.img_medical),"Medical");
        assertEquals(2,frame.getDepth());frame.pop();
      });
      if(path.get()!=null)new java.io.File(path.get()).delete();
    }
  }

  @Test public void refreshedLocationCanBeUsedWithoutSending() throws Exception {
    try(ActivityScenario<Cell411Activity> scenario=ActivityScenario.launch(Cell411Activity.class)) {
      scenario.onActivity(activity -> {Cell411.req().getLocationService().loadLocation();});
      // Poll the same foreground refresh used on resume; never expose coordinates.
      long deadline=android.os.SystemClock.uptimeMillis()+22000;
      while(Cell411.req().getLocationService().locationAge()>300000 && android.os.SystemClock.uptimeMillis()<deadline) {
        Cell411.req().getLocationService().loadLocation();android.os.SystemClock.sleep(250);
      }
      assertTrue("Device provides a fresh location",Cell411.req().getLocationService().locationAge()<=300000);
    }
  }
  /** Operational recovery only; skipped unless an exact private cache draft is supplied. */
  @Test public void recoverExistingUnsentPhoto() throws Exception {
    String path=androidx.test.platform.app.InstrumentationRegistry.getArguments().getString("restoreDraft");
    org.junit.Assume.assumeTrue(path!=null);
    android.content.Context context=ApplicationProvider.getApplicationContext();
    java.io.File file=new java.io.File(path).getCanonicalFile();
    assertEquals(context.getCacheDir().getCanonicalFile(),file.getParentFile());
    assertTrue(file.isFile() && file.getName().startsWith("alert-photo-"));
    String owner=com.parse.Parse.getCurrentUser().getObjectId();
    context.getSharedPreferences("alert-draft-"+owner,0).edit()
      .putString("type","General").putString("requestId",java.util.UUID.randomUUID().toString())
      .putString("photo",file.getAbsolutePath()).putString("note","").commit();
    try(ActivityScenario<Cell411Activity> scenario=ActivityScenario.launch(Cell411Activity.class)) {
      scenario.onActivity(activity->{
        FragmentFactory factory=FragmentFactory.fromClass(AlertIssuingFragment.class);
        factory.setProblemType(ProblemType.General);activity.push(factory);
        try {
          Field field=AlertIssuingFragment.class.getDeclaredField("mPhotoPath");field.setAccessible(true);
          assertEquals(file.getAbsolutePath(),field.get(activity.getFragmentFrame().peek()));
        }catch(Exception error){throw new AssertionError(error);}
      });
    }
  }

}
