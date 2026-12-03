package cell411.ui.friend;

import static org.junit.Assert.assertEquals;
import android.location.Location;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import cell411.services.DeviceLocationService;
import java.lang.reflect.Method;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Duplicate cached fixes must not recursively notify map observers. */
@RunWith(AndroidJUnit4.class)
public class LocationFixDeduplicationTest {
 @Test public void duplicateAndOlderFixesDoNotNotifyAgain() throws Exception {
  DeviceLocationService service = new DeviceLocationService();
  java.lang.reflect.Field field = DeviceLocationService.class.getDeclaredField("fixes");
  field.setAccessible(true);
  @SuppressWarnings("unchecked")
  cell411.utils.collect.ObservableValueRW<Location> fixes =
      (cell411.utils.collect.ObservableValueRW<Location>) field.get(service);
  AtomicInteger notifications = new AtomicInteger();
  fixes.addObserver((value, oldValue) -> notifications.incrementAndGet());
  Method accept = DeviceLocationService.class.getDeclaredMethod("accept", Location.class);
  accept.setAccessible(true);
  Location first = new Location("fixture"); first.setElapsedRealtimeNanos(1000L);
  accept.invoke(service, first);
  int afterFirst = notifications.get();
  accept.invoke(service, first);
  Location duplicate = new Location(first); accept.invoke(service, duplicate);
  Location older = new Location(first); older.setElapsedRealtimeNanos(999L); accept.invoke(service, older);
  assertEquals(afterFirst, notifications.get());
  Location newer = new Location(first); newer.setElapsedRealtimeNanos(1001L); accept.invoke(service, newer);
  assertEquals(afterFirst + 1, notifications.get());
 }
}
