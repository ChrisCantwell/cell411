package cell411.services;

import org.junit.After;
import org.junit.Test;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

/**
 * Regression cover for the crash observed on device: a main-thread location
 * fix used to call user.save() inline, and Parse networking on the main
 * thread throws (ParseException "On Main Thread"), killing the app as soon
 * as the first GPS fix arrived. Saves must always be deferred to a pool.
 */
public class LocationSaveDispatcherTest {

  @After
  public void resetExecutor() {
    LocationSaveDispatcher.setExecutor(null);
  }

  @Test
  public void saveIsDeferredNotInline() {
    final AtomicReference<Runnable> captured = new AtomicReference<>();
    LocationSaveDispatcher.setExecutor(captured::set);

    final AtomicBoolean saved = new AtomicBoolean(false);
    LocationSaveDispatcher.dispatch(() -> saved.set(true));

    assertFalse("regression: the save ran inline on the caller thread",
      saved.get());
    assertNotNull("the save must be handed to the executor", captured.get());

    captured.get().run();
    assertTrue("the deferred save must execute when the pool runs it",
      saved.get());
  }

  @Test
  public void saveFailuresAreSwallowedAndDoNotBreakLaterSaves() {
    LocationSaveDispatcher.setExecutor(Runnable::run);
    // Must not propagate to the caller.
    LocationSaveDispatcher.dispatch(() -> {
      throw new Exception("simulated network failure");
    });

    final AtomicBoolean saved = new AtomicBoolean(false);
    LocationSaveDispatcher.dispatch(() -> saved.set(true));
    assertTrue("a failed save must not break subsequent saves", saved.get());
  }
}
