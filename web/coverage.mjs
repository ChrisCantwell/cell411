// Pure coverage math and labels, mirrored from the Android client:
// libmodel/.../model/CoverageLogic.java, ui/cell/CellLabels.java and
// utils/LocationUtil.java formatting. Keep the three in step.

export const CIRCLE = "circle";
export const AREA = "area";
/** Historical hard-coded gate in sendAlert, kept only for legacy cells. */
export const LEGACY_RADIUS_MILES = 50.0;

/** Ray-casting point-in-polygon on lon/lat. Ring need not repeat first point. */
export function pointInPolygon(point, ring) {
  if (!point || !ring || ring.length < 3) return false;
  const x = point.longitude;
  const y = point.latitude;
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pi = ring[i];
    const pj = ring[j];
    const xi = pi.longitude, yi = pi.latitude;
    const xj = pj.longitude, yj = pj.latitude;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Great-circle distance in kilometers. */
export function distanceKm(from, to) {
  const radians = (value) => (value * Math.PI) / 180;
  const dLat = radians(to.latitude - from.latitude);
  const dLon = radians(to.longitude - from.longitude);
  const start = radians(from.latitude);
  const end = radians(to.latitude);
  const haversine =
    Math.sin(dLat / 2) ** 2 + Math.cos(start) * Math.cos(end) * Math.sin(dLon / 2) ** 2;
  return 6371.0 * 2 * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

/**
 * Does `me` fall inside this cell's coverage?
 * - "circle": center (location) + radiusMeters.
 * - "area": boundary ring (bounds); radiusMeters fallback when no ring.
 * - absent: legacy 50-mile disk around the center.
 */
export function covers(mode, center, radiusMeters, ring, me) {
  if (!me) return false;
  const area = mode === AREA;
  if (area && ring && ring.length >= 3) return pointInPolygon(me, ring);
  if ((mode === CIRCLE || area) && center && radiusMeters > 0) {
    return distanceKm(center, me) * 1000.0 <= radiusMeters;
  }
  if (!center) return false;
  return distanceKm(center, me) / 1.609344 < LEGACY_RADIUS_MILES;
}

/** Even ring of {latitude, longitude} points approximating a coverage circle. */
export function circleRing(center, radiusMeters, segments = 72) {
  const ring = [];
  const metersPerLat = 111320.0;
  let metersPerLon = 111320.0 * Math.cos((center.latitude * Math.PI) / 180);
  if (metersPerLon < 1) metersPerLon = 1;
  for (let i = 0; i < segments; i++) {
    const angle = (2 * Math.PI * i) / segments;
    ring.push({
      latitude: center.latitude + (radiusMeters * Math.sin(angle)) / metersPerLat,
      longitude: center.longitude + (radiusMeters * Math.cos(angle)) / metersPerLon,
    });
  }
  return ring;
}

/** LocationUtil.formatRadius: "≤ 7 km" / "≤ 500 m" / "≤ 5 mi". */
export function formatRadius(meters, metric = "kms") {
  if (metric === "kms") {
    if (meters >= 1000) return `≤ ${(meters / 1000.0).toFixed(0)} km`;
    return `≤ ${Math.round(meters)} m`;
  }
  const miles = meters / 1609.34;
  if (miles >= 1) return `≤ ${miles.toFixed(0)} mi`;
  return `≤ ${Math.round(miles * 5280)} ft`;
}

/** LocationUtil.formatDistance: input kilometers; "kms" keeps km, else miles. */
export function formatDistanceKm(kilometers, metric = "kms") {
  let distance = kilometers;
  let unit = "km";
  let plural = "s";
  if (metric !== "kms") {
    unit = "mile";
    distance /= 1.609344;
    plural = "s";
  }
  if (distance === 1) plural = unit === "km" ? "" : "";
  return `${distance.toFixed(2)} ${unit}${plural}`;
}

/**
 * CellLabels.coverageLabel: area name for jurisdiction cells, explicit
 * radius for circle cells, live distance for legacy cells.
 */
export function coverageLabel(cell, me, metric = "kms") {
  if (!cell) return "";
  const mode = cell.coverage;
  if (mode === AREA) {
    if (cell.areaName) return cell.areaName;
    if (cell.radiusMeters > 0) return formatRadius(cell.radiusMeters, metric);
    return "";
  }
  if (cell.radiusMeters > 0) return formatRadius(cell.radiusMeters, metric);
  if (me && cell.location) return formatDistanceKm(distanceKm(me, cell.location), metric);
  return "";
}
