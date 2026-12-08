package cell411.model;

import com.parse.ParseClassName;
import com.parse.ParseQuery;
import com.parse.model.ParseGeoPoint;
import com.parse.model.ParseRelation;

import java.util.Date;
import java.util.List;

import javax.annotation.Nullable;

@ParseClassName("RideRequest")
public class XRideRequest
  extends XObject
{
  // Status values are wire-stable across iOS, Android and the server
  // (Constants.h and cloud/lib/ride.cjs).
  public static final String STATUS_PENDING = "Pending";
  public static final String STATUS_SELECTED = "Selected";
  public static final String STATUS_CANCELLED = "Cancelled";
  // Matches TIME_TO_LIVE_FOR_RIDE_REQ on iOS and TTL_MS in cloud/lib/ride.cjs.
  public static final long TTL_MS = 30L * 60L * 1000L;

  public static ParseQuery<XRideRequest> q()
  {
    return ParseQuery.getQuery(XRideRequest.class);
  }

  /** Requests I made plus requests addressed to me as a driver. */
  public static ParseQuery<XRideRequest> qAll(XUser user)
  {
    ParseQuery<XRideRequest> mine = qOwned(user);
    ParseQuery<XRideRequest> targeted = qForDriver(user);
    return ParseQuery.or(mine, targeted);
  }

  public static ParseQuery<XRideRequest> qOwned(XUser user)
  {
    return q().whereEqualTo("requestedBy", user);
  }

  public static ParseQuery<XRideRequest> qForDriver(XUser user)
  {
    return q().whereEqualTo("targetMembers", user);
  }

  public XUser getRequestedBy()
  {
    return (XUser) getParseUser("requestedBy");
  }

  public void setRequestedBy(XUser user)
  {
    put("requestedBy", user);
  }

  @Nullable
  public ParseGeoPoint getPickUpLocation()
  {
    return getParseGeoPoint("pickUpLocation");
  }

  public void setPickUpLocation(ParseGeoPoint point)
  {
    put("pickUpLocation", point);
  }

  /** Wire format is the historical "lat,lng" string (see cloud/lib/ride.cjs). */
  @Nullable
  public String getDropLocation()
  {
    return getString("dropLocation");
  }

  @Nullable
  public ParseGeoPoint getDropGeoPoint()
  {
    double[] latLon = RidePricing.parseDropLatLon(getDropLocation());
    return latLon == null ? null : new ParseGeoPoint(latLon[0], latLon[1]);
  }

  public void setDropLocation(double latitude, double longitude)
  {
    put("dropLocation", RidePricing.formatLatLon(latitude, longitude));
  }

  @SuppressWarnings("unchecked")
  public List<XUser> getTargetMembers()
  {
    return getList("targetMembers");
  }

  @SuppressWarnings("unchecked")
  public void setTargetMembers(List<XUser> members)
  {
    put("targetMembers", members);
  }

  public ParseRelation<XUser> getInitiatedBy()
  {
    return getRelation("initiatedBy");
  }

  public ParseRelation<XUser> getRejectedBy()
  {
    return getRelation("rejectedBy");
  }

  @Nullable
  public String getAdditionalNote()
  {
    return getString("additionalNote");
  }

  public void setAdditionalNote(String note)
  {
    put("additionalNote", note);
  }

  @Nullable
  public XUser getSelectedUser()
  {
    return (XUser) getParseUser("selectedUser");
  }

  public void setSelectedUser(XUser user)
  {
    put("selectedUser", user);
  }

  public String getStatus()
  {
    return getString("status");
  }

  public void setStatus(String status)
  {
    put("status", status);
  }

  public boolean getOverlayDismissed()
  {
    return getBoolean("overlayDismissed");
  }

  public void setOverlayDismissed(boolean value)
  {
    put("overlayDismissed", value);
  }

  public boolean getRideCompleted()
  {
    return getBoolean("rideCompleted");
  }

  public void setRideCompleted(boolean value)
  {
    put("rideCompleted", value);
  }

  public boolean getPickupReached()
  {
    return getBoolean("pickupReached");
  }

  public void setPickupReached(boolean value)
  {
    put("pickupReached", value);
  }

  /** Pending, or an unfetched stub whose data has not arrived yet. */
  public boolean isOpen()
  {
    String status = getStatus();
    return status == null || STATUS_PENDING.equals(status);
  }

  /** Mirrors the server-side TTL in cloud/lib/ride.cjs. */
  public boolean isExpired()
  {
    Date createdAt = getCreatedAt();
    return createdAt != null
           && System.currentTimeMillis() - createdAt.getTime() > TTL_MS;
  }

  public boolean isRequestedBy(@Nullable XUser user)
  {
    XUser requestedBy = getRequestedBy();
    return user != null && requestedBy != null && requestedBy.hasSameId(user);
  }

  @SuppressWarnings("unchecked")
  public boolean isForDriver(@Nullable XUser user)
  {
    if (user == null) {
      return false;
    }
    List<XUser> members = getList("targetMembers");
    if (members == null) {
      return false;
    }
    for (XUser member : members) {
      if (member != null && member.hasSameId(user)) {
        return true;
      }
    }
    return false;
  }

  @Override
  public String attrString()
  {
    XUser requestedBy = (XUser) get("requestedBy", false);
    XUser selectedUser = (XUser) get("selectedUser", false);
    return super.attrString()
           + ", requestedBy=" + (requestedBy == null ? null : requestedBy.getObjectId())
           + ", selectedUser=" + (selectedUser == null ? null : selectedUser.getObjectId())
           + ", status=" + getStatus();
  }
}
