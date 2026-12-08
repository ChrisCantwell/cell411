package cell411.ui.ride;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.HashMap;

/** JVM tests for the cloud result mapping (soft-fails and thrown errors). */
public class RideCloudResultTest
{
  @Test
  public void successBodyMapsToOk()
  {
    HashMap<String, Object> data = new HashMap<>();
    data.put("success", true);
    data.put("count", 3);
    RideCloud.Result result = RideCloud.Result.of(data);
    assertTrue(result.success);
    assertNull(result.message);
  }

  @Test
  public void softFailCarriesTheServerMessage()
  {
    HashMap<String, Object> data = new HashMap<>();
    data.put("success", false);
    data.put("message", "no driver available in range");
    RideCloud.Result result = RideCloud.Result.of(data);
    assertFalse(result.success);
    assertEquals("no driver available in range", result.message);
  }

  @Test
  public void errorKeySurfacesLikeAMessage()
  {
    HashMap<String, Object> data = new HashMap<>();
    data.put("error", "bad input");
    RideCloud.Result result = RideCloud.Result.of(data);
    assertFalse(result.success);
    assertEquals("bad input", result.message);
  }

  @Test
  public void nullBodyIsAFailureWithNoMessage()
  {
    RideCloud.Result result = RideCloud.Result.of(null);
    assertFalse(result.success);
    assertNull(result.message);
  }

  @Test
  public void thrownFailuresKeepTheirMessage()
  {
    assertEquals("only a pending request can be cancelled",
      RideCloud.Result.failure(
        new IllegalStateException("only a pending request can be cancelled"))
        .message);
    assertNull(RideCloud.Result.failure(null).message);
    assertNull(RideCloud.Result.failure(new RuntimeException()).message);
    assertNull(RideCloud.Result.failure(new RuntimeException("  ")).message);
  }

  @Test
  public void messageOrSuppliesTheCallerFallback()
  {
    HashMap<String, Object> data = new HashMap<>();
    data.put("success", false);
    data.put("message", "this offer is already resolved");
    assertEquals("this offer is already resolved",
      RideCloud.Result.of(data).messageOr("fallback"));
    assertEquals("fallback",
      RideCloud.Result.of(null).messageOr("fallback"));
  }
}
