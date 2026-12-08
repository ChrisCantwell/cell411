package cell411.model;

import com.parse.ParseClassName;
import com.parse.ParseQuery;

import javax.annotation.Nullable;

@ParseClassName("RideResponse")
public class XRideResponse
  extends XObject
{
  // Status values are wire-stable across iOS, Android and the server.
  public static final String STATUS_WAITING = "WAITING";
  public static final String STATUS_CONFIRMED = "CONFIRMED";
  public static final String STATUS_REJECTED = "REJECTED";

  public static ParseQuery<XRideResponse> q()
  {
    return ParseQuery.getQuery(XRideResponse.class);
  }

  /** All offers made against one ride request (rider side). */
  public static ParseQuery<XRideResponse> qForRequest(String rideRequestId)
  {
    return q().whereEqualTo("rideRequestId", rideRequestId);
  }

  public static ParseQuery<XRideResponse> qForDriver(XUser user)
  {
    return q().whereEqualTo("respondedBy", user);
  }

  public XUser getRespondedBy()
  {
    return (XUser) getParseUser("respondedBy");
  }

  public void setRespondedBy(XUser user)
  {
    put("respondedBy", user);
  }

  @Nullable
  public String getRideRequestId()
  {
    return getString("rideRequestId");
  }

  public void setRideRequestId(String rideRequestId)
  {
    put("rideRequestId", rideRequestId);
  }

  /** Offered cost; stored as a Number on the server. */
  public double getCost()
  {
    Number cost = getNumber("cost");
    return cost == null ? 0.0 : cost.doubleValue();
  }

  public void setCost(double cost)
  {
    put("cost", cost);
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

  /** True once the rider has seen this offer. */
  public boolean getSeen()
  {
    return getBoolean("seen");
  }

  public void setSeen(boolean seen)
  {
    put("seen", seen);
  }

  /** True once the driver has seen the rider's decision. */
  public boolean getSeenByDriver()
  {
    return getBoolean("seenByDriver");
  }

  public void setSeenByDriver(boolean seenByDriver)
  {
    put("seenByDriver", seenByDriver);
  }

  @Nullable
  public String getStatus()
  {
    return getString("status");
  }

  public void setStatus(String status)
  {
    put("status", status);
  }

  /** Waiting, or an unfetched stub whose data has not arrived yet. */
  public boolean isOpen()
  {
    String status = getStatus();
    return status == null || STATUS_WAITING.equals(status);
  }

  public boolean getOverlayDismissed()
  {
    return getBoolean("overlayDismissed");
  }

  public void setOverlayDismissed(boolean value)
  {
    put("overlayDismissed", value);
  }
}
