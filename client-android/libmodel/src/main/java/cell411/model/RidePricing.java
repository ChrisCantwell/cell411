package cell411.model;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.annotation.Nullable;

/**
 * Pure ride math with no Parse or Android dependencies. Android has no
 * Google Distance Matrix, so the driver's cost offer is pre-filled from a
 * local straight-line estimate (road detour factor x average urban speed)
 * and stays fully editable, matching the semantics of the iOS suggestion
 * (pickup fee + per-minute + per-mile) without any external service.
 */
public final class RidePricing
{
  /** Detour factor from straight-line distance to road distance. */
  public static final double ROAD_FACTOR = 1.3;
  /** Average urban speed used for the duration estimate. */
  public static final double AVG_SPEED_MPH = 25.0;
  public static final double MILES_TO_KM = 1.609344;
  private static final Pattern LAT_LON =
    Pattern.compile("^(-?\\d+(?:\\.\\d+)?),(-?\\d+(?:\\.\\d+)?)$");

  private RidePricing()
  {
  }

  public static double miles(double distanceMeters)
  {
    return distanceMeters / (1000.0 * MILES_TO_KM);
  }

  public static double roadMiles(double distanceMeters)
  {
    return miles(distanceMeters) * ROAD_FACTOR;
  }

  public static double minutes(double distanceMeters)
  {
    return roadMiles(distanceMeters) / AVG_SPEED_MPH * 60.0;
  }

  /** Rounded to cents; never negative or NaN. */
  public static double estimateCost(double pickUpCost, double perMinuteCost,
                                    double perMileCost, double distanceMeters)
  {
    double cost = pickUpCost
                  + perMinuteCost * minutes(distanceMeters)
                  + perMileCost * roadMiles(distanceMeters);
    if (!Double.isFinite(cost) || cost < 0) {
      return 0.0;
    }
    return Math.round(cost * 100.0) / 100.0;
  }

  /** Parses the historical "lat,lng" wire format. @return {lat,lon} or null. */
  @Nullable
  public static double[] parseDropLatLon(@Nullable String value)
  {
    if (value == null) {
      return null;
    }
    Matcher matcher = LAT_LON.matcher(value.trim());
    if (!matcher.matches()) {
      return null;
    }
    double latitude = Double.parseDouble(matcher.group(1));
    double longitude = Double.parseDouble(matcher.group(2));
    if (!valid(latitude, longitude)) {
      return null;
    }
    return new double[]{latitude, longitude};
  }

  public static String formatLatLon(double latitude, double longitude)
  {
    return String.format(Locale.US, "%.6f,%.6f", latitude, longitude);
  }

  /** Great-circle distance in meters. */
  public static double distanceMeters(double lat1, double lon1,
                                      double lat2, double lon2)
  {
    double radius = 6371000.0;
    double dLat = Math.toRadians(lat2 - lat1);
    double dLon = Math.toRadians(lon2 - lon1);
    double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
               + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                 * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * radius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  private static boolean valid(double latitude, double longitude)
  {
    return Double.isFinite(latitude) && Double.isFinite(longitude)
           && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  }
}
