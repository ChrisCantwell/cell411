package cell411.profile;

/** UI gate only; the existing chat Cloud function remains the authorization authority. */
public final class FriendProfilePolicy {
  private FriendProfilePolicy() {}
  public static boolean canMessage(String currentId, String otherId, boolean friend, boolean blocked) {
    return currentId != null && !currentId.isEmpty() && otherId != null && !otherId.isEmpty()
        && !currentId.equals(otherId) && friend && !blocked;
  }
}
