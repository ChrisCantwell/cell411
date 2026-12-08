package cell411.ui.ride;

import com.safearx.cell411.R;

import java.util.List;
import java.util.Locale;

import javax.annotation.Nullable;

import cell411.model.RidePricing;
import cell411.model.XReview;
import cell411.model.XRideRequest;
import cell411.model.XRideResponse;

/**
 * Pure formatting and state-mapping helpers for the ride screens. No
 * Android or Parse types: everything here runs in plain JVM unit tests.
 */
public final class RideUiFormat
{
  /** iOS ConfigConstants.h defaults, used when no DriverProfile exists yet. */
  public static final double DEFAULT_PICKUP_COST = 2.0;
  public static final double DEFAULT_PER_MIN_COST = 0.2;
  public static final double DEFAULT_PER_MILE_COST = 2.0;
  /** Server contract: additionalNote and review comment/title limits. */
  public static final int MAX_NOTE_LENGTH = 1000;
  public static final int MAX_REVIEW_TITLE_LENGTH = 120;
  public static final int MAX_REVIEW_COMMENT_LENGTH = 2000;
  /** saveDriverProfile cost bounds (0..100000). */
  public static final double MAX_COST = 100000.0;
  /** saveDriverProfile currency bounds (1..8 chars). */
  public static final int MAX_CURRENCY_LENGTH = 8;

  private RideUiFormat()
  {
    assert false;
  }

  /** Cost label with the profile's currency symbol, two decimals. */
  public static String formatCost(@Nullable String currency, double cost)
  {
    String symbol = (currency == null || currency.isEmpty())
      ? "$" : currency;
    return String.format(Locale.US, "%s%.2f", symbol, cost);
  }

  /** Wire storage is always per-mile; the UI shows per-km when metric. */
  public static double perMileToPerKm(double perMileCost)
  {
    return perMileCost / RidePricing.MILES_TO_KM;
  }

  public static double perKmToPerMile(double perKmCost)
  {
    return perKmCost * RidePricing.MILES_TO_KM;
  }

  /** Seekbar progress 0..99 maps to the wire radius 1..100 miles. */
  public static int radiusMiles(int progress)
  {
    return clamp(progress, 0, 99) + 1;
  }

  public static int radiusProgress(int radiusMiles)
  {
    return clamp(radiusMiles - 1, 0, 99);
  }

  /** Parses a cost field against the server bounds; null when unusable. */
  @Nullable
  public static Double parseCost(@Nullable String text)
  {
    if (text == null) {
      return null;
    }
    String trimmed = text.trim();
    if (trimmed.isEmpty()) {
      return null;
    }
    double value;
    try {
      value = Double.parseDouble(trimmed);
    } catch (NumberFormatException e) {
      return null;
    }
    if (!Double.isFinite(value) || value < 0 || value > MAX_COST) {
      return null;
    }
    return Math.round(value * 100.0) / 100.0;
  }

  /** Currency symbols are 1..8 characters (saveDriverProfile contract). */
  public static boolean validCurrency(@Nullable String currency)
  {
    return currency != null
           && !currency.trim().isEmpty()
           && currency.length() <= MAX_CURRENCY_LENGTH;
  }

  /** Notes are optional but capped at 1000 characters on the wire. */
  public static boolean validNote(@Nullable String note)
  {
    return note == null || note.length() <= MAX_NOTE_LENGTH;
  }

  /** Review titles are required, 1..120 characters. */
  public static boolean validReviewTitle(@Nullable String title)
  {
    return title != null
           && !title.trim().isEmpty()
           && title.length() <= MAX_REVIEW_TITLE_LENGTH;
  }

  /** Review comments are optional, capped at 2000 characters. */
  public static boolean validReviewComment(@Nullable String comment)
  {
    return comment == null || comment.length() <= MAX_REVIEW_COMMENT_LENGTH;
  }

  /** Star row for list cells and headers: filled chars first. */
  public static String stars(int rating)
  {
    int filled = clamp(rating, XReview.MIN_RATING, XReview.MAX_RATING);
    StringBuilder sb = new StringBuilder(XReview.MAX_RATING);
    for (int i = XReview.MIN_RATING; i <= XReview.MAX_RATING; i++) {
      sb.append(i <= filled ? '\u2605' : '\u2606');
    }
    return sb.toString();
  }

  /** Mean of the given ratings rounded to one decimal; 0 when empty. */
  public static double averageRating(@Nullable List<Integer> ratings)
  {
    if (ratings == null || ratings.isEmpty()) {
      return 0.0;
    }
    long total = 0;
    int count = 0;
    for (Integer rating : ratings) {
      if (rating != null) {
        total += rating;
        count++;
      }
    }
    if (count == 0) {
      return 0.0;
    }
    return Math.round((double) total / count * 10.0) / 10.0;
  }

  /** Wire status -> label resource (null/unknown behaves like isOpen). */
  public static int requestStatusText(@Nullable String status)
  {
    if (XRideRequest.STATUS_SELECTED.equals(status)) {
      return R.string.ride_status_selected;
    }
    if (XRideRequest.STATUS_CANCELLED.equals(status)) {
      return R.string.ride_status_cancelled;
    }
    return R.string.ride_status_pending;
  }

  public static int responseStatusText(@Nullable String status)
  {
    if (XRideResponse.STATUS_CONFIRMED.equals(status)) {
      return R.string.ride_offer_status_confirmed;
    }
    if (XRideResponse.STATUS_REJECTED.equals(status)) {
      return R.string.ride_offer_status_rejected;
    }
    return R.string.ride_offer_status_waiting;
  }

  /** Offer prefill for a driver without a saved profile (iOS defaults). */
  public static double estimateOffer(double pickUpCost, double perMinuteCost,
                                     double perMileCost, double distanceMeters)
  {
    return RidePricing.estimateCost(pickUpCost, perMinuteCost, perMileCost,
      distanceMeters);
  }

  private static int clamp(int value, int min, int max)
  {
    return Math.max(min, Math.min(max, value));
  }
}
