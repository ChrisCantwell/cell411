package com.safearx.cell411;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LiveActivityPolicyTest
{
  @Test
  public void liveActivityIsUsable()
  {
    assertTrue(LiveActivityPolicy.isUsableTarget(true, false, false));
  }

  /**
   * The observed defect: after logout hands off to LoginActivity, the
   * selector still holds the finishing Cell411Activity and pushed the
   * login form into its dead frame. A finishing activity must be
   * rejected even when it is the cached reference.
   */
  @Test
  public void finishingCachedActivityIsNotUsable()
  {
    assertFalse(LiveActivityPolicy.isUsableTarget(true, true, false));
  }

  @Test
  public void destroyedActivityIsNotUsable()
  {
    assertFalse(LiveActivityPolicy.isUsableTarget(true, false, true));
  }

  @Test
  public void absentActivityIsNotUsable()
  {
    assertFalse(LiveActivityPolicy.isUsableTarget(false, false, false));
  }

  @Test
  public void finishingAndDestroyedIsNotUsable()
  {
    assertFalse(LiveActivityPolicy.isUsableTarget(true, true, true));
  }
}
