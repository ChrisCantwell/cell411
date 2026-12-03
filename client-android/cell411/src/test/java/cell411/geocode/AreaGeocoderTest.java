package cell411.geocode;

import com.parse.model.ParseGeoPoint;

import org.junit.Test;

import java.util.List;

import cell411.model.CoverageLogic;
import cell411.json.JSONArray;
import cell411.json.JSONObject;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/**
 * Nominatim response parsing: boundary extraction (Polygon/MultiPolygon),
 * radius fallback, decimation, and malformed-input tolerance.
 */
public class AreaGeocoderTest
{
  private static String polygonGeojson(double lon0, double lat0)
  {
    // 0.1 x 0.1 degree square, GeoJSON style [lon, lat]
    return "{\"type\":\"Polygon\",\"coordinates\":[[[" +
      lon0 + "," + lat0 + "],[" + (lon0 + 0.1) + "," + lat0 + "],[" +
      (lon0 + 0.1) + "," + (lat0 + 0.1) + "],[" + lon0 + "," + (lat0 + 0.1) + "],[" +
      lon0 + "," + lat0 + "]]]}";
  }

  @Test
  public void parsesPolygonBoundary()
  {
    String json = "[{\"lat\":\"39.0329\",\"lon\":\"-76.4656\"," +
      "\"display_name\":\"Arnold, Maryland, United States\"," +
      "\"type\":\"city\",\"class\":\"place\"," +
      "\"boundingbox\":[\"39.00\",\"39.10\",\"-76.50\",\"-76.40\"]," +
      "\"geojson\":" + polygonGeojson(-76.50, 39.00) + "}]";
    List<AreaGeocoder.Result> results = AreaGeocoder.parseResults(json);
    assertEquals(1, results.size());
    AreaGeocoder.Result result = results.get(0);
    assertEquals("Arnold", result.label);
    assertEquals("city", result.kind);
    assertEquals(39.0329, result.center.getLatitude(), 1e-9);
    assertTrue(result.hasBoundary());
    assertEquals(5, result.ring.size()); // 4 corners + repeated first
    assertTrue(result.radiusMeters > 0);
    // boundary covers Arnold's centroid itself
    assertTrue(CoverageLogic.pointInPolygon(result.center, result.ring));
  }

  @Test
  public void pointResultFallsBackToRadius()
  {
    String json = "[{\"lat\":\"39.0329\",\"lon\":\"-76.4656\"," +
      "\"display_name\":\"Arnold, Maryland, United States\"," +
      "\"type\":\"city\"," +
      "\"boundingbox\":[\"39.00\",\"39.10\",\"-76.50\",\"-76.40\"]}]";
    List<AreaGeocoder.Result> results = AreaGeocoder.parseResults(json);
    assertEquals(1, results.size());
    AreaGeocoder.Result result = results.get(0);
    assertNull(result.ring);
    assertFalse(result.hasBoundary());
    // bbox ~11km x ~8.5km -> radius at least ~5.5km
    assertTrue(result.radiusMeters > 5000);
    assertTrue(result.summary().contains("km"));
  }

  @Test
  public void multiPolygonPicksLargestRing()
  {
    JSONObject small = new JSONObject();
    JSONObject big = new JSONObject();
    try {
      small.put("type", "Polygon");
      small.put("coordinates", new JSONArray("[[[0,0],[0.01,0],[0.01,0.01],[0,0.01],[0,0]]]"));
      big.put("type", "Polygon");
      big.put("coordinates", new JSONArray("[[[0,0],[0.5,0],[0.5,0.5],[0,0.5],[0,0]]]"));
      JSONObject multi = new JSONObject();
      multi.put("type", "MultiPolygon");
      JSONArray rings = new JSONArray();
      rings.put(small.optJSONArray("coordinates"));
      rings.put(big.optJSONArray("coordinates"));
      multi.put("coordinates", rings);

      String json = "[{\"lat\":\"0.25\",\"lon\":\"0.25\"," +
        "\"display_name\":\"X, Y\",\"type\":\"administrative\",\"geojson\":" + multi + "}]";
      List<AreaGeocoder.Result> results = AreaGeocoder.parseResults(json);
      assertEquals(1, results.size());
      AreaGeocoder.Result result = results.get(0);
      assertTrue(result.hasBoundary());
      // biggest ring is the 0.5-degree square, not the 0.01 one
      assertTrue(CoverageLogic.pointInPolygon(result.center, result.ring));
      assertFalse(CoverageLogic.pointInPolygon(new ParseGeoPoint(-1, -1), result.ring));
    } catch (Exception ex) {
      throw new AssertionError(ex);
    }
  }

  @Test
  public void oversizedRingsAreDecimated() throws Exception
  {
    int n = 4000;
    JSONArray vertices = new JSONArray();
    for (int i = 0; i < n; i++) {
      double angle = 2 * Math.PI * i / n;
      JSONArray point = new JSONArray();
      point.put(Math.cos(angle));
      point.put(Math.sin(angle));
      vertices.put(point);
    }
    JSONArray polygon = new JSONArray();
    polygon.put(vertices);
    JSONObject geometry = new JSONObject();
    geometry.put("type", "Polygon");
    geometry.put("coordinates", polygon);

    List<?> ring = AreaGeocoder.readRing(geometry);
    assertNotNull(ring);
    assertTrue(ring.size() <= AreaGeocoder.MAX_RING_POINTS);
    assertTrue(ring.size() >= 3);
  }

  @Test
  public void malformedInputYieldsNoResultsNotCrash()
  {
    assertTrue(AreaGeocoder.parseResults("").isEmpty());
    assertTrue(AreaGeocoder.parseResults("not json").isEmpty());
    assertTrue(AreaGeocoder.parseResults("{}").isEmpty());
    assertTrue(AreaGeocoder.parseResults("[]").isEmpty());
    // entries missing coordinates are skipped, good ones survive
    String json = "[{\"lat\":\"x\",\"lon\":\"y\",\"display_name\":\"Bad\"}," +
      "{\"lat\":\"39\",\"lon\":\"-76\",\"display_name\":\"Good, M\"}]";
    List<AreaGeocoder.Result> results = AreaGeocoder.parseResults(json);
    assertEquals(1, results.size());
    assertEquals("Good", results.get(0).label);
  }
}
