// Live ride-hailing API proof against the configured server. Exercises every
// ride cloud function through web/cell411-client.mjs and cross-checks the
// class rows. Uses two existing confirmed accounts, passed via environment so
// no live password lands in git (signup itself is owned by the captcha +
// email-confirmation gate):
//   RIDE_PROOF_DRIVER='driver@example.com:password' \
//   RIDE_PROOF_RIDER='rider@example.com:password' \
//   node web/prove-ride.mjs
import {
  DEFAULTS,
  addRideNote,
  cancelRideRequest,
  declineRideRequest,
  getDriverProfile,
  listDriverRideRequests,
  listMyRideRequests,
  listMyRideResponses,
  listRideNotes,
  listRideResponses,
  listRideReviews,
  logIn,
  markRideResponseSeen,
  resolveRideResponse,
  saveDriverProfile,
  saveUser,
  sendRideRequest,
  sendRideResponse,
  submitReview,
  updateRideStatus,
} from "./cell411-client.mjs";
import { estimateOffer, formatLatLon, parseDropLatLon } from "./ride.mjs";

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

function credentials(envName) {
  const raw = process.env[envName];
  if (!raw || !raw.includes(":")) {
    throw new Error(`${envName} must be "email:password" for an existing confirmed account`);
  }
  const at = raw.indexOf(":");
  return { email: raw.slice(0, at), password: raw.slice(at + 1) };
}

const rider = await logIn(DEFAULTS, credentials("RIDE_PROOF_RIDER"));
const driver = await logIn(DEFAULTS, credentials("RIDE_PROOF_DRIVER"));
expect(rider.sessionToken && driver.sessionToken, "logins missing sessions");

// The DRIVER arms drive mode (rideRequestAlert + a location near the pickup),
// because sendRideRequest only addresses users with rideRequestAlert set.
const pickup = { latitude: 39.0562, longitude: -76.46 };
const drop = { latitude: 39.290882, longitude: -76.610759 };
const armed = await saveUser(DEFAULTS, driver, {
  rideRequestAlert: true,
  latitude: pickup.latitude + 0.001,
  longitude: pickup.longitude + 0.001,
});
expect(armed.rideRequestAlert === true, "rideRequestAlert did not stick");

// The driver saves a pricing profile so the offer prefill has something to read.
const saved = await saveDriverProfile(DEFAULTS, driver, {
  pickUpCost: 3.5, perMinuteCost: 0.2, perMileCost: 2, currency: "$",
  isCashAccepted: true, isSilverAccepted: false, isCryptoAccepted: false,
  isBarteringAccepted: false, isCreditCardAccepted: false,
});
expect(saved.success, "saveDriverProfile failed");

// The rider asks for a ride near the driver; targeting is server-side.
const requestId = crypto.randomUUID();
const asked = await sendRideRequest(DEFAULTS, rider, {
  rideRequestId: requestId,
  pickupLocation: pickup,
  dropLocation: formatLatLon(drop.latitude, drop.longitude),
  radiusMiles: 30,
  additionalNote: "web ride proof",
});
expect(asked.success && asked.count >= 1, `sendRideRequest targeted nobody: ${JSON.stringify(asked)}`);

// The armed driver sees the request; the rider's driver list does not.
const driverList = await listDriverRideRequests(DEFAULTS, driver);
expect(driverList.some((r) => r.objectId === requestId), "targeted driver cannot see the request");
const riderDriverList = await listDriverRideRequests(DEFAULTS, rider);
expect(!riderDriverList.some((r) => r.objectId === requestId), "rider was wrongly self-targeted");
const myRequests = await listMyRideRequests(DEFAULTS, rider);
expect(myRequests.some((r) => r.objectId === requestId), "rider cannot see own request");

// The driver counters with an offer priced from the profile math.
const offerCost = estimateOffer(3.5, 0.2, 2, 14000);
const responseId = crypto.randomUUID();
const offered = await sendRideResponse(DEFAULTS, driver, {
  rideResponseId: responseId, rideRequestId: requestId,
  cost: offerCost, additionalNote: "web proof wheels",
});
expect(offered.success, `sendRideResponse failed: ${JSON.stringify(offered)}`);
const myOffers = await listMyRideResponses(DEFAULTS, driver);
expect(myOffers.some((r) => r.objectId === responseId), "driver cannot see own offer");

// The rider sees the offer, marks it seen, and accepts.
const offers = await listRideResponses(DEFAULTS, rider, [requestId]);
expect(offers.some((r) => r.objectId === responseId), "offer not visible to rider");
const seen = await markRideResponseSeen(DEFAULTS, rider, responseId, "rider");
expect(seen.success || seen.duplicate, "markRideResponseSeen rider failed");
const accepted = await resolveRideResponse(DEFAULTS, rider, responseId, "accept");
expect(accepted.success && accepted.status === "CONFIRMED", `accept failed: ${JSON.stringify(accepted)}`);

// Both sides trade notes on the confirmed response.
expect((await addRideNote(DEFAULTS, driver, responseId, "on my way")).success, "driver note failed");
expect((await addRideNote(DEFAULTS, rider, responseId, "coming down")).success, "rider note failed");
const notes = await listRideNotes(DEFAULTS, rider, responseId);
expect(notes.length === 2, `expected 2 notes, got ${notes.length}`);

// Only the selected driver may progress the ride; the rider's try must fail.
// The guard throws (cloud function error), it is not a soft-fail.
let riderProgressError = null;
try {
  await updateRideStatus(DEFAULTS, rider, requestId, "rideCompleted");
} catch (error) {
  riderProgressError = error;
}
expect(riderProgressError, "rider wrongly allowed to progress the ride");
expect((await updateRideStatus(DEFAULTS, driver, requestId, "pickupReached")).success, "pickupReached failed");
expect((await updateRideStatus(DEFAULTS, driver, requestId, "rideCompleted")).success, "rideCompleted failed");
const seenByDriver = await markRideResponseSeen(DEFAULTS, driver, responseId, "driver");
expect(seenByDriver.success || seenByDriver.duplicate, "markRideResponseSeen driver failed");

// Reviews require the completed ride in either direction.
expect((await submitReview(DEFAULTS, rider, {
  ratedUserId: driver.objectId, rating: 5, title: "Proof driver",
  comment: "smooth", rideRequestId: requestId,
})).success, "submitReview rider->driver failed");
expect((await submitReview(DEFAULTS, driver, {
  ratedUserId: rider.objectId, rating: 4, title: "Proof rider",
  rideRequestId: requestId,
})).success, "submitReview driver->rider failed");
const reviews = await listRideReviews(DEFAULTS, driver, driver.objectId);
expect(reviews.length >= 1, "review not listed");

// Decline path: a second request the driver refuses.
const requestId2 = crypto.randomUUID();
expect((await sendRideRequest(DEFAULTS, rider, {
  rideRequestId: requestId2,
  pickupLocation: pickup,
  dropLocation: formatLatLon(drop.latitude, drop.longitude),
  radiusMiles: 30,
})).success, "second sendRideRequest failed");
expect((await declineRideRequest(DEFAULTS, driver, requestId2)).success, "declineRideRequest failed");

// Cancel path: a third request the rider withdraws.
const requestId3 = crypto.randomUUID();
expect((await sendRideRequest(DEFAULTS, rider, {
  rideRequestId: requestId3,
  pickupLocation: pickup,
  dropLocation: formatLatLon(drop.latitude, drop.longitude),
  radiusMiles: 30,
})).success, "third sendRideRequest failed");
expect((await cancelRideRequest(DEFAULTS, rider, requestId3)).success, "cancelRideRequest failed");

// Profile readback and wire-format parse sanity.
const profile = await getDriverProfile(DEFAULTS, driver, driver.objectId);
expect(profile && profile.pickUpCost === 3.5, "DriverProfile readback failed");
expect(parseDropLatLon("39.290882,-76.610759").latitude === 39.290882, "wire parse failed");

console.log(`prove-ride OK: request ${requestId}, response ${responseId}, offer ${offerCost}`);
