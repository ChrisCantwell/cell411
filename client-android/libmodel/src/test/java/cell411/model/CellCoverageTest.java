package cell411.model;

import com.parse.model.ParseGeoPoint;

import org.junit.Test;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static cell411.model.CoverageLogic.AREA;
import static cell411.model.CoverageLogic.CIRCLE;
import static cell411.model.CoverageLogic.covers;
import static cell411.model.CoverageLogic.pointInPolygon;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

/**
 * Coverage math tests: circle mode (chosen center + chosen radius), area mode
 * (jurisdictional boundary with radius fallback), and legacy 50-mile cells.
 */
public class CellCoverageTest
{
  // Arnold, MD-ish coordinates.
  private static final ParseGeoPoint ARNOLD = new ParseGeoPoint(39.0329, -76.4656);
  /** ~1 mile east of Arnold. */
  private static final ParseGeoPoint CLOSE = new ParseGeoPoint(39.0329, -76.4440);
  /** ~25+ miles away (Baltimore). */
  private static final ParseGeoPoint FAR = new ParseGeoPoint(39.2904, -76.6122);
  /** NYC-ish - far outside any plausible cell here. */
  private static final ParseGeoPoint VERY_FAR = new ParseGeoPoint(40.7128, -74.0060);

  /** Square ~0.1 deg around Arnold. */
  private static final List<ParseGeoPoint> SQUARE = Arrays.asList(
    new ParseGeoPoint(39.00, -76.50),
    new ParseGeoPoint(39.00, -76.40),
    new ParseGeoPoint(39.10, -76.40),
    new ParseGeoPoint(39.10, -76.50));

  // ---------------------------------------------------------------- circle

  @Test
  public void circleCoversPointsWithinRadius()
  {
    // 5 miles around Arnold: CLOSE (~1 mi) is in, FAR (~26 mi) is out.
    assertTrue(covers(CIRCLE, ARNOLD, 5 * 1609.34, null, CLOSE));
    assertFalse(covers(CIRCLE, ARNOLD, 5 * 1609.34, null, FAR));
    assertFalse(covers(CIRCLE, ARNOLD, 5 * 1609.34, null, VERY_FAR));
  }

  @Test
  public void smallRapidResponseRadiusExcludesJustOverBorder()
  {
    // 1-mile radius: the historical 50-mile gate would have buzzed for FAR;
    // an explicit rapid-response circle must not.
    assertTrue(covers(CIRCLE, ARNOLD, 1609.34, null, ARNOLD));
    assertFalse(covers(CIRCLE, ARNOLD, 1609.34, null, FAR));
  }

  @Test
  public void circleModeWithoutRadiusFallsBackToLegacy()
  {
    assertTrue(covers(CIRCLE, ARNOLD, null, null, CLOSE));
    assertTrue(covers(CIRCLE, ARNOLD, null, null, FAR)); // < 50 mi
    assertFalse(covers(CIRCLE, ARNOLD, null, null, VERY_FAR));
  }

  // ------------------------------------------------------------------ area

  @Test
  public void areaPolygonIsAuthoritative()
  {
    assertTrue(covers(AREA, ARNOLD, null, SQUARE, ARNOLD));
    // Outside the boundary but well within 50 miles: boundary wins -> false.
    assertFalse(covers(AREA, ARNOLD, null, SQUARE, FAR));
    assertFalse(covers(AREA, ARNOLD, null, SQUARE, VERY_FAR));
  }

  @Test
  public void areaWithoutBoundaryUsesFallbackRadius()
  {
    assertTrue(covers(AREA, ARNOLD, 10 * 1609.34, null, CLOSE));
    assertFalse(covers(AREA, ARNOLD, 10 * 1609.34, null, FAR));
  }

  @Test
  public void areaWithNoDataFallsBackToLegacy()
  {
    // mode says area but neither boundary nor radius ever landed
    assertTrue(covers(AREA, ARNOLD, null, null, FAR));   // < 50 mi
    assertFalse(covers(AREA, ARNOLD, null, null, VERY_FAR));
  }

  // --------------------------------------------------------------- legacy

  @Test
  public void legacyCellsKeepFiftyMileDisk()
  {
    assertTrue(covers(null, ARNOLD, null, null, FAR));
    assertTrue(covers("", ARNOLD, null, null, FAR));
    assertFalse(covers(null, ARNOLD, null, null, VERY_FAR));
  }

  @Test
  public void missingInputsNeverCover()
  {
    assertFalse(covers(CIRCLE, ARNOLD, 5000.0, null, null));
    assertFalse(covers(CIRCLE, null, 5000.0, null, CLOSE));
    assertFalse(covers(null, null, null, null, null));
    // degenerate ring (fewer than 3 points) does not count as a boundary
    assertFalse(pointInPolygon(CLOSE, Collections.singletonList(ARNOLD)));
  }

  // ------------------------------------------------------ point in polygon

  @Test
  public void pointInPolygonBasic()
  {
    assertTrue(pointInPolygon(ARNOLD, SQUARE));   // inside
    assertFalse(pointInPolygon(FAR, SQUARE));     // outside
    assertFalse(pointInPolygon(VERY_FAR, SQUARE));
    // concave "L" shape: diagonal flip that a bbox test would get wrong
    List<ParseGeoPoint> ell = Arrays.asList(
      new ParseGeoPoint(0, 0),
      new ParseGeoPoint(0, 1),
      new ParseGeoPoint(1, 1),
      new ParseGeoPoint(1, 2),
      new ParseGeoPoint(2, 2),
      new ParseGeoPoint(2, 0));
    assertTrue(pointInPolygon(new ParseGeoPoint(0.5, 0.5), ell));
    // in the bounding box but in the L's missing corner (lon 1.5, lat 0.5):
    // exactly the case a bbox test would get wrong
    assertFalse(pointInPolygon(new ParseGeoPoint(0.5, 1.5), ell));
    assertTrue(pointInPolygon(new ParseGeoPoint(1.5, 1.5), ell));
  }

  @Test
  public void pointInPolygonDoesNotRequireRepeatedFirstPoint()
  {
    // GeoJSON rings repeat the first point; ours may or may not - result must
    // be identical either way.
    List<ParseGeoPoint> open = SQUARE;
    List<ParseGeoPoint> closed = Arrays.asList(
      SQUARE.get(0), SQUARE.get(1), SQUARE.get(2), SQUARE.get(3), SQUARE.get(0));
    assertEquals(pointInPolygon(FAR, open), pointInPolygon(FAR, closed));
    assertEquals(pointInPolygon(ARNOLD, open), pointInPolygon(ARNOLD, closed));
    assertTrue(pointInPolygon(ARNOLD, closed));
    assertFalse(pointInPolygon(FAR, closed));
  }
}
