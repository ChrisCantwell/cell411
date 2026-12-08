// Pure ride math and format tests. No browser: run with
//   node --test web/test-ride-math.mjs
// Mirrors client-android RidePricingTest and RideUiFormatTest so the web
// numbers cannot drift from the Android/iOS wire contract.
import test from "node:test";
import assert from "node:assert/strict";
import {
  AVG_SPEED_MPH,
  DEFAULT_PER_MILE_COST,
  DEFAULT_PER_MIN_COST,
  DEFAULT_PICKUP_COST,
  MILES_TO_KM,
  ROAD_FACTOR,
  TTL_MS,
  averageRating,
  distanceMeters,
  estimateCost,
  estimateOffer,
  formatCost,
  formatLatLon,
  minutes,
  miles,
  parseCost,
  parseDropLatLon,
  perKmToPerMile,
  perMileToPerKm,
  radiusMiles,
  radiusProgress,
  requestExpired,
  requestOpen,
  requestStatusText,
  responseOpen,
  responseStatusText,
  roadMiles,
  stars,
  validCurrency,
  validNote,
  validReviewComment,
  validReviewTitle,
} from "./ride.mjs";

test("unit constants match the iOS/Android wire contract", () => {
  assert.equal(ROAD_FACTOR, 1.3);
  assert.equal(AVG_SPEED_MPH, 25.0);
  assert.equal(MILES_TO_KM, 1.609344);
  assert.equal(TTL_MS, 30 * 60 * 1000);
  assert.equal(DEFAULT_PICKUP_COST, 2.0);
  assert.equal(DEFAULT_PER_MIN_COST, 0.2);
  assert.equal(DEFAULT_PER_MILE_COST, 2.0);
});

test("distance and leg math", () => {
  const oneMileMeters = 1000 * MILES_TO_KM;
  assert.equal(miles(oneMileMeters), 1.0);
  assert.equal(roadMiles(oneMileMeters), ROAD_FACTOR);
  // One road mile at 25 mph is 2.4 minutes.
  assert.ok(Math.abs(minutes(oneMileMeters) - ROAD_FACTOR / 25 * 60) < 1e-9);
  // Straight-line check: ~1 degree of latitude is ~111.2 km.
  const d = distanceMeters(39.0, -76.5, 40.0, -76.5);
  assert.ok(d > 110000 && d < 112500, `unexpected ${d}`);
  assert.ok(distanceMeters(39, -76.5, 39, -76.5) === 0);
});

test("estimateCost is the iOS suggestion shape, rounded to cents", () => {
  // Base pickup only at zero distance.
  assert.equal(estimateCost(3.5, 0.2, 2, 0), 3.5);
  // One road mile (1609.344 m straight-line * 1.3 detour):
  const meters = 1000 * MILES_TO_KM;
  const expected = 3.5 + 0.2 * (ROAD_FACTOR / 25 * 60) + 2 * ROAD_FACTOR;
  assert.equal(estimateCost(3.5, 0.2, 2, meters), Math.round(expected * 100) / 100);
  // The Moto QA run: 3.50/0.20/2.00 over ~14 km pre-filled $29.53 there;
  // keep the same shape here (monotone in distance, cents-rounded).
  const a = estimateCost(3.5, 0.2, 2, 10000);
  const b = estimateCost(3.5, 0.2, 2, 15000);
  assert.ok(b > a);
  assert.equal(a, Math.round(a * 100) / 100);
  // Never negative or NaN.
  assert.equal(estimateCost(NaN, 0.2, 2, 1000), 0);
  assert.equal(estimateCost(-5, -5, -5, 1000), 0);
  assert.equal(estimateOffer(2, 0.2, 2, 0), 2);
});

test("dropLocation wire format is \"lat,lng\"", () => {
  assert.deepEqual(parseDropLatLon("39.290882,-76.610759"),
    { latitude: 39.290882, longitude: -76.610759 });
  assert.deepEqual(parseDropLatLon(" -12.5,45.25 "),
    { latitude: -12.5, longitude: 45.25 });
  // Android's parser trims outer whitespace only; inner spaces are not wire format.
  assert.equal(parseDropLatLon("-12.5, 45.25"), null);
  assert.equal(parseDropLatLon("42,-83.05").latitude, 42);
  assert.equal(parseDropLatLon(null), null);
  assert.equal(parseDropLatLon(""), null);
  assert.equal(parseDropLatLon("42"), null);
  assert.equal(parseDropLatLon("42,-83,7"), null);
  assert.equal(parseDropLatLon("abc,-83"), null);
  assert.equal(parseDropLatLon("95,-83"), null);
  assert.equal(parseDropLatLon("42,-200"), null);
  assert.equal(parseDropLatLon("NaN,-83"), null);
  assert.equal(formatLatLon(39.290882, -76.610759), "39.290882,-76.610759");
  // Round-trip.
  const wire = formatLatLon(-12.5, 45.25);
  assert.deepEqual(parseDropLatLon(wire), { latitude: -12.5, longitude: 45.25 });
});

test("cost formatting and per-mile/per-km conversion", () => {
  assert.equal(formatCost("$", 25.5), "$25.50");
  assert.equal(formatCost("m฿", 0), "m฿0.00");
  assert.equal(formatCost(null, 3.5), "$3.50");
  assert.equal(formatCost("", 3.5), "$3.50");
  assert.equal(perMileToPerKm(1.609344), 1);
  assert.equal(perKmToPerMile(1), 1.609344);
  assert.ok(Math.abs(perKmToPerMile(perMileToPerKm(2)) - 2) < 1e-9);
});

test("radius slider 0..99 maps to wire radius 1..100 miles", () => {
  assert.equal(radiusMiles(0), 1);
  assert.equal(radiusMiles(99), 100);
  assert.equal(radiusMiles(29), 30);
  assert.equal(radiusMiles(-5), 1);
  assert.equal(radiusMiles(150), 100);
  assert.equal(radiusProgress(1), 0);
  assert.equal(radiusProgress(30), 29);
  assert.equal(radiusProgress(100), 99);
  assert.equal(radiusProgress(0), 0);
  assert.equal(radiusProgress(200), 99);
});

test("field validation mirrors the cloud function bounds", () => {
  assert.equal(parseCost("3.5"), 3.5);
  assert.equal(parseCost(" 25.505 "), 25.51);
  assert.equal(parseCost("0"), 0);
  assert.equal(parseCost(""), null);
  assert.equal(parseCost("abc"), null);
  assert.equal(parseCost("-1"), null);
  assert.equal(parseCost("100001"), null);
  assert.equal(parseCost(String(1e6)), null);
  assert.equal(parseCost(null), null);
  assert.ok(validCurrency("$"));
  assert.ok(validCurrency("m฿"));
  assert.ok(!validCurrency(""));
  assert.ok(!validCurrency("123456789"));
  assert.ok(!validCurrency(null));
  assert.ok(validNote(null));
  assert.ok(validNote("x".repeat(1000)));
  assert.ok(!validNote("x".repeat(1001)));
  assert.ok(validReviewTitle("Great ride"));
  assert.ok(!validReviewTitle(""));
  assert.ok(!validReviewTitle("   "));
  assert.ok(!validReviewTitle("x".repeat(121)));
  assert.ok(validReviewComment(null));
  assert.ok(!validReviewComment("x".repeat(2001)));
});

test("rating stars and averages", () => {
  assert.equal(stars(3), "★★★☆☆");
  assert.equal(stars(5), "★★★★★");
  assert.equal(stars(1), "★☆☆☆☆");
  assert.equal(stars(0), "★☆☆☆☆");
  assert.equal(stars(9), "★★★★★");
  assert.equal(averageRating([5, 4]), 4.5);
  assert.equal(averageRating([5, 4, 3]), 4);
  assert.equal(averageRating([]), 0);
  assert.equal(averageRating(null), 0);
  assert.equal(averageRating([null, 4]), 4);
});

test("status labels and open/expired state", () => {
  assert.equal(requestStatusText("Pending"), "Pending");
  assert.equal(requestStatusText(null), "Pending");
  assert.equal(requestStatusText("Selected"), "Selected");
  assert.equal(requestStatusText("Cancelled"), "Cancelled");
  assert.equal(responseStatusText("WAITING"), "Waiting");
  assert.equal(responseStatusText(null), "Waiting");
  assert.equal(responseStatusText("CONFIRMED"), "Confirmed");
  assert.equal(responseStatusText("REJECTED"), "Rejected");
  assert.ok(requestOpen("Pending"));
  assert.ok(requestOpen(null));
  assert.ok(!requestOpen("Selected"));
  assert.ok(!requestOpen("Cancelled"));
  assert.ok(responseOpen("WAITING"));
  assert.ok(!responseOpen("CONFIRMED"));
  assert.ok(!responseOpen("REJECTED"));
  const now = 1_000_000;
  assert.ok(!requestExpired(now - 1, now));
  assert.ok(!requestExpired(now - TTL_MS, now));
  assert.ok(requestExpired(now - TTL_MS - 1, now));
  assert.ok(!requestExpired(NaN, now));
});
