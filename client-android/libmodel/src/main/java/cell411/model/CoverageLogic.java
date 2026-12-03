package cell411.model;

import com.parse.model.ParseGeoPoint;

import java.util.List;

/**
 * Pure coverage math for public cells: does a given location fall inside the
 * area a cell covers?
 *
 * Coverage modes (stored in the PublicCell "coverage" key):
 * - "circle": center (location) + radiusMeters. The rapid-response case: a
 *   center point and a radius the owner explicitly chose.
 * - "area": jurisdictional boundary (bounds = ring of GeoPoints). When the
 *   lookup produced no boundary, radiusMeters around the lookup's center
 *   serves as the fallback.
 * - absent: legacy cells created before coverage existed keep the historical
 *   50-mile disk around their center until their owner edits them.
 *
 * Kept free of ParseObject so it is trivially unit-testable on the JVM.
 */
public final class CoverageLogic
{
  public static final String CIRCLE = "circle";
  public static final String AREA = "area";
  /** Historical hard-coded gate in NotificationAgent, kept only for legacy cells. */
  public static final double LEGACY_RADIUS_MILES = 50.0;

  private CoverageLogic()
  {
  }

  /**
   * @param mode        coverage mode, or null/empty for legacy cells
   * @param center      cell center (location), may be null
   * @param radiusMeters explicit radius, null when the cell has none
   * @param ring        boundary ring for area mode, null when unavailable
   * @param me          location to test, may be null
   */
  public static boolean covers(String mode,
                               ParseGeoPoint center,
                               Double radiusMeters,
                               List<ParseGeoPoint> ring,
                               ParseGeoPoint me)
  {
    if (me == null) {
      return false;
    }
    boolean area = AREA.equals(mode);
    if (area && ring != null && ring.size() >= 3) {
      // A boundary is authoritative: inside covers, outside does not - even
      // when the point would have fallen inside the legacy 50-mile disk.
      return pointInPolygon(me, ring);
    }
    if ((CIRCLE.equals(mode) || area) &&
      center != null && radiusMeters != null && radiusMeters > 0) {
      return center.distanceInKilometersTo(me) * 1000.0 <= radiusMeters;
    }
    // Legacy: no usable coverage data -> historical 50-mile disk.
    if (center == null) {
      return false;
    }
    return center.distanceInMilesTo(me) < LEGACY_RADIUS_MILES;
  }

  /** Ray-casting point-in-polygon on lon/lat. Ring need not repeat first point. */
  public static boolean pointInPolygon(ParseGeoPoint p, List<ParseGeoPoint> ring)
  {
    if (p == null || ring == null || ring.size() < 3) {
      return false;
    }
    double x = p.getLongitude();
    double y = p.getLatitude();
    boolean inside = false;
    int n = ring.size();
    for (int i = 0, j = n - 1; i < n; j = i++) {
      ParseGeoPoint pi = ring.get(i);
      ParseGeoPoint pj = ring.get(j);
      double xi = pi.getLongitude(), yi = pi.getLatitude();
      double xj = pj.getLongitude(), yj = pj.getLatitude();
      if ((yi > y) != (yj > y) &&
        x < (xj - xi) * (y - yi) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  }
}
