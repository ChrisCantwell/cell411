package cell411.ui.map;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import cell411.imgstore.ImageStore;
import cell411.utils.collect.ValueObserver;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Local lifecycle fixtures; no alerts, relationships or chat writes. */
@RunWith(AndroidJUnit4.class)
public class IdleResumeRegressionTest {
  @Test public void detachedPatrolLocationCallbackIsHarmless() throws Exception {
    MapBrowseFragment fragment = new MapBrowseFragment();
    Field patrol = MapBrowseFragment.class.getDeclaredField("mPatrolOn");
    patrol.setAccessible(true);
    patrol.setBoolean(fragment, true);
    Field observer = MapBrowseFragment.class.getDeclaredField("mFixObserver");
    observer.setAccessible(true);
    @SuppressWarnings("unchecked")
    ValueObserver<android.location.Location> callback =
      (ValueObserver<android.location.Location>) observer.get(fragment);
    Method draw = MapBrowseFragment.class.getDeclaredMethod("drawPatrolRing");
    draw.setAccessible(true);
    InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
      if (callback != null) {
        callback.onChange(new android.location.Location("fixture"), null);
      }
      try { draw.invoke(fragment); }
      catch (Exception e) { throw new AssertionError(e); }
    });
    InstrumentationRegistry.getInstrumentation().waitForIdleSync();
  }

  @Test public void imageServiceConstructionDoesNotInitializeCacheOrBlockBinder()
      throws Exception {
    Field data = ImageStore.class.getDeclaredField("mData");
    data.setAccessible(true);
    InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
      ImageStore store = new ImageStore();
      try { assertNull(data.get(store)); }
      catch (Exception e) { throw new AssertionError(e); }
      assertNotNull(store.onBind(null));
    });
  }
}
