// Rider-side ride request creation and cancellation. Drivers are resolved
// server-side so clients never enumerate nearby users; the saved request
// triggers the shared identifier-only wake-up nudge (cloud/lib/push.cjs).
const ride = require('./lib/ride.cjs');
const {blocks, validGeoPoint} = require('./lib/modelUtils.cjs');
const master = ride.master;

async function nearbyDrivers(user, pickup, radiusMiles) {
  const query = new Parse.Query(Parse.User);
  query.equalTo('rideRequestAlert', true);
  // Avoid PostGIS-dependent geo queries; fail closed rather than truncate.
  const candidates = await query.limit(1001).find(master);
  if (candidates.length > 1000) throw new Error('driver pool exceeds safe limit');
  const radiusKm = radiusMiles * ride.MILES_TO_KM;
  const drivers = [];
  for (const candidate of candidates) {
    if (candidate.id === user.id) continue;
    const point = candidate.get('location');
    if (!validGeoPoint(point)) continue;
    const km = pickup.kilometersTo(point);
    if (!(Number.isFinite(km) && km >= 0 && km <= radiusKm)) continue;
    // The spam model is symmetric; never pair a ride in either direction.
    if (await blocks(candidate.id, user.id)) continue;
    if (await blocks(user.id, candidate.id)) continue;
    drivers.push(candidate);
  }
  return drivers;
}

async function sendRideRequest(req) {
  const user = ride.requireUser(req);
  const params = (req && req.params) || {};
  const objectId = ride.requireUuid(params.rideRequestId, 'rideRequestId');
  const pickup = ride.geoPoint(params.pickupLocation);
  if (!pickup) throw new Error('pickupLocation must be a valid GeoPoint');
  const dropLocation = ride.parseDropLocation(params.dropLocation);
  if (!dropLocation) throw new Error('dropLocation must be "lat,lng" or a valid GeoPoint');
  const radiusMiles = Number(params.radiusMiles);
  if (!Number.isFinite(radiusMiles) || radiusMiles <= 0 || radiusMiles > ride.MAX_RADIUS_MILES)
    throw new Error('radiusMiles must be between 0 and ' + ride.MAX_RADIUS_MILES);
  const note = params.additionalNote;
  if (note != null && (typeof note !== 'string' || note.length > 1000)) throw new Error('invalid additionalNote');
  if (!Parse.allowCustomObjectId) throw new Error('custom object IDs must be enabled for safe retries');
  const existing = await ride.findRequest(objectId);
  if (existing) {
    if (ride.userPointerValue(existing.get('requestedBy')) !== user.id)
      throw new Error('rideRequestId belongs to another caller');
    return {success: true, count: (existing.get('targetMembers') || []).length,
      rideRequest: existing.id, rideRequestId: existing.id};
  }
  const drivers = await nearbyDrivers(user, pickup, radiusMiles);
  if (!drivers.length) return {success: false, message: 'no driver available in range', count: 0};
  const audience = [...new Set(drivers.map(driver => driver.id))];
  const acl = new Parse.ACL();
  acl.setReadAccess(user.id, true);
  acl.setWriteAccess(user.id, true);
  for (const id of audience) acl.setReadAccess(id, true);
  const request = new Parse.Object('RideRequest');
  request.set('objectId', objectId);
  request.set('requestedBy', ride.pointer(user.id));
  request.set('pickUpLocation', pickup);
  request.set('dropLocation', dropLocation);
  request.set('targetMembers', audience.map(id => ride.pointer(id)));
  if (note) request.set('additionalNote', note);
  request.set('status', ride.STATUS.PENDING);
  request.set('overlayDismissed', false);
  request.set('rideCompleted', false);
  request.set('pickupReached', false);
  request.setACL(acl);
  try {
    await request.save(null, master);
  } catch (error) {
    // Another concurrent request may have won the same deterministic object ID.
    const winner = await ride.findRequest(objectId);
    if (!winner) throw error;
    if (ride.userPointerValue(winner.get('requestedBy')) !== user.id)
      throw new Error('rideRequestId belongs to another caller');
    return {success: true, count: (winner.get('targetMembers') || []).length,
      rideRequest: winner.id, rideRequestId: winner.id};
  }
  return {success: true, count: audience.length, rideRequest: objectId, rideRequestId: objectId};
}

async function cancelRideRequest(req) {
  const user = ride.requireUser(req);
  const params = (req && req.params) || {};
  const request = await ride.findRequest(String(params.rideRequestId || ''));
  if (!request) throw new Error('no such ride request');
  if (ride.userPointerValue(request.get('requestedBy')) !== user.id)
    throw new Error('only the requester may cancel this request');
  if (request.get('status') !== ride.STATUS.PENDING)
    return {success: false, message: 'only a pending request can be cancelled'};
  request.set('status', ride.STATUS.CANCELLED);
  await request.save(null, master);
  return {success: true, rideRequestId: request.id};
}

Parse.Cloud.define('sendRideRequest', sendRideRequest);
Parse.Cloud.define('cancelRideRequest', cancelRideRequest);
