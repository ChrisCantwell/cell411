package cell411.geocode;

import com.parse.model.ParseGeoPoint;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

import cell411.json.JSONArray;
import cell411.json.JSONObject;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/**
 * Resolves a jurisdiction name ("Anne Arundel County, MD", "Arnold, MD",
 * "Maryland") to a center point and, when OpenStreetMap has one, a boundary
 * ring a cell can cover.
 *
 * Uses OSM Nominatim: free, no API key. Attribution: (c) OpenStreetMap
 * contributors. Callers must invoke {@link #search} off the main thread; the
 * parser ({@link #parseResults}) is pure and unit-tested.
 */
public class AreaGeocoder
{
  static final String ENDPOINT = "https://nominatim.openstreetmap.org/search";
  static final String USER_AGENT = "Cell411-Android/1.0 (https://getcell411.com)";
  /** Rings are decimated to this many points to keep Parse objects small. */
  static final int MAX_RING_POINTS = 1500;

  /** One geocoded candidate for the user to choose from. */
  public static class Result
  {
    /** Short label, e.g. "Anne Arundel County". */
    public final String label;
    /** Full Nominatim display_name. */
    public final String fullName;
    /** OSM result type, e.g. "administrative", "city". */
    public final String kind;
    /** Centroid of the area. */
    public final ParseGeoPoint center;
    /** Boundary ring, or null when OSM returned no polygon. */
    public final List<ParseGeoPoint> ring;
    /** Bounding-box-derived fallback radius in meters (never null). */
    public final double radiusMeters;

    Result(String label, String fullName, String kind, ParseGeoPoint center,
           List<ParseGeoPoint> ring, double radiusMeters)
    {
      this.label = label;
      this.fullName = fullName;
      this.kind = kind;
      this.center = center;
      this.ring = ring;
      this.radiusMeters = radiusMeters;
    }

    public boolean hasBoundary()
    {
      return ring != null && ring.size() >= 3;
    }

    /** One-line summary for selection dialogs. */
    public String summary()
    {
      if (hasBoundary()) {
        return String.format(Locale.US, "%s (%s, boundary)", label, kind);
      }
      int km = (int) Math.round(radiusMeters / 1000.0);
      return String.format(Locale.US, "%s (%s, ~%d km)", label, kind, Math.max(km, 1));
    }
  }

  /**
   * Blocking lookup. Call off the main thread.
   *
   * @throws IOException on network or HTTP failure; an empty list means the
   *                     query succeeded but matched nothing.
   */
  public static List<Result> search(String query) throws IOException
  {
    HttpUrl base = HttpUrl.parse(ENDPOINT);
    if (base == null) {
      throw new IOException("Bad geocoder endpoint");
    }
    HttpUrl url = base.newBuilder()
      .addQueryParameter("q", query)
      .addQueryParameter("format", "jsonv2")
      .addQueryParameter("polygon_geojson", "1")
      .addQueryParameter("addressdetails", "0")
      .addQueryParameter("limit", "5")
      .build();
    Request request = new Request.Builder()
      .url(url)
      .header("User-Agent", USER_AGENT)
      .get()
      .build();
    try (Response response = new OkHttpClient().newCall(request).execute()) {
      if (!response.isSuccessful()) {
        throw new IOException("Geocoder HTTP " + response.code());
      }
      okhttp3.ResponseBody body = response.body();
      if (body == null) {
        return Collections.emptyList();
      }
      return parseResults(body.string());
    }
  }

  /** Parses a Nominatim jsonv2 response. Never throws; bad input yields fewer/zero results. */
  public static List<Result> parseResults(String json)
  {
    List<Result> results = new ArrayList<>();
    JSONArray array;
    try {
      array = new JSONArray(json);
    } catch (Exception ex) {
      return results;
    }
    for (int i = 0; i < array.length(); i++) {
      try {
        Result result = parseEntry(array.optJSONObject(i));
        if (result != null) {
          results.add(result);
        }
      } catch (Exception ignore) {
        // skip malformed entry
      }
    }
    return results;
  }

  private static Result parseEntry(JSONObject entry) throws IOException
  {
    if (entry == null) {
      return null;
    }
    String lat = entry.optString("lat");
    String lon = entry.optString("lon");
    if (lat.isEmpty() || lon.isEmpty()) {
      return null;
    }
    double latitude;
    double longitude;
    try {
      latitude = Double.parseDouble(lat);
      longitude = Double.parseDouble(lon);
    } catch (NumberFormatException nfe) {
      return null;
    }
    ParseGeoPoint center = new ParseGeoPoint(latitude, longitude);

    String display = entry.optString("display_name");
    if (display.isEmpty()) {
      return null;
    }
    String label = display.split(",")[0].trim();
    String kind = entry.optString("type");
    if (kind.isEmpty()) {
      kind = entry.optString("class", "area");
    }

    List<ParseGeoPoint> ring = readRing(entry.optJSONObject("geojson"));
    double radius = radiusFromBbox(entry.optJSONArray("boundingbox"), center);

    return new Result(label, display, kind, center, ring, radius);
  }

  /**
   * Extracts the outer boundary ring from a GeoJSON geometry. For
   * MultiPolygon, the largest ring wins. Returns null for Point/Line/no
   * geometry (caller falls back to radius).
   */
  static List<ParseGeoPoint> readRing(JSONObject geometry)
  {
    if (geometry == null) {
      return null;
    }
    String type = geometry.optString("type");
    JSONArray coordinates = geometry.optJSONArray("coordinates");
    if (coordinates == null) {
      return null;
    }
    List<ParseGeoPoint> ring = null;
    if ("Polygon".equals(type)) {
      ring = readOuterRing(coordinates.optJSONArray(0));
    } else if ("MultiPolygon".equals(type)) {
      double bestArea = -1;
      for (int i = 0; i < coordinates.length(); i++) {
        JSONArray polygon = coordinates.optJSONArray(i);
        if (polygon == null) {
          continue;
        }
        List<ParseGeoPoint> candidate = readOuterRing(polygon.optJSONArray(0));
        if (candidate == null) {
          continue;
        }
        double area = Math.abs(shoelace(candidate));
        if (area > bestArea) {
          bestArea = area;
          ring = candidate;
        }
      }
    } else {
      return null;
    }
    if (ring == null || ring.size() < 3) {
      return null;
    }
    return decimate(ring, MAX_RING_POINTS);
  }

  private static List<ParseGeoPoint> readOuterRing(JSONArray coords)
  {
    if (coords == null) {
      return null;
    }
    List<ParseGeoPoint> ring = new ArrayList<>();
    for (int i = 0; i < coords.length(); i++) {
      JSONArray point = coords.optJSONArray(i);
      if (point == null || point.length() < 2) {
        continue;
      }
      try {
        double lon = point.getDouble(0);
        double lat = point.getDouble(1);
        ring.add(new ParseGeoPoint(lat, lon));
      } catch (Exception ignore) {
        // skip malformed vertex
      }
    }
    return ring;
  }

  /** Evenly strides a ring down to at most {@code max} points. */
  static List<ParseGeoPoint> decimate(List<ParseGeoPoint> ring, int max)
  {
    if (ring.size() <= max) {
      return ring;
    }
    List<ParseGeoPoint> out = new ArrayList<>(max);
    int stride = (int) Math.ceil(ring.size() / (double) max);
    for (int i = 0; i < ring.size(); i += stride) {
      out.add(ring.get(i));
    }
    return out.size() >= 3 ? out : ring.subList(0, max);
  }

  /** Signed polygon area (lon/lat plane) - only used to compare ring sizes. */
  private static double shoelace(List<ParseGeoPoint> ring)
  {
    double sum = 0;
    for (int i = 0, j = ring.size() - 1; i < ring.size(); j = i++) {
      sum += (ring.get(j).getLongitude() * ring.get(i).getLatitude())
        - (ring.get(i).getLongitude() * ring.get(j).getLatitude());
    }
    return sum / 2.0;
  }

  /**
   * Conservative radius (meters) covering the Nominatim bounding box:
   * {@code [south, north, west, east]}, farthest corner from the center.
   */
  static double radiusFromBbox(JSONArray bbox, ParseGeoPoint center)
  {
    if (bbox == null || bbox.length() < 4) {
      return 0;
    }
    try {
      double south = Double.parseDouble(bbox.optString(0));
      double north = Double.parseDouble(bbox.optString(1));
      double west = Double.parseDouble(bbox.optString(2));
      double east = Double.parseDouble(bbox.optString(3));
      double worst = 0;
      double[][] corners = {{south, west}, {south, east}, {north, west}, {north, east}};
      for (double[] corner : corners) {
        ParseGeoPoint point = new ParseGeoPoint(corner[0], corner[1]);
        worst = Math.max(worst, center.distanceInKilometersTo(point));
      }
      return worst * 1000.0;
    } catch (Exception ignore) {
      return 0;
    }
  }
}
