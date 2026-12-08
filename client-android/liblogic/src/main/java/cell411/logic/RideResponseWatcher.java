package cell411.logic;

import com.parse.ParseQuery;

import javax.annotation.Nonnull;

import cell411.model.XRideResponse;
import cell411.model.XUser;

/**
 * Live view of the ride offers I made (driver side). Rider-side offers are
 * fetched per request via {@code XRideResponse.qForRequest(...)} like the
 * iOS flow; {@code rideRequestId} is a plain id string so it cannot be
 * subqueried from this side.
 */
public class RideResponseWatcher
  extends Watcher<XRideResponse>
{
  public RideResponseWatcher(@Nonnull RelationWatcher relationWatcher)
  {
    super(relationWatcher, "RideResponses", XRideResponse.class);
  }

  @Override
  public ParseQuery<XRideResponse> directQuery()
  {
    return XRideResponse.qForDriver(XUser.reqCurrentUser());
  }
}
