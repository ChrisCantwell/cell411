package cell411.utils.push;

import cell411.utils.push.PushDedup;
import org.junit.Test;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

/** Deterministic tests for cross-handler notification dedup. */
public class PushDedupTest
{
  @Test
  public void claimsOncePerKeyWithinTtl()
  {
    PushDedup dedup = new PushDedup(60_000, 256);
    assertTrue(dedup.shouldNotifyAt("Alert:a", 1000));
    assertFalse(dedup.shouldNotifyAt("Alert:a", 1001));
    assertFalse(dedup.shouldNotifyAt("Alert:a", 60999));
    // Exactly ttl later the claim has aged out.
    assertTrue(dedup.shouldNotifyAt("Alert:a", 61000));
  }

  @Test
  public void independentKeysDoNotInterfere()
  {
    PushDedup dedup = new PushDedup(60_000, 256);
    assertTrue(dedup.shouldNotifyAt("Alert:a", 0));
    assertTrue(dedup.shouldNotifyAt("Alert:b", 0));
    assertTrue(dedup.shouldNotifyAt("Request:a", 0));
    assertFalse(dedup.shouldNotifyAt("Alert:a", 1));
  }

  @Test
  public void nullOrEmptyKeysAlwaysNotify()
  {
    PushDedup dedup = new PushDedup(60_000, 256);
    assertTrue(dedup.shouldNotify(null));
    assertTrue(dedup.shouldNotify(""));
    assertTrue(dedup.shouldNotifyAt(null, 0));
    assertTrue(dedup.shouldNotifyAt(null, 0));
  }

  @Test
  public void crossHandlerClaimSuppressesSecondHandler()
  {
    PushDedup dedup = new PushDedup(60_000, 256);
    String key = "obj:" + "ChatMsg:xyz";
    // Push handler arrives first...
    assertTrue(dedup.shouldNotify(key));
    // ...LiveQuery handler for the same object is suppressed.
    assertFalse(dedup.shouldNotify(key));
  }

  @Test
  public void maxEntriesEvictsOnlyExpiredClaims()
  {
    PushDedup dedup = new PushDedup(10_000, 2);
    assertTrue(dedup.shouldNotifyAt("a", 0));
    assertTrue(dedup.shouldNotifyAt("b", 0));
    // "a" is unexpired; evicting the third key must not drop a live claim.
    assertTrue(dedup.shouldNotifyAt("c", 1));
    assertFalse(dedup.shouldNotifyAt("a", 2));
    // "a" now unexpired-free; it can claim again after TTL.
    assertTrue(dedup.shouldNotifyAt("a", 10_001));
  }
}
