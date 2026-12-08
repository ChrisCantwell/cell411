package cell411.ui.map;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.location.Location;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.View;
import android.widget.ImageView;
import android.widget.Toast;

import androidx.core.content.ContextCompat;

import com.parse.ParseQuery;
import com.parse.model.ParseGeoPoint;
import com.parse.model.ParseObject;
import com.safearx.cell411.R;

import org.osmdroid.config.Configuration;
import org.osmdroid.config.IConfigurationProvider;
import org.osmdroid.tileprovider.tilesource.TileSourceFactory;
import org.osmdroid.util.GeoPoint;
import org.osmdroid.views.MapView;
import org.osmdroid.views.overlay.CopyrightOverlay;
import org.osmdroid.views.overlay.Marker;
import org.osmdroid.views.overlay.Overlay;
import org.osmdroid.views.overlay.Polygon;
import org.osmdroid.views.overlay.infowindow.InfoWindow;
import org.osmdroid.views.overlay.infowindow.MarkerInfoWindow;
import org.osmdroid.views.overlay.mylocation.GpsMyLocationProvider;
import org.osmdroid.views.overlay.mylocation.MyLocationNewOverlay;

import java.io.File;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import javax.annotation.Nullable;

import cell411.enums.RequestType;
import cell411.logic.LiveQueryService;
import cell411.logic.MyObserver;
import cell411.logic.rel.Rel;
import cell411.model.CoverageLogic;
import cell411.model.XAlert;
import cell411.model.XPublicCell;
import cell411.model.XUser;
import cell411.ui.alert.AlertDetailFragment;
import cell411.ui.base.BaseApp;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.ModelBaseFragment;
import cell411.ui.cell.CellDialogs;
import cell411.ui.cell.CellLabels;
import cell411.ui.cell.PublicCellMembersFragment;
import cell411.ui.widget.ProblemTypeInfo;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.collect.ValueObserver;

/**
 * Street-level map (Phase 2): OSM tiles with cell coverage polygons and
 * alert markers. Opened from a button on the Map tab's radial menu.
 */
public class MapBrowseFragment
  extends ModelBaseFragment
{
  /** Legacy cells drawn as this disk until edited (matches CoverageLogic). */
  private static final double LEGACY_METERS = CoverageLogic.LEGACY_RADIUS_MILES * 1609.344;
  private static final int CIRCLE_SEGMENTS = 72;
  private static final int LEGACY_SEGMENTS = 96;
  private static final int COLOR_COVERAGE_STROKE = Color.rgb(33, 150, 243);
  private static final int COLOR_COVERAGE_FILL = Color.argb(36, 33, 150, 243);
  private static final int COLOR_LEGACY_STROKE = Color.argb(140, 130, 130, 130);
  private static final int COLOR_LEGACY_FILL = Color.argb(20, 100, 100, 100);
  private static final String PREF_RADIUS_MODE = "radiusMode";
  /** Green disc: every cell's ring (historical behavior). */
  private static final String MODE_ALL = "all";
  /** Grey disc: only the tapped/selected cell's ring is drawn. */
  private static final String MODE_SELECTED = "selected";
  /** Cells closer than this (~220 m) are one pin pile and get fanned out. */
  private static final double CLUSTER_DEG = 0.002;
  /** Fan radius step in meters — wide enough that hit targets don't overlap. */
  private static final double FAN_METERS = 260.0;
  /** Golden angle: spiral fan-out that scales to any pile size. */
  private static final double GOLDEN_ANGLE = 2.3999632297;
  final FragmentFactory mAlertDetailFactory =
    FragmentFactory.fromClass(AlertDetailFragment.class);
  private MapView mMap;
  private MyLocationNewOverlay mMyLocation;
  /** Runs first on every tap: closes open info windows before anything reopens. */
  private Overlay mTapCloser;
  /** Overlays rebuilt on every open; chrome (copyright, me-dot) is not listed. */
  private final List<Overlay> mDataOverlays = new ArrayList<>();
  /** Bottom-left patrol toggle; its radius ring shows only while patrol is on. */
  private ImageView mFabPatrol;
  private Polygon mPatrolRing;
  private boolean mPatrolOn;
  /** Top-left radius-mode cycle: green = all cells, grey = selected only. */
  private ImageView mFabRadiusMode;
  private String mRadiusMode = MODE_ALL;
  /** Last-tapped cell; the only ring drawn while in selected mode. */
  private String mSelectedCellId;
  private Marker mSelectedMarker;
  /** Last loaded data, so selection/mode changes redraw without re-querying. */
  private List<XPublicCell> mLastCells;
  private List<XAlert> mLastAlerts;
  /** Live refresh: the audience relation fires when alerts arrive or drop. */
  private Rel mAlertsRel;
  private MyObserver mAlertsObserver;
  /** Cells Chris already belongs to — their bubbles hide the "+" button. */
  private Set<String> mMemberCellIds = new HashSet<>();
  /**
   * First GPS/network fix can land AFTER the overlay rebuild (cold open),
   * which left the patrol ring undrawn. Every fix re-centers the ring — it
   * follows the user while patrol is on and no-ops while it's off.
   */
  private ValueObserver<Location> mFixObserver;

  // Called on main only. Identity rejects work queued for a destroyed/replaced view.
  private boolean ownsMap(MapView map)
  {
    return map != null && mMap == map && isAdded() && getView() != null;
  }

  private void observeFixes()
  {
    stopObservingFixes();
    final MapView map = mMap;
    mFixObserver = (newValue, oldValue) -> ThreadUtil.onMain(() -> {
      if (ownsMap(map) && isResumed() && mPatrolOn) {
        drawPatrolRing();
        map.invalidate();
      }
    });
    BaseApp.req().getLocationService().addObserver(mFixObserver);
  }

  private void stopObservingFixes()
  {
    if (mFixObserver != null) {
      BaseApp.req().getLocationService().removeObserver(mFixObserver);
      mFixObserver = null;
    }
  }

  public MapBrowseFragment()
  {
    super(R.layout.fragment_map_browse);
  }

  @Override
  public void onViewCreated(View view, @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    Context ctx = view.getContext();
    IConfigurationProvider cfg = Configuration.getInstance();
    cfg.load(ctx, ctx.getSharedPreferences("osmdroid_cfg", Context.MODE_PRIVATE));
    cfg.setUserAgentValue(ctx.getPackageName());
    // App-owned directories: no storage permission needed.
    cfg.setOsmdroidBasePath(new File(ctx.getFilesDir(), "osmdroid"));
    File tileCache = ctx.getExternalFilesDir("osmdroid");
    if (tileCache != null) {
      cfg.setOsmdroidTileCache(tileCache);
    }

    mMap = view.findViewById(R.id.map_view);
    mMap.setTileSource(TileSourceFactory.MAPNIK);
    mMap.setMultiTouchControls(true);
    mMap.getZoomController().activate();

    // (c) OpenStreetMap contributors — the attribution Chris approved.
    CopyrightOverlay copyright = new CopyrightOverlay(ctx);
    copyright.setAlignBottom(true);
    mMap.getOverlays().add(copyright);

    mMyLocation = new MyLocationNewOverlay(new GpsMyLocationProvider(ctx), mMap);
    mMap.getOverlays().add(mMyLocation);

    // Checked FIRST on every tap (tap dispatch walks top-down, so this is
    // re-added on top in drawOverlays): close whatever window is open before
    // markers decide to (re)open theirs. Empty taps therefore dismiss the
    // last info window instead of leaving it stuck on screen.
    mTapCloser = new Overlay() {
      @Override
      public boolean onSingleTapConfirmed(MotionEvent e, MapView map)
      {
        InfoWindow.closeAllInfoWindowsOn(map);
        deselectCell();
        return false;
      }
    };

    mMap.getController().setZoom(4.0);
    ParseGeoPoint me = BaseApp.req().getLocationService().getParseGeoPoint();
    if (me != null) {
      mMap.getController().setCenter(toGeo(me));
      mMap.getController().setZoom(13.0);
    }

    view.findViewById(R.id.img_map_recenter).setOnClickListener(this::recenter);

    // Ride hailing (Phase 3): 'Request a ride' entry point, hidden entirely
    // when the feature flag is off.
    View btnRequestRide = view.findViewById(R.id.btn_request_ride);
    btnRequestRide.setVisibility(cell411.config.ConfigDepot.RIDE_HAILING_ENABLED
      ? View.VISIBLE : View.GONE);
    btnRequestRide.setOnClickListener(v ->
      push(cell411.ui.base.FragmentFactory.fromClass(
        cell411.ui.ride.RideRequestFragment.class)));

    mFabPatrol = view.findViewById(R.id.img_map_patrol);
    mFabPatrol.setOnClickListener(this::togglePatrol);
    mPatrolOn = XUser.reqCurrentUser().getPatrolMode();
    updatePatrolFab();

    mFabRadiusMode = view.findViewById(R.id.img_map_radius_mode);
    mFabRadiusMode.setOnClickListener(this::toggleRadiusMode);
    mRadiusMode = BaseApp.req().getAppPrefs()
      .getString(PREF_RADIUS_MODE, MODE_ALL);
    updateRadiusFab();

    // Alert markers live-refresh off the audience relation (same source the
    // Alerts tab observes). Registration happens here, notification below.
    mAlertsRel = LiveQueryService.req().getRelationWatcher().getAudienceAlerts();
    final MapView map = mMap;
    mAlertsObserver = (observable, arg) -> ThreadUtil.onMain(() -> {
      if (ownsMap(map)) {
        ThreadUtil.onExec(() -> loadOverlays(map));
      }
    });
    mAlertsRel.addObserver(mAlertsObserver);
  }

  @Override
  public void onDestroyView()
  {
    stopObservingFixes();
    if (mAlertsRel != null && mAlertsObserver != null) {
      mAlertsRel.deleteObserver(mAlertsObserver);
    }
    mAlertsRel = null;
    mAlertsObserver = null;
    if (mMyLocation != null) mMyLocation.disableMyLocation();
    if (mMap != null) {
      InfoWindow.closeAllInfoWindowsOn(mMap);
      mMap.onDetach();
    }
    mMap = null;
    mMyLocation = null;
    mPatrolRing = null;
    mSelectedMarker = null;
    mTapCloser = null;
    mFabPatrol = null;
    mFabRadiusMode = null;
    mDataOverlays.clear();
    super.onDestroyView();
  }

  private void recenter(View ignored)
  {
    GeoPoint target = mMyLocation != null ? mMyLocation.getMyLocation() : null;
    if (target == null) {
      ParseGeoPoint me = BaseApp.req().getLocationService().getParseGeoPoint();
      if (me != null) {
        target = toGeo(me);
      }
    }
    if (target == null) {
      showAlertDialog("Location unavailable",
        "Enable Location and allow location access, then wait for a GPS fix.");
      return;
    }
    mMap.getController().animateTo(target);
    mMap.getController().setZoom(15.0);
    drawPatrolRing();
  }

  private void loadOverlays(MapView map)
  {
    List<XPublicCell> cells = new ArrayList<>();
    List<XAlert> alerts = new ArrayList<>();
    try {
      ParseQuery<XPublicCell> query = XPublicCell.q();
      query.setLimit(500);
      query.include("owner");
      query.orderByDescending("createdAt");
      cells.addAll(query.find());
    } catch (Exception ignored) {
      // Whatever loaded stays visible; the map still renders.
    }
    try {
      // The alert watcher's live aggregate never populated for the map —
      // alerts showed in the Alerts tab but never rendered here (its list
      // runs this same direct query). Owner OR audience covers issued and
      // received alerts, exactly like the tab.
      XUser user = XUser.reqCurrentUser();
      ParseQuery<XAlert> owned = ParseQuery.getQuery(XAlert.class);
      owned.whereEqualTo("owner", user);
      ParseQuery<XAlert> received = ParseQuery.getQuery(XAlert.class);
      received.whereEqualTo("audience", user);
      alerts.addAll(ParseQuery.or(owned, received)
        .include("owner")
        .orderByDescending("createdAt")
        .setLimit(50)
        .find());
    } catch (Exception ignored) {
      // Alert markers are additive; cells alone still make the map useful.
    }
    try {
      // Membership lives in a Parse Relation (not an inline array), so ask
      // the same way the Cells list does: cells whose members relation
      // contains me. Failures just leave "+" visible; the server judges.
      XUser user = XUser.reqCurrentUser();
      if (user != null) {
        ParseQuery<XPublicCell> joined = XPublicCell.q();
        joined.whereEqualTo("members", user);
        joined.setLimit(100);
        Set<String> memberIds = new HashSet<>();
        for (XPublicCell memberCell : joined.find()) {
          if (memberCell.getObjectId() != null) {
            memberIds.add(memberCell.getObjectId());
          }
        }
        mMemberCellIds = memberIds;
      }
    } catch (Exception ignored) {
      // Membership only hides the "+"; showing it falls back to the server.
    }
    List<XPublicCell> finalCells = cells;
    List<XAlert> finalAlerts = alerts;
    ThreadUtil.onMain(() -> {
      if (ownsMap(map)) drawOverlays(finalCells, finalAlerts);
    });
  }

  private void drawOverlays(List<XPublicCell> cells, List<XAlert> alerts)
  {
    if (mMap == null) {
      return;
    }
    mLastCells = cells;
    mLastAlerts = alerts;
    mSelectedMarker = null;
    for (Overlay overlay : mDataOverlays) {
      mMap.getOverlays().remove(overlay);
    }
    mDataOverlays.clear();
    ParseGeoPoint me = BaseApp.req().getLocationService().getParseGeoPoint();
    int[] fan = fanPositions(cells);
    for (int i = 0; i < cells.size(); i++) {
      drawCell(cells.get(i), me, fan[i]);
    }
    for (XAlert alert : alerts) {
      drawAlert(alert);
    }
    drawPatrolRing();
    android.util.Log.i("Cell411", "overlays: cells=" + cells.size()
      + " alerts=" + alerts.size() + " mode=" + mRadiusMode);
    // Keep the closer on top of the stack: dispatch starts at the top, so it
    // must run before the coverage polygons, which blanket the whole screen.
    mMap.getOverlays().remove(mTapCloser);
    mMap.getOverlays().add(mTapCloser);
    mMap.invalidate();
  }

  /**
   * Cells saved at the same GPS point stack into one hit target (Chris saw
   * four pins at one location, every tap hitting the top one). Returns each
   * cell's index within its co-located group; 0 keeps the true position and
   * the rest fan out on a spiral so each pin is independently tappable.
   */
  private static int[] fanPositions(List<XPublicCell> cells)
  {
    int n = cells.size();
    int[] parent = new int[n];
    for (int i = 0; i < n; i++) {
      parent[i] = i;
    }
    for (int i = 0; i < n; i++) {
      ParseGeoPoint a = cells.get(i).getLocation();
      if (a == null) continue;
      for (int j = i + 1; j < n; j++) {
        ParseGeoPoint b = cells.get(j).getLocation();
        if (b == null) continue;
        double dLat = a.getLatitude() - b.getLatitude();
        double dLon = a.getLongitude() - b.getLongitude();
        if (Math.sqrt(dLat * dLat + dLon * dLon) < CLUSTER_DEG) {
          parent[findRoot(parent, j)] = findRoot(parent, i);
        }
      }
    }
    int[] positionInGroup = new int[n];
    int[] seen = new int[n];
    for (int i = 0; i < n; i++) {
      positionInGroup[i] = seen[findRoot(parent, i)]++;
    }
    return positionInGroup;
  }

  private static int findRoot(int[] parent, int i)
  {
    while (parent[i] != i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }

  private void drawCell(XPublicCell cell, ParseGeoPoint me, int fanIndex)
  {
    ParseGeoPoint loc = cell.getLocation();
    if (loc == null) {
      return;
    }
    GeoPoint center = toGeo(loc);
    String mode = cell.getCoverage();
    Double radius = cell.getRadiusMeters();
    List<ParseGeoPoint> bounds = cell.getBounds();
    boolean legacy = false;
    List<GeoPoint> ring;
    if (CoverageLogic.AREA.equals(mode) && bounds != null && bounds.size() >= 3) {
      ring = new ArrayList<>(bounds.size() + 1);
      for (ParseGeoPoint point : bounds) {
        ring.add(toGeo(point));
      }
    } else if (radius != null && radius > 0) {
      ring = circle(center, radius, CIRCLE_SEGMENTS);
    } else {
      ring = circle(center, LEGACY_METERS, LEGACY_SEGMENTS);
      legacy = true;
    }
    String label = CellLabels.coverageLabel(cell, me);

    // Green mode draws every ring; grey mode draws only the selected cell's.
    if (showRingFor(cell)) {
      Polygon poly = new Polygon(mMap);
      poly.setPoints(ring);
      poly.setTitle(cell.getName());
      poly.setSubDescription(label);
      poly.setStrokeWidth(legacy ? 1.5f : 3f);
      poly.setStrokeColor(legacy ? COLOR_LEGACY_STROKE : COLOR_COVERAGE_STROKE);
      poly.setFillColor(legacy ? COLOR_LEGACY_FILL : COLOR_COVERAGE_FILL);
      // Coverage disks span the screen, so every tap outside a marker lands
      // on a polygon. Without a listener osmdroid opens the polygon's SHARED
      // info window (stale content — this was the "always Test1 Cell" phantom).
      // Return false: swallow nothing, show nothing, let the closer run.
      poly.setOnClickListener((p, map, at) -> false);
      mMap.getOverlays().add(poly);
      mDataOverlays.add(poly);
    }

    // Fan the pin off the true center when it shares the point with others;
    // the coverage ring itself stays centered on the real location.
    GeoPoint pin = center;
    if (fanIndex > 0) {
      double angle = fanIndex * GOLDEN_ANGLE;
      double fanRadius = FAN_METERS * Math.sqrt(fanIndex);
      double mPerLon = 111320.0 * Math.cos(Math.toRadians(center.getLatitude()));
      if (mPerLon < 1) {
        mPerLon = 1;
      }
      pin = new GeoPoint(
        center.getLatitude() + fanRadius * Math.cos(angle) / 111320.0,
        center.getLongitude() + fanRadius * Math.sin(angle) / mPerLon);
    }
    Marker marker = new Marker(mMap);
    marker.setPosition(pin);
    marker.setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM);
    marker.setTitle(cell.getName());
    marker.setSubDescription(label);
    boolean inCell = cell.getObjectId() != null
      && mMemberCellIds.contains(cell.getObjectId());
    try {
      XUser currentUser = XUser.reqCurrentUser();
      Object owner = cell.get("owner");
      if (currentUser != null && currentUser.getObjectId() != null
        && owner instanceof ParseObject
        && currentUser.getObjectId().equals(((ParseObject) owner).getObjectId())) {
        inCell = true;
      }
    } catch (Exception ignored) {
      // Owner pointer unreadable: membership set alone decides.
    }
    // Own window instance per marker: Marker's default is shared statically
    // across all markers, which can show another marker's content. The custom
    // bubble adds Chris's two actions: "+" joins, the eye opens the profile.
    marker.setInfoWindow(new CellInfoWindow(
      R.layout.map_cell_bubble, mMap, cell, inCell,
      new CellInfoWindow.Listener()
      {
        @Override
        public void onJoinCell(XPublicCell target)
        {
          joinCellFromMap(target);
        }

        @Override
        public void onViewCell(XPublicCell target)
        {
          viewCellProfile(target);
        }
      }));
    if (cell.getObjectId() != null
      && cell.getObjectId().equals(mSelectedCellId)) {
      mSelectedMarker = marker;
    }
    marker.setOnMarkerClickListener((mk, map) -> {
      // Close others first: each marker owns its window instance now, so
      // without this every visited pin would leave its window stacked up.
      InfoWindow.closeAllInfoWindowsOn(map);
      boolean same = cell.getObjectId() != null
        && cell.getObjectId().equals(mSelectedCellId);
      if (!same) {
        mSelectedCellId = cell.getObjectId();
        if (MODE_SELECTED.equals(mRadiusMode)) {
          // Grey mode: the selection decides which ring exists — rebuild
          // (drawCell reselects mSelectedMarker), then reopen its new window.
          redrawData();
          if (mSelectedMarker != null) {
            mSelectedMarker.showInfoWindow();
          }
          return true;
        }
      }
      mk.showInfoWindow();
      return true;
    });
    mMap.getOverlays().add(marker);
    mDataOverlays.add(marker);
  }

  /** "+" button: same join request the Cells list sends. */
  private void joinCellFromMap(XPublicCell cell)
  {
    // JSONCallback (not the plain listener): the cloud function returns
    // success:false inside a 200 result for duplicates/pending/member —
    // the plain callback would toast "request sent" over the real answer.
    BaseApp.getDataServer().handleRequest(
      RequestType.CellJoinRequest, cell, null,
      (success, json) -> ThreadUtil.onMain(() ->
      {
        String msg = json == null ? "" : json.optString("message");
        boolean ok = json != null
          && json.optBoolean("success", success);
        if (msg == null || msg.isEmpty()) {
          msg = ok
            ? "A request has been sent to the owner of cell "
              + cell.getName()
            : "Cell join request failed";
        }
        // Direct Toast, like the radius-mode toasts: BaseApp.realShowToast
        // silently no-ops here (activity-tracker path), which ate the first
        // join confirmation on-device.
        Context ctx = getContext();
        if (ctx != null) {
          Toast.makeText(ctx, msg, Toast.LENGTH_SHORT).show();
        }
      }));
  }

  /** Eyeball button: the cell's profile page (same screen search opens). */
  private void viewCellProfile(XPublicCell cell)
  {
    if (cell.getObjectId() == null) {
      return;
    }
    FragmentFactory factory =
      FragmentFactory.fromClass(PublicCellMembersFragment.class);
    factory.setObjectId(cell.getObjectId());
    push(factory);
  }

  private void drawAlert(XAlert alert)
  {
    ParseGeoPoint loc = alert.getLocation();
    if (loc == null) {
      return;
    }
    Marker marker = new Marker(mMap);
    marker.setPosition(toGeo(loc));
    marker.setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM);
    marker.setTitle(alert.getProblemType() == null
      ? "Alert" : alert.getProblemType().toString());
    marker.setInfoWindow(new MarkerInfoWindow(
      org.osmdroid.library.R.layout.bonuspack_bubble, mMap));
    StringBuilder detail = new StringBuilder();
    if (alert.getEntityName() != null) {
      detail.append(alert.getEntityName());
    }
    if (alert.getFormatCreatedAt() != null) {
      if (detail.length() > 0) {
        detail.append(" · ");
      }
      detail.append(alert.getFormatCreatedAt());
    }
    marker.setSubDescription(detail.toString());
    // Badge = problem-type circle + glyph, same artwork as the Alerts tab
    // rows (the colored disc Chris recognizes per alert type).
    ProblemTypeInfo info = alert.getProblemType() == null
      ? null
      : ProblemTypeInfo.valueOf(alert.getProblemType().ordinal());
    Drawable badge = buildAlertBadge(info);
    if (badge != null) {
      marker.setIcon(badge);
      marker.setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_CENTER);
    }
    marker.setOnMarkerClickListener((mk, map) -> {
      InfoWindow.closeAllInfoWindowsOn(map);
      mAlertDetailFactory.setObjectId(alert.getObjectId());
      push(mAlertDetailFactory);
      return true;
    });
    mMap.getOverlays().add(marker);
    mDataOverlays.add(marker);
  }

  /** Composites the alert-type circle and glyph into one marker bitmap. */
  private Drawable buildAlertBadge(ProblemTypeInfo info)
  {
    Context ctx = getContext();
    if (ctx == null || info == null) {
      return null;
    }
    Drawable bg = ContextCompat.getDrawable(ctx, info.getBGDrawable());
    Drawable fg = ContextCompat.getDrawable(ctx, info.getImageRes());
    if (bg == null || fg == null) {
      return null;
    }
    int density = ctx.getResources().getDisplayMetrics().densityDpi;
    int size = 40 * density / 160;
    int pad = size / 5;
    Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
    Canvas canvas = new Canvas(bitmap);
    bg.setBounds(0, 0, size, size);
    bg.draw(canvas);
    int avail = size - 2 * pad;
    int iw = Math.max(fg.getIntrinsicWidth(), 1);
    int ih = Math.max(fg.getIntrinsicHeight(), 1);
    float scale = Math.min((float) avail / iw, (float) avail / ih);
    int w = Math.round(iw * scale);
    int h = Math.round(ih * scale);
    int left = pad + (avail - w) / 2;
    int top = pad + (avail - h) / 2;
    fg.setBounds(left, top, left + w, top + h);
    fg.draw(canvas);
    return new BitmapDrawable(ctx.getResources(), bitmap);
  }

  /**
   * Toggles patrol mode server-side and swaps the map's patrol ring on/off.
   * Same persistence guard as SettingsFragment.setPatrolModeEnabled.
   */
  private void togglePatrol(View ignored)
  {
    XUser user = XUser.reqCurrentUser();
    mPatrolOn = !mPatrolOn;
    if (mPatrolOn != user.getPatrolMode()) {
      user.put("patrolMode", mPatrolOn);
      ThreadUtil.onExec(user::save);
    }
    Toast.makeText(getContext(),
      getString(R.string.patrol_mode) +
        (mPatrolOn ? " enabled" : " disabled"),
      Toast.LENGTH_SHORT).show();
    updatePatrolFab();
    drawPatrolRing();
    mMap.invalidate();
  }

  private void updatePatrolFab()
  {
    if (mFabPatrol == null) {
      return;
    }
    int color = ContextCompat.getColor(requireContext(),
      mPatrolOn ? R.color.colorAccent : R.color.grey);
    mFabPatrol.getBackground().setTintList(ColorStateList.valueOf(color));
  }

  /**
   * Cycles radius mode: green = every cell's ring (the historical map),
   * grey = only the selected cell's ring. Persisted like the unit choice.
   */
  private void toggleRadiusMode(View ignored)
  {
    mRadiusMode = MODE_ALL.equals(mRadiusMode) ? MODE_SELECTED : MODE_ALL;
    BaseApp.req().getAppPrefs().edit()
      .putString(PREF_RADIUS_MODE, mRadiusMode).apply();
    Toast.makeText(getContext(),
      getString(MODE_ALL.equals(mRadiusMode)
        ? R.string.radius_mode_all : R.string.radius_mode_selected),
      Toast.LENGTH_SHORT).show();
    updateRadiusFab();
    redrawData();
  }

  private void updateRadiusFab()
  {
    if (mFabRadiusMode == null) {
      return;
    }
    int color = ContextCompat.getColor(requireContext(),
      MODE_ALL.equals(mRadiusMode) ? R.color.colorAccent : R.color.grey);
    mFabRadiusMode.getBackground().setTintList(ColorStateList.valueOf(color));
  }

  /**
   * Rebuilds data overlays from the last load (selection/mode changes).
   * Closes windows first: a toggle leaves the old marker's info window
   * floating over the rebuilt stack (stale anchor).
   */
  /** Empty-map tap: drop the selected cell so its ring disappears (parity
   *  with the web client). A marker tapped in the same gesture re-selects
   *  below us. The redraw is posted because tap dispatch is still iterating
   *  the overlay list that redrawData() replaces; the marker path can redraw
   *  inline only because it consumes the tap and dispatch returns at once. */
  private void deselectCell()
  {
    if (mSelectedCellId == null) {
      return;
    }
    mSelectedCellId = null;
    if (MODE_SELECTED.equals(mRadiusMode)) {
      mMap.post(this::redrawData);
    }
  }

  private void redrawData()
  {
    if (ownsMap(mMap) && mLastCells != null) {
      InfoWindow.closeAllInfoWindowsOn(mMap);
      drawOverlays(mLastCells, mLastAlerts);
    }
  }

  private boolean showRingFor(XPublicCell cell)
  {
    if (MODE_ALL.equals(mRadiusMode)) {
      return true;
    }
    return cell.getObjectId() != null
      && cell.getObjectId().equals(mSelectedCellId);
  }

  /**
   * Patrol radius ring (patrolModeRadius pref, stored in km -> meters)
   * around the current position — drawn ONLY while patrol mode is on,
   * so at rest the screen shows just coverage rings and the GPS halo.
   */
  private void drawPatrolRing()
  {
    if (!ownsMap(mMap)) {
      android.util.Log.i("Cell411", "patrolRing: no map");
      return;
    }
    if (mPatrolRing != null) {
      mMap.getOverlays().remove(mPatrolRing);
      mDataOverlays.remove(mPatrolRing);
      mPatrolRing = null;
    }
    if (!mPatrolOn) {
      android.util.Log.i("Cell411", "patrolRing: off");
      return;
    }
    GeoPoint center = mMyLocation != null ? mMyLocation.getMyLocation() : null;
    String src = "overlay";
    if (center == null) {
      ParseGeoPoint me = BaseApp.req().getLocationService().getParseGeoPoint();
      if (me != null) {
        center = toGeo(me);
        src = "service";
      }
    }
    if (center == null) {
      // Patrol on but no fix yet: no ring rather than a wrong one.
      android.util.Log.i("Cell411", "patrolRing: no center");
      return;
    }
    double km = BaseApp.req().getAppPrefs().getInt("patrolModeRadius", 50);
    Polygon ring = new Polygon(mMap);
    ring.setPoints(circle(center, km * 1000.0, CIRCLE_SEGMENTS));
    ring.setStrokeWidth(5f);
    ring.setStrokeColor(
      ContextCompat.getColor(mMap.getContext(), R.color.colorAccent));
    ring.setFillColor(Color.argb(44, 0x5c, 0xc2, 0xa1));
    // Same swallow-rule as coverage polygons: return false, show nothing,
    // let the tap closer dismiss open windows.
    ring.setOnClickListener((p, map, at) -> false);
    mMap.getOverlays().add(ring);
    mDataOverlays.add(ring);
    mPatrolRing = ring;
    android.util.Log.i("Cell411", "patrolRing: DREW src=" + src + " center="
      + center + " km=" + km + " zoom=" + mMap.getZoomLevel()
      + " overlays=" + mMap.getOverlays().size());
  }

  /** Even ring around center approximating a coverage circle. */
  private static List<GeoPoint> circle(GeoPoint center, double radiusMeters, int segments)
  {
    List<GeoPoint> ring = new ArrayList<>(segments + 1);
    double metersPerLat = 111320.0;
    double metersPerLon = 111320.0 * Math.cos(Math.toRadians(center.getLatitude()));
    if (metersPerLon < 1) {
      metersPerLon = 1;
    }
    for (int i = 0; i < segments; i++) {
      double angle = 2 * Math.PI * i / segments;
      double lat = center.getLatitude() + radiusMeters * Math.sin(angle) / metersPerLat;
      double lon = center.getLongitude() + radiusMeters * Math.cos(angle) / metersPerLon;
      ring.add(new GeoPoint(lat, lon));
    }
    return ring;
  }

  private static GeoPoint toGeo(ParseGeoPoint point)
  {
    return new GeoPoint(point.getLatitude(), point.getLongitude());
  }

  @Override
  public void onResume()
  {
    super.onResume();
    if (mMap != null) {
      mMap.onResume();
      observeFixes();
    }
    if (mMyLocation != null) {
      mMyLocation.enableMyLocation();
    }
    // Every return to the Map tab reloads overlays, so alerts issued while
    // Chris was on another tab appear without reopening the map.
    if (mMap != null) {
      final MapView map = mMap;
      ThreadUtil.onExec(() -> loadOverlays(map));
    }
  }

  @Override
  public void onPause()
  {
    stopObservingFixes();
    if (mMyLocation != null) {
      mMyLocation.disableMyLocation();
    }
    if (mMap != null) {
      mMap.onPause();
    }
    super.onPause();
  }
}
