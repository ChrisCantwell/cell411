// Jurisdiction lookup, mirrored from Android cell411/geocode/AreaGeocoder.java.
// OSM Nominatim: free, no API key. Attribution: © OpenStreetMap contributors.
// parseResults is pure; searchAreas does the network call (browser sends its
// own User-Agent header — Nominatim sees a normal website request).
import { distanceKm } from "./coverage.mjs";

const ENDPOINT = "https://nominatim.openstreetmap.org/search";
/** Rings are decimated to this many points to keep Parse objects small. */
const MAX_RING_POINTS = 1500;

/** Signed polygon area (lon/lat plane) — only used to compare ring sizes. */
function shoelace(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j].longitude * ring[i].latitude - ring[i].longitude * ring[j].latitude;
  }
  return sum / 2.0;
}

/** Evenly strides a ring down to at most `max` points. */
function decimate(ring, max) {
  if (ring.length <= max) return ring;
  const out = [];
  const stride = Math.ceil(ring.length / max);
  for (let i = 0; i < ring.length; i += stride) out.push(ring[i]);
  return out.length >= 3 ? out : ring.slice(0, max);
}

/** GeoJSON [lng, lat] outer ring -> [{latitude, longitude} ...]. */
function readOuterRing(coords) {
  if (!Array.isArray(coords)) return null;
  const ring = [];
  for (const point of coords) {
    if (!Array.isArray(point) || point.length < 2) continue;
    const lon = Number(point[0]);
    const lat = Number(point[1]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) ring.push({ latitude: lat, longitude: lon });
  }
  return ring;
}

/**
 * Outer boundary ring from a GeoJSON geometry. MultiPolygon: largest ring
 * wins. null for Point/Line/no geometry (caller falls back to radius).
 */
export function readRing(geometry) {
  if (!geometry) return null;
  const coordinates = geometry.coordinates;
  if (!Array.isArray(coordinates)) return null;
  let ring = null;
  if (geometry.type === "Polygon") {
    ring = readOuterRing(coordinates[0]);
  } else if (geometry.type === "MultiPolygon") {
    let bestArea = -1;
    for (const polygon of coordinates) {
      const candidate = readOuterRing(polygon?.[0]);
      if (!candidate) continue;
      const area = Math.abs(shoelace(candidate));
      if (area > bestArea) {
        bestArea = area;
        ring = candidate;
      }
    }
  } else {
    return null;
  }
  if (!ring || ring.length < 3) return null;
  return decimate(ring, MAX_RING_POINTS);
}

/**
 * Conservative radius (meters) covering the Nominatim bounding box
 * [south, north, west, east]: farthest corner from the center.
 */
export function radiusFromBbox(bbox, center) {
  if (!Array.isArray(bbox) || bbox.length < 4) return 0;
  const south = Number(bbox[0]);
  const north = Number(bbox[1]);
  const west = Number(bbox[2]);
  const east = Number(bbox[3]);
  if (![south, north, west, east].every(Number.isFinite)) return 0;
  let worst = 0;
  for (const [lat, lon] of [[south, west], [south, east], [north, west], [north, east]]) {
    worst = Math.max(worst, distanceKm(center, { latitude: lat, longitude: lon }));
  }
  return worst * 1000.0;
}

function parseEntry(entry) {
  if (!entry) return null;
  const latitude = Number(entry.lat);
  const longitude = Number(entry.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const center = { latitude, longitude };
  const display = String(entry.display_name || "");
  if (!display) return null;
  const label = display.split(",")[0].trim();
  const kind = String(entry.type || entry.class || "area");
  const ring = readRing(entry.geojson);
  const radiusMeters = radiusFromBbox(entry.boundingbox, center);
  const result = {
    label,
    fullName: display,
    kind,
    center,
    ring,
    radiusMeters,
    hasBoundary: () => Array.isArray(ring) && ring.length >= 3,
    /** One-line summary for selection lists. */
    summary() {
      if (Array.isArray(ring) && ring.length >= 3) return `${label} (${kind}, boundary)`;
      const km = Math.max(Math.round(radiusMeters / 1000.0), 1);
      return `${label} (${kind}, ~${km} km)`;
    },
  };
  return result;
}

/** Parses a Nominatim jsonv2 response. Never throws; bad input yields fewer/zero results. */
export function parseResults(json) {
  let array;
  try {
    array = typeof json === "string" ? JSON.parse(json) : json;
  } catch (_) {
    return [];
  }
  if (!Array.isArray(array)) return [];
  const results = [];
  for (const entry of array) {
    try {
      const result = parseEntry(entry);
      if (result) results.push(result);
    } catch (_) {
      // skip malformed entry
    }
  }
  return results;
}

/** Network lookup; rejects on HTTP failure, resolves [] when nothing matched. */
export async function searchAreas(query) {
  const url = new URL(ENDPOINT);
  url.searchParams.set("q", String(query || "").trim());
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("polygon_geojson", "1");
  url.searchParams.set("addressdetails", "0");
  url.searchParams.set("limit", "5");
  // Same rationale as the map tiles: the strict site policy strips
  // cross-origin Referers, and OSM services expect one. Origin only.
  const response = await fetch(url, { referrerPolicy: "origin" });
  if (!response.ok) throw new Error(`Geocoder HTTP ${response.status}`);
  return parseResults(await response.text());
}
