package cell411.model;

import com.parse.ParseClassName;
import com.parse.ParseQuery;

import javax.annotation.Nullable;

@ParseClassName("Review")
public class XReview
  extends XObject
{
  public static final int MIN_RATING = 1;
  public static final int MAX_RATING = 5;

  public static ParseQuery<XReview> q()
  {
    return ParseQuery.getQuery(XReview.class);
  }

  public static ParseQuery<XReview> qForRatedUser(XUser user)
  {
    return q().whereEqualTo("ratedUser", user);
  }

  public XUser getRatedUser()
  {
    return (XUser) getParseUser("ratedUser");
  }

  public void setRatedUser(XUser user)
  {
    put("ratedUser", user);
  }

  public XUser getRatedBy()
  {
    return (XUser) getParseUser("ratedBy");
  }

  public void setRatedBy(XUser user)
  {
    put("ratedBy", user);
  }

  /** Additive key: one review per completed ride when present. */
  @Nullable
  public String getRideRequestId()
  {
    return getString("rideRequestId");
  }

  public void setRideRequestId(String rideRequestId)
  {
    put("rideRequestId", rideRequestId);
  }

  @Nullable
  public String getTitle()
  {
    return getString("title");
  }

  public void setTitle(String title)
  {
    put("title", title);
  }

  @Nullable
  public String getComment()
  {
    return getString("comment");
  }

  public void setComment(String comment)
  {
    put("comment", comment);
  }

  public int getRating()
  {
    return getInt("rating");
  }

  public void setRating(int rating)
  {
    if (rating < MIN_RATING || rating > MAX_RATING) {
      throw new IllegalArgumentException("rating must be " + MIN_RATING + ".." + MAX_RATING);
    }
    put("rating", rating);
  }
}
