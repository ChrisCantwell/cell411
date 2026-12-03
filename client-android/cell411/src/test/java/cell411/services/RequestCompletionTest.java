package cell411.services;
import static org.junit.Assert.*;
import cell411.enums.RequestType;
import java.util.*;
import org.junit.Test;
public class RequestCompletionTest {
  @Test public void acceptedFriendPrunesThenReloadsBeforeCompletion() {
    List<String> calls = new ArrayList<>();
    assertEquals(RequestCompletion.Outcome.COMMITTED,
      RequestCompletion.reconcile(RequestType.FriendApprove,true,()->calls.add("remove"),()->calls.add("graph")));
    assertEquals(Arrays.asList("remove","graph"),calls);
  }
  @Test public void rejectedServerResultDoesNotTouchListsOrReadGraph() {
    assertEquals(RequestCompletion.Outcome.FAILED,RequestCompletion.reconcile(RequestType.FriendApprove,false,
      ()->{throw new AssertionError("removed on failure");},()->{throw new AssertionError("reloaded on failure");}));
  }
  @Test public void committedWriteWithReadFailureDoesNotInviteDuplicateAcceptance() {
    List<String> calls = new ArrayList<>();
    assertEquals(RequestCompletion.Outcome.COMMITTED_REFRESH_PENDING,
      RequestCompletion.reconcile(RequestType.FriendApprove,true,()->calls.add("remove"),()->{throw new IllegalStateException("offline");}));
    assertEquals(Collections.singletonList("remove"),calls);
  }
  @Test public void resendAndNewRequestReloadWithoutClosingAnOpenRequest() {
    for(RequestType type:new RequestType[]{RequestType.FriendResend,RequestType.CellJoinResend,RequestType.FriendRequest,RequestType.CellJoinRequest}) {
      List<String> calls=new ArrayList<>();
      assertEquals(RequestCompletion.Outcome.COMMITTED,RequestCompletion.reconcile(type,true,
        ()->{throw new AssertionError("closed open request");},()->calls.add("graph")));
      assertEquals(Collections.singletonList("graph"),calls);
    }
  }
  @Test public void localObserverFailureDoesNotTurnCommittedWriteIntoFailedAcceptance() {
    assertEquals(RequestCompletion.Outcome.COMMITTED_REFRESH_PENDING,
      RequestCompletion.reconcile(RequestType.FriendApprove,true,
        ()->{throw new IllegalStateException("view was destroyed");},()->{}));
  }
  @Test public void allTerminalFriendAndCellActionsPrune() {
    for(RequestType type:new RequestType[]{RequestType.FriendApprove,RequestType.FriendReject,RequestType.FriendCancel,RequestType.CellJoinApprove,RequestType.CellJoinReject,RequestType.CellJoinCancel}) assertTrue(type.name(),RequestCompletion.closesRequest(type));
  }
}
