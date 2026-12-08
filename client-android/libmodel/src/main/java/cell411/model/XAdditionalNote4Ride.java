package cell411.model;

import com.parse.ParseClassName;
import com.parse.ParseQuery;

import javax.annotation.Nullable;

@ParseClassName("AdditionalNote4Ride")
public class XAdditionalNote4Ride
  extends XObject
{
  public static ParseQuery<XAdditionalNote4Ride> q()
  {
    return ParseQuery.getQuery(XAdditionalNote4Ride.class);
  }

  public static ParseQuery<XAdditionalNote4Ride> qForResponse(String rideResponseId)
  {
    return q().whereEqualTo("rideResponseId", rideResponseId);
  }

  /** Wire field is a plain user id string (see cloud/resolveRideResponse.cjs). */
  @Nullable
  public String getWriterId()
  {
    return getString("writerId");
  }

  public void setWriterId(String writerId)
  {
    put("writerId", writerId);
  }

  @Nullable
  public String getWriterName()
  {
    return getString("writerName");
  }

  public void setWriterName(String writerName)
  {
    put("writerName", writerName);
  }

  @Nullable
  public String getNote()
  {
    return getString("note");
  }

  public void setNote(String note)
  {
    put("note", note);
  }

  @Nullable
  public String getRideResponseId()
  {
    return getString("rideResponseId");
  }

  public void setRideResponseId(String rideResponseId)
  {
    put("rideResponseId", rideResponseId);
  }
}
