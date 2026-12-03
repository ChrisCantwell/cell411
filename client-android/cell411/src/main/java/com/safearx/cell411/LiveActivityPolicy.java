package com.safearx.cell411;

/**
 * Pure policy for choosing an activity as a fragment-push target. A
 * FragmentSelector pass can outlive the activity it started on: logout
 * finishes Cell411Activity and starts LoginActivity mid-pass. A cached
 * reference to the finishing activity must never be used for pushes, or
 * the pushed form is attached to a dead activity's frame and becomes
 * invisible (the new activity keeps showing its startup screen).
 */
public final class LiveActivityPolicy
{
  private LiveActivityPolicy()
  {
  }

  /** True only for an activity that can still show a pushed fragment. */
  public static boolean isUsableTarget(boolean present, boolean finishing,
                                       boolean destroyed)
  {
    return present && !finishing && !destroyed;
  }
}
