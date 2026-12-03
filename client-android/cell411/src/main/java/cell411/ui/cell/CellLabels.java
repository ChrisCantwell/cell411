package cell411.ui.cell;

import com.parse.model.ParseGeoPoint;

import cell411.model.CoverageLogic;
import cell411.model.XPublicCell;
import cell411.utils.LocationUtil;
import cell411.utils.Util;

/**
 * Coverage-first labels for cell list rows: area name for jurisdiction cells,
 * explicit radius for circle cells, live distance for legacy cells that still
 * only carry a center point.
 */
public final class CellLabels
{
  private CellLabels()
  {
  }

  /**
   * @param myLocation user's current location, may be null; only legacy cells
   *                   need it (area/circle labels are self-contained)
   * @return a non-null label, possibly empty when nothing can be shown
   */
  public static String coverageLabel(XPublicCell cell, ParseGeoPoint myLocation)
  {
    if (cell == null) {
      return "";
    }
    String mode = cell.getCoverage();
    if (CoverageLogic.AREA.equals(mode)) {
      String name = cell.getAreaName();
      if (!Util.isNoE(name)) {
        return name;
      }
      Double radius = cell.getRadiusMeters();
      if (radius != null && radius > 0) {
        return LocationUtil.formatRadius(radius);
      }
      return "";
    }
    Double radius = cell.getRadiusMeters();
    if (radius != null && radius > 0) {
      return LocationUtil.formatRadius(radius);
    }
    // Legacy pre-coverage cell: live distance to its center.
    ParseGeoPoint center = cell.getLocation();
    if (myLocation != null && center != null) {
      return LocationUtil.getFormattedDistance(myLocation, center);
    }
    return "";
  }
}
