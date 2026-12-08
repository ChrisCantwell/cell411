// Pure ride math and state mapping, mirrored from Android
// client-android/libmodel/src/main/java/cell411/model/RidePricing.java and
// client-android/cell411/src/main/java/cell411/ui/ride/RideUiFormat.java.
// No fetch or DOM here: everything runs in plain node tests.
//
// Wire contract (iOS client-ios/cell411/Utilities/Constants.h semantics):
// RideRequest.status "Pending"|"Selected"|"Cancelled",
// RideResponse.status "WAITING"|"CONFIRMED"|"REJECTED",
// dropLocation is a "lat,lng" string, cost is a Number.

export const ROAD_FACTOR = 1.3;
export const AVG_SPEED_MPH = 25.0;
export const MILES_TO_KM = 1.609344;
/** Matches TIME_TO_LIVE_FOR_RIDE_REQ on iOS and TTL_MS in cloud/lib/ride.cjs. */
export const TTL_MS = 30 * 60 * 1000;
/** iOS ConfigConstants.h defaults, used when no DriverProfile exists yet. */
export const DEFAULT_PICKUP_COST = 2.0;
export const DEFAULT_PER_MIN_COST = 0.2;
export const DEFAULT_PER_MILE_COST = 2.0;
/** Server contract: additionalNote and review comment/title limits. */
export const MAX_NOTE_LENGTH = 1000;
export const MAX_REVIEW_TITLE_LENGTH = 120;
export const MAX_REVIEW_COMMENT_LENGTH = 2000;
/** saveDriverProfile cost bounds (0..100000). */
export const MAX_COST = 100000;
/** saveDriverProfile currency bounds (1..8 chars). */
export const MAX_CURRENCY_LENGTH = 8;
export const MIN_RATING = 1;
export const MAX_RATING = 5;

export const REQUEST_STATUS = { PENDING: "Pending", SELECTED: "Selected", CANCELLED: "Cancelled" };
export const RESPONSE_STATUS = { WAITING: "WAITING", CONFIRMED: "CONFIRMED", REJECTED: "REJECTED" };
/** updateRideStatus flags, matching ride.REQUEST_FLAGS in cloud/lib/ride.cjs. */
export const REQUEST_FLAGS = ["pickupReached", "rideCompleted", "overlayDismissed"];

const LAT_LON = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/;

export function miles(distanceMeters) {
  return distanceMeters / (1000 * MILES_TO_KM);
}

export function roadMiles(distanceMeters) {
  return miles(distanceMeters) * ROAD_FACTOR;
}

export function minutes(distanceMeters) {
  return roadMiles(distanceMeters) / AVG_SPEED_MPH * 60;
}

/** Rounded to cents; never negative or NaN. */
export function estimateCost(pickUpCost, perMinuteCost, perMileCost, distanceMeters) {
  const cost = pickUpCost
    + perMinuteCost * minutes(distanceMeters)
    + perMileCost * roadMiles(distanceMeters);
  if (!Number.isFinite(cost) || cost < 0) return 0;
  return Math.round(cost * 100) / 100;
}

/** Parses the historical "lat,lng" wire format. @returns {{latitude:number,longitude:number}|null} */
export function parseDropLatLon(value) {
  if (value == null) return null;
  const match = LAT_LON.exec(String(value).trim());
  if (!match) return null;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (!validLatLon(latitude, longitude)) return null;
  return { latitude, longitude };
}

export function formatLatLon(latitude, longitude) {
  return latitude.toFixed(6) + "," + longitude.toFixed(6);
}

/** Great-circle distance in meters. */
export function distanceMeters(lat1, lon1, lat2, lon2) {
  const radius = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * radius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validLatLon(latitude, longitude) {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
}

/** Cost label with the profile's currency symbol, two decimals. */
export function formatCost(currency, cost) {
  const symbol = (currency == null || currency === "") ? "$" : currency;
  return symbol + Number(cost).toFixed(2);
}

/** Wire storage is always per-mile; the UI shows per-km when metric. */
export function perMileToPerKm(perMileCost) {
  return perMileCost / MILES_TO_KM;
}

export function perKmToPerMile(perKmCost) {
  return perKmCost * MILES_TO_KM;
}

/** Range progress 0..99 maps to the wire radius 1..100 miles. */
export function radiusMiles(progress) {
  return clamp(progress, 0, 99) + 1;
}

export function radiusProgress(radiusMilesValue) {
  return clamp(radiusMilesValue - 1, 0, 99);
}

/** Parses a cost field against the server bounds; null when unusable. */
export function parseCost(text) {
  if (text == null) return null;
  const trimmed = String(text).trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > MAX_COST) return null;
  return Math.round(value * 100) / 100;
}

/** Currency symbols are 1..8 characters (saveDriverProfile contract). */
export function validCurrency(currency) {
  return typeof currency === "string"
    && currency.trim() !== ""
    && currency.length <= MAX_CURRENCY_LENGTH;
}

/** Notes are optional but capped at 1000 characters on the wire. */
export function validNote(note) {
  return note == null || note.length <= MAX_NOTE_LENGTH;
}

/** Review titles are required, 1..120 characters. */
export function validReviewTitle(title) {
  return typeof title === "string"
    && title.trim() !== ""
    && title.length <= MAX_REVIEW_TITLE_LENGTH;
}

/** Review comments are optional, capped at 2000 characters. */
export function validReviewComment(comment) {
  return comment == null || comment.length <= MAX_REVIEW_COMMENT_LENGTH;
}

/** Star row for list cells and headers: filled chars first. */
export function stars(rating) {
  const filled = clamp(Number(rating) || 0, MIN_RATING, MAX_RATING);
  let row = "";
  for (let i = MIN_RATING; i <= MAX_RATING; i++) row += i <= filled ? "★" : "☆";
  return row;
}

/** Mean of the given ratings rounded to one decimal; 0 when empty. */
export function averageRating(ratings) {
  if (!Array.isArray(ratings) || ratings.length === 0) return 0;
  let total = 0;
  let count = 0;
  for (const rating of ratings) {
    if (rating != null) {
      total += Number(rating);
      count++;
    }
  }
  if (count === 0) return 0;
  return Math.round(total / count * 10) / 10;
}

/** Wire status -> label (unknown/null behaves like open). */
export function requestStatusText(status) {
  if (status === REQUEST_STATUS.SELECTED) return "Selected";
  if (status === REQUEST_STATUS.CANCELLED) return "Cancelled";
  return "Pending";
}

export function responseStatusText(status) {
  if (status === RESPONSE_STATUS.CONFIRMED) return "Confirmed";
  if (status === RESPONSE_STATUS.REJECTED) return "Rejected";
  return "Waiting";
}

export function requestOpen(status) {
  return status == null || status === REQUEST_STATUS.PENDING;
}

export function responseOpen(status) {
  return status == null || status === RESPONSE_STATUS.WAITING;
}

/** Mirrors the server-side TTL in cloud/lib/ride.cjs. */
export function requestExpired(createdAtMs, nowMs = Date.now()) {
  return Number.isFinite(createdAtMs) && nowMs - createdAtMs > TTL_MS;
}

/** Offer prefill for a driver without a saved profile (iOS defaults). */
export function estimateOffer(pickUpCost, perMinuteCost, perMileCost, distanceMeters) {
  return estimateCost(pickUpCost, perMinuteCost, perMileCost, distanceMeters);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
