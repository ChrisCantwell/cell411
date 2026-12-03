package cell411.utils;

import android.location.Location;

import cell411.ui.base.BaseApp;
import com.parse.model.ParseGeoPoint;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.ui.base.BaseContext;

@SuppressWarnings("unused")
public class LocationUtil
  implements BaseContext
{
  public static final String TAG = LocationUtil.class.getSimpleName();
  static BaseContext app = new BaseContext()
  {
  };

  @Nullable
  public static ParseGeoPoint getGeoPoint(@Nullable Location location)
  {
    if (location == null) {
      return null;
    }
    return getGeoPoint(location.getLatitude(), location.getLongitude());
  }

  private static ParseGeoPoint getGeoPoint(double latitude, double longitude)
  {
    return new ParseGeoPoint(latitude, longitude);
  }

  @Nonnull
  public static ParseGeoPoint getGeoPoint(CharSequence latitude,
                                          CharSequence longitude)
  {
    return getGeoPoint(Double.parseDouble(String.valueOf(latitude)),
      Double.parseDouble(String.valueOf(longitude)));
  }

  @Nullable
  public static ParseGeoPoint getGeoPoint(@Nullable ParseGeoPoint location)
  {
    return location;
  }

  @Nullable
  public static Location getLocation(@Nullable ParseGeoPoint location)
  {
    if (location == null) {
      return null;
    }
    return getLocation(location.getLatitude(), location.getLongitude());
  }

  @Nonnull
  public static Location getLocation(double latitude, double longitude)
  {
    Location location = new Location("built");
    location.setLatitude(latitude);
    location.setLongitude(longitude);
    return location;
  }

  @Nullable
  public static Location getLocation(@Nullable Location location)
  {
    return location;
  }

  public static String formatDistance(double distance, String metric)
  {
    return formatDistance(distance, !metric.startsWith("km"));
  }

  @Nonnull
  public static String formatDistance(double distance, boolean english)
  {
    // Contract: distance arrives in KILOMETERS; english converts to miles.
    String unit = "km", plural = "";
    if (english) {
      unit = "mile";
      distance /= 1.609344;
    }
    if (distance != 1) {
      plural = "s";
    }
    return Util.format("%.2f %s%s", distance, unit, plural);
  }

  static public float distanceBetween(ParseGeoPoint oldValue,
                                      ParseGeoPoint newValue)
  {
    return distanceBetween(oldValue.getLatitude(), newValue.getLongitude(),
      newValue.getLatitude(), newValue.getLongitude());
  }

  private static float distanceBetween(double latitude, double longitude,
                                       double latitude1, double longitude1)
  {
    float[] array = new float[]{0.0f};
    Location.distanceBetween(latitude, longitude, latitude1, longitude1, array);
    return array[0];
  }

  static public float distanceBetween(Location oldValue, Location newValue)
  {
    float[] array = new float[]{0.0f};
    Location.distanceBetween(oldValue.getLatitude(), newValue.getLongitude(),
      newValue.getLatitude(), newValue.getLongitude(), array);
    return array[0];
  }

  @Nonnull
  public static String formatLocation(Location location)
  {
    return formatLocation(location.getLatitude(), location.getLongitude());
  }

  private static String formatLocation(double latitude, double longitude)
  {
    return Util.format("%.08f, %08f", latitude, longitude);
  }

  public static String formatLocation(ParseGeoPoint location)
  {
    return formatLocation(location.getLatitude(), location.getLongitude());
  }

  public static String getFormattedDistance(ParseGeoPoint origin,
                                            ParseGeoPoint destination)
  {
    double distance;

    // Always compute kilometers; formatDistance honors the metric pref.
    distance = origin.distanceInKilometersTo(destination);
    return formatDistance(distance);
  }

  /** Formats a kilometer value using the user's selected distance unit. */
  public static String formatDistance(double distance)
  {
    final String metric =
      BaseApp.getDataServer().getAppPrefs().getString("metric", "kms");
    return formatDistance(distance, !metric.startsWith("km"));
  }

  /** Formats an explicit coverage radius (meters), honoring the metric pref. */
  public static String formatRadius(double meters)
  {
    final String metric =
      BaseApp.getDataServer().getAppPrefs().getString("metric", "kms");
    if ("kms".equals(metric)) {
      if (meters >= 1000) {
        return String.format(java.util.Locale.US, "\u2264 %.0f km", meters / 1000.0);
      }
      return String.format(java.util.Locale.US, "\u2264 %d m", Math.round(meters));
    }
    double miles = meters / 1609.34;
    if (miles >= 1) {
      return String.format(java.util.Locale.US, "\u2264 %.0f mi", miles);
    }
    return String.format(java.util.Locale.US, "\u2264 %.2f mi", miles);
  }

  public static ParseGeoPoint getMean(ParseGeoPoint... points)
  {
    double meanLat = 0;
    double meanLng = 0;
    for (ParseGeoPoint parseGeoPoint : points) {
      meanLat += parseGeoPoint.getLatitude();
      meanLng += parseGeoPoint.getLongitude();
    }
    meanLat /= points.length;
    meanLng /= points.length;
    return new ParseGeoPoint(meanLat, meanLng);
  }
}

