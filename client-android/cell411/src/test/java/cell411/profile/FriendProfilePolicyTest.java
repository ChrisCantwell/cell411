package cell411.profile;
import static org.junit.Assert.*;
import org.junit.Test;
public class FriendProfilePolicyTest {
  @Test public void friendCanOpenComposer() { assertTrue(FriendProfilePolicy.canMessage("me","friend",true,false)); }
  @Test public void strangerCannotOpenComposer() { assertFalse(FriendProfilePolicy.canMessage("me","other",false,false)); }
  @Test public void blockOverridesFriendship() { assertFalse(FriendProfilePolicy.canMessage("me","friend",true,true)); }
  @Test public void selfAndMissingIdentityCannotMessage() {
    assertFalse(FriendProfilePolicy.canMessage("me","me",true,false));
    assertFalse(FriendProfilePolicy.canMessage(null,"friend",true,false));
    assertFalse(FriendProfilePolicy.canMessage("me","",true,false));
  }
}
