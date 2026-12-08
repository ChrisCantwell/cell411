package cell411.ui.ride;

import android.content.Context;

import com.parse.model.ParseGeoPoint;
import com.safearx.cell411.R;

import org.osmdroid.config.Configuration;
import org.osmdroid.config.IConfigurationProvider;
import org.osmdroid.tileprovider.tilesource.TileSourceFactory;
import org.osmdroid.util.GeoPoint;
import org.osmdroid.views.MapView;
import org.osmdroid.views.overlay.CopyrightOverlay;
import org.osmdroid.views.overlay.Marker;

import java.io.File;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.model.RidePricing;

/**
 * Shared osmdroid plumbing for the ride screens (same setup as
 * MapBrowseFragment): app-owned tile cache, (c) attribution, static
 * pickup/drop markers and a bounding auto-zoom.
 */
public final class RideMapHelper
{
  private RideMapHelper()
  {
    assert false;
  }

  /** Idempotent osmdroid configuration; safe to call from every screen. */
  public static void setup(@Nonnull Context ctx)
  {
    IConfigurationProvider cfg = Configuration.getInstance();
    cfg.load(ctx, ctx.getSharedPreferences("osmdroid_cfg", Context.MODE_PRIVATE));
    cfg.setUserAgentValue(ctx.getPackageName());
    cfg.setOsmdroidBasePath(new File(ctx.getFilesDir(), "osmdroid"));
    File tileCache = ctx.getExternalFilesDir("osmdroid");
    if (tileCache != null) {
      cfg.setOsmdroidTileCache(tileCache);
    }
  }

  /** Tile source + attribution only; callers add their own markers. */
  public static void initMap(@Nonnull MapView map)
  {
    Context ctx = map.getContext();
    setup(ctx);
    map.setTileSource(TileSourceFactory.MAPNIK);
    map.setMultiTouchControls(true);
    map.getZoomController().activate();
    CopyrightOverlay copyright = new CopyrightOverlay(ctx);
    copyright.setAlignBottom(true);
    map.getOverlays().add(copyright);
  }

  public static GeoPoint toGeo(@Nonnull ParseGeoPoint point)
  {
    return new GeoPoint(point.getLatitude(), point.getLongitude());
  }

  /** Non-draggable labeled pin (pickup/drop preview on read-only maps). */
  public static Marker marker(@Nonnull MapView map, @Nonnull GeoPoint point,
                              @Nonnull String title)
  {
    Marker marker = new Marker(map);
    marker.setPosition(point);
    marker.setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM);
    marker.setTitle(title);
    return marker;
  }

  /** Route preview: pickup and drop pins labeled from the map's context. */
  public static void showRoute(@Nonnull MapView map,
                               @Nullable ParseGeoPoint pickup,
                               @Nullable ParseGeoPoint drop)
  {
    java.util.Iterator<org.osmdroid.views.overlay.Overlay> it =
      map.getOverlays().iterator();
    while (it.hasNext()) {
      if (it.next() instanceof Marker) {
        it.remove();
      }
    }
    int count = 0;
    GeoPoint pick = null;
    GeoPoint dest = null;
    if (pickup != null) {
      pick = toGeo(pickup);
      map.getOverlays()
        .add(marker(map, pick, map.getContext().getString(R.string.ride_pickup)));
      count++;
    }
    if (drop != null) {
      dest = toGeo(drop);
      map.getOverlays()
        .add(marker(map, dest, map.getContext().getString(R.string.ride_drop)));
      count++;
    }
    if (count == 2 && pick != null && dest != null) {
      zoomTo(map, pick, dest);
    } else if (pick != null) {
      map.getController().setCenter(pick);
      map.getController().setZoom(15.0);
    } else if (dest != null) {
      map.getController().setCenter(dest);
      map.getController().setZoom(15.0);
    }
    map.invalidate();
  }

  /** Centers on the midpoint and picks a zoom from the pair's span. */
  public static void zoomTo(@Nonnull MapView map, @Nonnull GeoPoint first,
                            @Nonnull GeoPoint second)
  {
    map.getController().setCenter(new GeoPoint(
      (first.getLatitude() + second.getLatitude()) / 2,
      (first.getLongitude() + second.getLongitude()) / 2));
    double span = RidePricing.distanceMeters(first.getLatitude(),
      first.getLongitude(), second.getLatitude(), second.getLongitude());
    double zoom;
    if (span < 500) {
      zoom = 16;
    } else if (span < 2000) {
      zoom = 14;
    } else if (span < 10000) {
      zoom = 12;
    } else if (span < 50000) {
      zoom = 10;
    } else {
      zoom = 8;
    }
    map.getController().setZoom(zoom);
  }

  /** Geo intent target for the Navigate buttons (external map apps). */
  public static String geoUri(@Nonnull ParseGeoPoint point)
  {
    return "geo:" + point.getLatitude() + "," + point.getLongitude()
           + "?q=" + point.getLatitude() + "," + point.getLongitude();
  }

  /** Safe lifecycle pairing for pushed map fragments. */
  public static void detach(@Nullable MapView map)
  {
    if (map != null) {
      map.onDetach();
    }
  }
}
