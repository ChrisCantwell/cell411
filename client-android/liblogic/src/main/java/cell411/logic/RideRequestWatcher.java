package cell411.logic;

import com.parse.ParseQuery;

import javax.annotation.Nonnull;

import cell411.model.XRideRequest;
import cell411.model.XUser;

/**
 * Live view of ride requests I made plus requests addressed to me as a
 * driver. Updates to a request (selection, pickupReached, rideCompleted)
 * arrive through this watcher on both sides.
 */
public class RideRequestWatcher
  extends Watcher<XRideRequest>
{
  public RideRequestWatcher(@Nonnull RelationWatcher relationWatcher)
  {
    super(relationWatcher, "RideRequests", XRideRequest.class);
  }

  @Override
  public ParseQuery<XRideRequest> directQuery()
  {
    return XRideRequest.qAll(XUser.reqCurrentUser());
  }
}
