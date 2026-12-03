package cell411.services;

import cell411.enums.RequestType;

/** Separates a committed server mutation from a subsequent read/cache failure. */
public final class RequestCompletion {
  public enum Outcome { FAILED, COMMITTED, COMMITTED_REFRESH_PENDING }
  private RequestCompletion() {}

  public static boolean closesRequest(RequestType type) {
    switch (type) {
      case FriendApprove: case FriendReject: case FriendCancel:
      case CellJoinApprove: case CellJoinReject: case CellJoinCancel: return true;
      default: return false;
    }
  }

  public static Outcome reconcile(RequestType type, boolean serverAccepted,
      Runnable removeResolvedRequest, Runnable reloadAuthoritativeGraph) {
    if (!serverAccepted) return Outcome.FAILED;
    try {
      if (closesRequest(type)) removeResolvedRequest.run();
      reloadAuthoritativeGraph.run();
      return Outcome.COMMITTED;
    } catch (RuntimeException unavailable) {
      // The write already succeeded. Never report this as a failed acceptance
      // or invite the user to submit the same committed mutation again.
      return Outcome.COMMITTED_REFRESH_PENDING;
    }
  }
}
