// Street-level map, mirrored from Android cell411/ui/map/MapBrowseFragment.java
// (osmdroid) with CellInfoWindow's join/view bubble. Leaflet + OSM raster tiles
// instead of osmdroid; same "© OpenStreetMap contributors" attribution.
import * as L from "./vendor/leaflet-1.9.4/leaflet.mjs";
import {
  AREA,
  LEGACY_RADIUS_MILES,
  circleRing,
  coverageLabel,
  distanceKm,
} from "./coverage.mjs";
import { listAlerts, listMapCells, listMapMemberCellIds, problemInfo, alertHeadline } from "./cell411-client.mjs";

const LEGACY_METERS = LEGACY_RADIUS_MILES * 1609.344;
const CIRCLE_SEGMENTS = 72;
const LEGACY_SEGMENTS = 96;
const COLOR_COVERAGE_STROKE = "#2196f3";
const COLOR_COVERAGE_FILL = "rgba(33, 150, 243, 0.14)";
const COLOR_LEGACY_STROKE = "rgba(130, 130, 130, 0.55)";
const COLOR_LEGACY_FILL = "rgba(100, 100, 100, 0.08)";
const COLOR_PATROL_STROKE = "#5cc2a1";
const COLOR_PATROL_FILL = "rgba(92, 194, 161, 0.17)";
const PREF_RADIUS_MODE = "cell411-web-radiusMode";
const MODE_ALL = "all";
const MODE_SELECTED = "selected";
const CLUSTER_DEG = 0.002;
const FAN_METERS = 260.0;
const GOLDEN_ANGLE = 2.3999632297;
/** sendAlert's fallback reach when the user never set patrolRadiusKm. */
const DEFAULT_PATROL_KM = 80.4672;

/**
 * @param container   element that hosts the map (position: relative)
 * @param config      Parse config for API calls
 * @param getSession   () => logged-in session (read lazily; null before login)
 * @param callbacks   { onJoinCell(cell), onViewCell(cell), onAlert(alert),
 *                      onTogglePatrol(next), onStatus(text) }
 * @param getPatrolState () => { enabled, radiusKm, center } center {latitude,longitude}|null
 * @param getUnits    () => "kms" | "miles"
 */
export function createMapView({ container, config, getSession, callbacks = {}, getPatrolState, getUnits }) {
  const session = () => getSession();
  let map = null;
  let tileLayer = null;
  let myMarker = null;
  let myAccuracy = null;
  let watchId = null;
  let myFix = null;
  const dataOverlays = [];
  let patrolLayer = null;
  let radiusMode = localStorage.getItem(PREF_RADIUS_MODE) === MODE_SELECTED ? MODE_SELECTED : MODE_ALL;
  let selectedCellId = null;
  let lastCells = null;
  let lastAlerts = null;
  let loading = false;
  const markerByCellId = new Map();
  const controls = {};
  // One automatic first view only. Each extra setView aborts in-flight tile
  // requests, and Leaflet never re-requests aborted tiles — they stay white.
  let centered = false;
  let userMoved = false;
  let centerTimer = null;
  const tileRetries = new Map();

  function autoCenter(point, zoom) {
    if (centered || userMoved) return;
    centered = true;
    if (centerTimer) {
      clearTimeout(centerTimer);
      centerTimer = null;
    }
    map.setView(point, zoom, { animate: false });
  }

  function retryTile(tile) {
    const attempt = (tileRetries.get(tile) || 0) + 1;
    if (attempt > 3) {
      tileRetries.delete(tile);
      return;
    }
    tileRetries.set(tile, attempt);
    setTimeout(() => {
      // Leaflet never retries a failed/aborted tile. Re-request it (with a
      // retry marker so the fetch is real) instead of leaving a white patch.
      const src = tile.src.split("?")[0];
      tile.src = `${src}?retry=${attempt}`;
    }, 400 * attempt);
  }

  function status(text) {
    if (callbacks.onStatus) callbacks.onStatus(text);
  }

  function units() {
    try {
      return getUnits ? getUnits() : "kms";
    } catch (_) {
      return "kms";
    }
  }

  function ensureMap() {
    if (map) return;
    map = L.map(container, {
      // Default topleft zoom buttons collide with the radius-mode FAB.
      zoomControl: false,
      worldCopyJump: true,
      // No zoom/fade animation: animated view jumps abort in-flight tiles.
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
    });
    L.control.zoom({ position: "topright" }).addTo(map);
    tileLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      // The site ships Referrer-Policy: same-origin, but OSM's tile usage
      // policy requires a Referer on tiles (osm.org/wiki/Blocked). Per-tile
      // referrerPolicy="origin" overrides the strict document policy with
      // the minimal acceptable value (origin only).
      referrerPolicy: "origin",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    tileLayer.on("tileload", (e) => tileRetries.delete(e.tile));
    tileLayer.on("tileerror", (e) => retryTile(e.tile));
    map.on("movestart", (e) => {
      if (e.originalEvent) userMoved = true;
    });
    buildControls();
  }

  function buildControls() {
    // Tap on empty map deselects (parity gap on web and Android): drop the
    // cell's ring and bubble, and close an open alert detail. Marker and FAB
    // clicks never reach here (Leaflet only fires map click when no layer
    // claimed it); the closest() guard covers popup content taps.
    map.on("click", (e) => {
      const origin = e.originalEvent?.target;
      if (origin && origin.closest && origin.closest(".map-fab, .leaflet-popup, .leaflet-control-container")) return;
      if (selectedCellId !== null) {
        selectedCellId = null;
        if (radiusMode === MODE_SELECTED) redrawData();
      }
      map.closePopup();
      if (callbacks.onMapBackground) callbacks.onMapBackground();
    });

    controls.radiusMode = document.createElement("button");
    controls.radiusMode.type = "button";
    controls.radiusMode.className = "map-fab map-fab-tl";
    // Android ic_radius_mode: coverage circle + center dot + radius line.
    controls.radiusMode.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="#fff" stroke-width="2"/><path d="M12 12h9" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="2.5" fill="#fff"/></svg>';
    controls.radiusMode.setAttribute("aria-label", "Radius mode");
    controls.radiusMode.addEventListener("click", toggleRadiusMode);

    controls.patrol = document.createElement("button");
    controls.patrol.type = "button";
    controls.patrol.className = "map-fab map-fab-bl";
    // Android img_patrol_mode: walking-person pictogram.
    controls.patrol.innerHTML = '<img src="./assets/img_patrol_mode.png" alt="">';
    controls.patrol.setAttribute("aria-label", "Patrol mode");
    controls.patrol.addEventListener("click", () => {
      const state = patrolState();
      const next = !state.enabled;
      if (callbacks.onTogglePatrol) callbacks.onTogglePatrol(next);
      status(`Patrol mode ${next ? "enabled" : "disabled"}.`);
      updatePatrolFab();
      drawPatrolRing();
    });

    controls.recenter = document.createElement("button");
    controls.recenter.type = "button";
    controls.recenter.className = "map-fab map-fab-br";
    // Android img_loc_center: location pin on a target ring.
    controls.recenter.innerHTML = '<img src="./assets/img_loc_center.png" alt="">';
    controls.recenter.setAttribute("aria-label", "Recenter map");
    controls.recenter.addEventListener("click", recenter);

    container.append(controls.radiusMode, controls.patrol, controls.recenter);
    updateRadiusFab();
    updatePatrolFab();
  }

  function patrolState() {
    try {
      return getPatrolState ? getPatrolState() : { enabled: false, radiusKm: DEFAULT_PATROL_KM, center: null };
    } catch (_) {
      return { enabled: false, radiusKm: DEFAULT_PATROL_KM, center: null };
    }
  }

  function updatePatrolFab() {
    const on = patrolState().enabled;
    controls.patrol.classList.toggle("map-fab-on", on);
    controls.patrol.setAttribute("aria-pressed", String(on));
  }

  function updateRadiusFab() {
    const all = radiusMode === MODE_ALL;
    controls.radiusMode.classList.toggle("map-fab-on", all);
    controls.radiusMode.setAttribute("aria-pressed", String(all));
    controls.radiusMode.title = all
      ? "Showing every cell's coverage (tap for selected cell only)"
      : "Showing the selected cell's coverage only (tap for all cells)";
  }

  function toggleRadiusMode() {
    radiusMode = radiusMode === MODE_ALL ? MODE_SELECTED : MODE_ALL;
    localStorage.setItem(PREF_RADIUS_MODE, radiusMode);
    status(radiusMode === MODE_ALL ? "Showing every cell's radius." : "Showing the selected cell's radius.");
    updateRadiusFab();
    redrawData();
  }

  function showRingFor(cell) {
    if (radiusMode === MODE_ALL) return true;
    return Boolean(cell.objectId) && cell.objectId === selectedCellId;
  }

  function recenter() {
    const target = myFix || patrolState().center;
    if (!target) {
      status("Location unavailable — allow location access and wait for a fix, then try again.");
      return;
    }
    map.flyTo([target.latitude, target.longitude], 15);
    drawPatrolRing();
  }

  // Cells saved at one GPS point stack into one hit target; keep the first
  // pin true and fan the rest out on a golden-angle spiral (MapBrowseFragment).
  function fanPositions(cells) {
    const n = cells.length;
    const parent = [...Array(n).keys()];
    const findRoot = (i) => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    for (let i = 0; i < n; i++) {
      const a = cells[i].location;
      if (!a) continue;
      for (let j = i + 1; j < n; j++) {
        const b = cells[j].location;
        if (!b) continue;
        const dLat = a.latitude - b.latitude;
        const dLon = a.longitude - b.longitude;
        if (Math.sqrt(dLat * dLat + dLon * dLon) < CLUSTER_DEG) parent[findRoot(j)] = findRoot(i);
      }
    }
    const positionInGroup = new Array(n).fill(0);
    const seen = new Array(n).fill(0);
    for (let i = 0; i < n; i++) positionInGroup[i] = seen[findRoot(i)]++;
    return positionInGroup;
  }

  function ringFor(cell) {
    const mode = cell.coverage;
    const radius = Number(cell.radiusMeters) || null;
    const bounds = Array.isArray(cell.bounds) ? cell.bounds : null;
    if (mode === AREA && bounds && bounds.length >= 3) {
      return { ring: bounds.map((p) => [p.latitude, p.longitude]), legacy: false };
    }
    if (cell.location && radius && radius > 0) {
      return { ring: circleRing(cell.location, radius, CIRCLE_SEGMENTS).map((p) => [p.latitude, p.longitude]), legacy: false };
    }
    if (cell.location) {
      return { ring: circleRing(cell.location, LEGACY_METERS, LEGACY_SEGMENTS).map((p) => [p.latitude, p.longitude]), legacy: true };
    }
    return null;
  }

  function cellPopup(cell, label, inCell) {
    const node = document.createElement("div");
    node.className = "map-cell-bubble";
    const title = document.createElement("strong");
    title.textContent = cell.name || cell.objectId;
    const sub = document.createElement("div");
    sub.className = "muted";
    sub.textContent = label;
    const actions = document.createElement("div");
    actions.className = "map-cell-actions";
    if (!inCell) {
      const join = document.createElement("button");
      join.type = "button";
      join.textContent = "+";
      join.title = "Join this cell";
      join.setAttribute("aria-label", "Join this cell");
      join.addEventListener("click", () => {
        map.closePopup();
        if (callbacks.onJoinCell) callbacks.onJoinCell(cell);
      });
      actions.append(join);
    }
    const view = document.createElement("button");
    view.type = "button";
    view.textContent = "👁";
    view.title = "View this cell's profile";
    view.setAttribute("aria-label", "View this cell's profile");
    view.addEventListener("click", () => {
      map.closePopup();
      if (callbacks.onViewCell) callbacks.onViewCell(cell);
    });
    actions.append(view);
    node.append(title, sub, actions);
    return node;
  }

  function alertBadge(alert) {
    const info = problemInfo(alert.problemType);
    const glyph = (info.label || "A").replace(/[^A-Za-z]/g, "")[0] || "A";
    return L.divIcon({
      className: "map-alert-badge",
      html: `<div class="map-alert-disc" style="background:${info.color}" aria-label="${info.label} alert">${glyph}</div>`,
      iconSize: [40, 40],
      iconAnchor: [20, 20],
    });
  }

  function drawOverlays(cells, alerts) {
    if (!map) return;
    lastCells = cells;
    lastAlerts = alerts;
    for (const overlay of dataOverlays) map.removeLayer(overlay);
    dataOverlays.length = 0;
    markerByCellId.clear();
    const me = myFix || patrolState().center;
    const fan = fanPositions(cells);
    cells.forEach((cell, index) => drawCell(cell, me, fan[index]));
    for (const alert of alerts) drawAlert(alert);
    drawPatrolRing();
    status(`Map: ${cells.length} cell(s), ${alerts.length} alert(s), radius mode ${radiusMode}.`);
  }

  function drawCell(cell, me, fanIndex) {
    if (!cell.location) return; // Android draws no pin without a location.
    const shape = ringFor(cell);
    if (!shape) return;
    const label = coverageLabel(cell, me, units());
    if (showRingFor(cell)) {
      const poly = L.polygon(shape.ring, {
        interactive: false, // taps fall through to the map: empty taps just close popups
        weight: shape.legacy ? 1.5 : 3,
        color: shape.legacy ? COLOR_LEGACY_STROKE : COLOR_COVERAGE_STROKE,
        fillColor: shape.legacy ? COLOR_LEGACY_FILL : COLOR_COVERAGE_FILL,
        fillOpacity: 1,
      });
      poly.addTo(map);
      dataOverlays.push(poly);
    }
    const center = cell.location;
    let pin = [center.latitude, center.longitude];
    if (fanIndex > 0) {
      const angle = fanIndex * GOLDEN_ANGLE;
      const fanRadius = FAN_METERS * Math.sqrt(fanIndex);
      let mPerLon = 111320.0 * Math.cos((center.latitude * Math.PI) / 180);
      if (mPerLon < 1) mPerLon = 1;
      pin = [
        center.latitude + (fanRadius * Math.cos(angle)) / 111320.0,
        center.longitude + (fanRadius * Math.sin(angle)) / mPerLon,
      ];
    }
    const inCell =
      (cell.membership && cell.membership.has(cell.objectId)) ||
      cell.ownerId === session()?.objectId ||
      (cell.owner && cell.owner.objectId === session()?.objectId);
    const marker = L.marker(pin, { title: cell.name || cell.objectId, riseOnHover: true });
    marker.bindPopup(cellPopup(cell, label, Boolean(inCell)));
    marker.on("click", () => {
      const same = Boolean(cell.objectId) && cell.objectId === selectedCellId;
      if (!same) {
        selectedCellId = cell.objectId;
        if (radiusMode === MODE_SELECTED) {
          // Grey mode: the selection decides which ring exists — rebuild,
          // then reopen the rebuilt marker's window (MapBrowseFragment).
          redrawData();
          const rebuilt = markerByCellId.get(selectedCellId);
          if (rebuilt) rebuilt.openPopup();
          return;
        }
      }
    });
    marker.addTo(map);
    if (cell.objectId) markerByCellId.set(cell.objectId, marker);
    dataOverlays.push(marker);
  }

  function drawAlert(alert) {
    const point = alert.location;
    if (!Number.isFinite(point?.latitude) || !Number.isFinite(point?.longitude)) return;
    const info = problemInfo(alert.problemType);
    const marker = L.marker([point.latitude, point.longitude], {
      icon: alertBadge(alert),
      title: alertHeadline(alert),
    });
    const who = alert.owner ? [alert.owner.firstName, alert.owner.lastName].filter(Boolean).join(" ") : "";
    const when = alert.createdAt ? new Date(alert.createdAt).toLocaleString() : "";
    const tooltip = document.createElement("span");
    tooltip.textContent = `${who || "Someone"} · ${[alertHeadline(alert), info.label, when].filter(Boolean).join(" · ")}`;
    marker.bindTooltip(tooltip);
    marker.on("click", () => {
      if (callbacks.onAlert) callbacks.onAlert(alert);
    });
    marker.addTo(map);
    dataOverlays.push(marker);
  }

  function redrawData() {
    if (lastCells) {
      map.closePopup();
      markerByCellId.clear();
      drawOverlays(lastCells, lastAlerts || []);
    }
  }

  function drawPatrolRing() {
    if (!map) return;
    if (patrolLayer) {
      map.removeLayer(patrolLayer);
      const index = dataOverlays.indexOf(patrolLayer);
      if (index >= 0) dataOverlays.splice(index, 1);
      patrolLayer = null;
    }
    const state = patrolState();
    if (!state.enabled) return;
    const center = myFix || state.center;
    if (!center) return; // Patrol on but no fix yet: no ring rather than a wrong one.
    const km = Number(state.radiusKm) > 0 ? Number(state.radiusKm) : DEFAULT_PATROL_KM;
    patrolLayer = L.polygon(
      circleRing(center, km * 1000.0, CIRCLE_SEGMENTS).map((p) => [p.latitude, p.longitude]),
      {
        interactive: false,
        weight: 5,
        color: COLOR_PATROL_STROKE,
        fillColor: COLOR_PATROL_FILL,
        fillOpacity: 1,
      },
    );
    patrolLayer.addTo(map);
    dataOverlays.push(patrolLayer);
  }

  function onFix(position) {
    myFix = { latitude: position.coords.latitude, longitude: position.coords.longitude };
    const accuracy = Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : 0;
    const point = [myFix.latitude, myFix.longitude];
    if (!myMarker) {
      myMarker = L.circleMarker(point, { radius: 7, color: "#1565c0", fillColor: "#1976d2", fillOpacity: 1 }).addTo(map);
      myAccuracy = L.circle(point, { radius: accuracy, color: "#1976d2", weight: 1, fillOpacity: 0.08 }).addTo(map);
      autoCenter(point, 13);
    } else {
      myMarker.setLatLng(point);
      myAccuracy.setLatLng(point).setRadius(accuracy);
    }
  }

  async function load() {
    if (!map || loading) return;
    loading = true;
    const [cellsResult, alertsResult, membersResult] = await Promise.allSettled([
      listMapCells(config, session()),
      listAlerts(config, session()),
      listMapMemberCellIds(config, session()),
    ]);
    loading = false;
    const cells = cellsResult.status === "fulfilled" ? cellsResult.value : [];
    const alerts = alertsResult.status === "fulfilled" ? alertsResult.value : (lastAlerts || []);
    const members = membersResult.status === "fulfilled" ? membersResult.value : new Set();
    for (const cell of cells) cell.membership = members;
    drawOverlays(cells, alerts);
  }

  return {
    show() {
      ensureMap();
      // The panel just became visible: size the canvas, then reload so alerts
      // issued elsewhere appear without reopening (MapBrowseFragment.onResume).
      requestAnimationFrame(() => {
        map.invalidateSize();
      });
      // One automatic first view: prefer the GPS fix (onFix centers on its
      // arrival), else the saved patrol center after a short grace period,
      // else the world view. Manual pans cancel this forever.
      if (!centered && !userMoved && !centerTimer) {
        centerTimer = setTimeout(() => {
          centerTimer = null;
          const state = patrolState();
          if (myFix) autoCenter([myFix.latitude, myFix.longitude], 13);
          else if (state.center) autoCenter([state.center.latitude, state.center.longitude], 13);
          else autoCenter([20, 0], 4);
        }, 1000);
      }
      if (watchId == null && navigator.geolocation) {
        watchId = navigator.geolocation.watchPosition(onFix, () => {}, { enableHighAccuracy: true, maximumAge: 15000 });
      }
      updatePatrolFab();
      load();
    },
    hide() {
      if (watchId != null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
    },
    reload: load,
    onPatrolChanged() {
      updatePatrolFab();
      drawPatrolRing();
    },
  };
}
