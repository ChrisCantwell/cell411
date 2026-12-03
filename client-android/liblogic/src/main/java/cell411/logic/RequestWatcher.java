package cell411.logic;

import com.parse.Parse;
import com.parse.ParseException;
import com.parse.ParseQuery;
import com.parse.model.ObjectEvent;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.TreeSet;

import cell411.logic.rel.AggRel;
import cell411.logic.rel.Rel;
import cell411.model.XRequest;
import cell411.model.XUser;

public class RequestWatcher
  extends Watcher<XRequest> implements MyObserver {
  private static final Set<String> smStatusSet = Collections.unmodifiableSet(
    new HashSet<>(Arrays.asList("PENDING", "RESENT")));
  private final Rel mOwned;
  private final Rel mReceived;
  private final AggRel mCounterParties;

  public RequestWatcher(RelationWatcher relationWatcher)
  {
    super(relationWatcher, "Request", XRequest.class);
    mOwned = relationWatcher.getOwnedRequests();
    mReceived = relationWatcher.getSentToRequests();
    mCounterParties = relationWatcher.getCounterParties();
    mIds.addRels(mOwned,mReceived);
    mIds.addObserver(this);
  }

  @Override
  public ParseQuery<XRequest> directQuery()
  {
    getOwned();
    getReceived();
    ParseQuery<XRequest> q1 = XRequest.q();
    XUser currentUser = XUser.reqCurrentUser();
    q1.whereEqualTo("owner", currentUser);

    ParseQuery<XRequest> q2 = XRequest.q();
    q2.whereEqualTo("sentTo", currentUser);
    ParseQuery<XRequest> q3 = ParseQuery.or(q1, q2);
    return q3.whereContainedIn("status", smStatusSet);
  }

  @Override
  public synchronized void onEvents(ObjectEvent<XRequest> event)
  {
    getOwned();
    getReceived();
    super.onEvents(event);
  }

  @Override
  synchronized void greetObject(XRequest po)
  {
    getOwned();
    getReceived();
    super.greetObject(po);
    // A resolved request (APPROVED/REJECTED/...) may still arrive on an
    // UPDATE event; treat it exactly like a LEAVE so the child rels the
    // requests/cells pages observe never hold a closed request.
    if (!po.isOpen()) {
      removeObject(po);
      return;
    }
    XUser user = XUser.getCurrentUser();
    if(po.getOwner()==user) {
      // The live request carries a pointer, not the sender's profile.
      // Load the name before the list binds this row.
      ensureNamed(po.getSentTo());
      mOwned.add(po);
      mCounterParties.add(po.getSentTo());
    }
    if(po.getSentTo()==user) {
      ensureNamed(po.getOwner());
      mReceived.add(po);
      mCounterParties.add(po.getOwner());
    }

  }

  /**
   * Watcher.removeObject only prunes the aggregate mIds rel, but the
   * pages observe the mOwned/mReceived child rels. Without this, an
   * approved or rejected request keeps rendering as pending forever
   * (and the aggregate resurrects it on the next child change).
   */
  @Override
  synchronized protected void removeObject(final XRequest request)
  {
    mOwned.remove(request.getObjectId());
    mReceived.remove(request.getObjectId());
    super.removeObject(request);
  }

  /** A successful Cloud response is authoritative even if LiveQuery LEAVE is delayed. */
  public synchronized void resolved(XRequest request) {
    if (request != null) removeObject(request);
  }

  private static void ensureNamed(XUser person)
  {
    if (person == null || person.isDataAvailable("firstName")
      || person.isDataAvailable("lastName")) {
      return;
    }
    try {
      person.fetch();
    } catch (ParseException ignored) {
      // The row falls back to "I have no name" until a later reload.
    }
  }

  public Rel getOwned()
  {
    assert getRelationWatcher().getOwnedRequests()==mOwned;
    assert getRelationWatcher()==LiveQueryService.req().getRelationWatcher();
    return mOwned;
  }

  public Rel getReceived()
  {
    assert getRelationWatcher().getSentToRequests()==mReceived;
    assert getRelationWatcher()==LiveQueryService.req().getRelationWatcher();
    return mReceived;
  }

  @Override
  public void update(MyObservable o, Object arg) {
    TreeSet<String> ids = new TreeSet<>(mIds.getRelatedIds());
    TreeSet<String> counter = new TreeSet<>();
    for(String id : ids) {
      XRequest req = Parse.getObject(id);
      assert req!=null;
    }
  }
}
