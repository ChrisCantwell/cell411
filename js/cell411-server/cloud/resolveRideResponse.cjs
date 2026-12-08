// Rider-side offer resolution plus in-ride status updates and notes. Object
// creates ride the shared afterSave enqueue; the update events below wake the
// counterparty explicitly through push.nudge with deterministic event ids.
const push = require('./lib/push.cjs');
const ride = require('./lib/ride.cjs');
const master = ride.master;

async function resolveRideResponse(req) {
  const user = ride.requireUser(req);
  const params = (req && req.params) || {};
  const action = params.action;
  if (action !== 'accept' && action !== 'reject') throw new Error('action must be accept or reject');
  const response = await ride.findResponse(String(params.rideResponseId || ''));
  if (!response) throw new Error('no such ride response');
  const request = await ride.findRequest(String(response.get('rideRequestId') || ''));
  if (!request) throw new Error('the ride request no longer exists');
  if (ride.userPointerValue(request.get('requestedBy')) !== user.id)
    throw new Error('only the requester may resolve offers');
  const driverId = ride.userPointerValue(response.get('respondedBy'));
  if (!driverId) throw new Error('this response has no author');
  const wanted = action === 'accept' ? ride.RESPONSE_STATUS.CONFIRMED : ride.RESPONSE_STATUS.REJECTED;
  if (response.get('status') === wanted)
    return {success: true, rideResponse: response.id, status: wanted, duplicate: true};
  if (response.get('status') !== ride.RESPONSE_STATUS.WAITING)
    return {success: false, message: 'this offer is already resolved'};
  if (action === 'accept' && request.get('status') !== ride.STATUS.PENDING)
    return {success: false, message: 'this request is no longer pending'};
  response.set('status', wanted);
  response.set('seen', true);
  response.set('seenByDriver', false);
  await response.save(null, master);
  if (action === 'reject') {
    try { await push.nudge(response, 'RideResponse:' + response.id + ':rejected', [driverId]); } catch (_) {}
    return {success: true, rideResponse: response.id, status: wanted};
  }
  request.set('selectedUser', ride.pointer(driverId));
  request.set('status', ride.STATUS.SELECTED);
  await request.save(null, master);
  // Wake the chosen driver and the passed-over offerers. Both sides refetch the
  // request and read selectedUser/status; the nudge stays identifier-only.
  const siblings = new Parse.Query('RideResponse');
  siblings.equalTo('rideRequestId', request.id);
  siblings.equalTo('status', ride.RESPONSE_STATUS.WAITING);
  const wake = new Set([driverId]);
  for (const sibling of await siblings.find(master)) {
    const id = ride.userPointerValue(sibling.get('respondedBy'));
    if (id) wake.add(id);
  }
  try { await push.nudge(request, 'RideRequest:' + request.id + ':resolved', [...wake]); } catch (_) {}
  return {success: true, rideResponse: response.id, rideRequestId: request.id, status: wanted};
}

async function updateRideStatus(req) {
  const user = ride.requireUser(req);
  const params = (req && req.params) || {};
  const flag = params.flag;
  if (!ride.REQUEST_FLAGS.includes(flag))
    throw new Error('flag must be one of ' + ride.REQUEST_FLAGS.join(', '));
  const request = await ride.findRequest(String(params.rideRequestId || ''));
  if (!request) throw new Error('no such ride request');
  const requesterId = ride.userPointerValue(request.get('requestedBy'));
  const driverId = ride.userPointerValue(request.get('selectedUser'));
  const isRider = user.id === requesterId;
  const isDriver = driverId != null && user.id === driverId;
  if (!isRider && !isDriver) throw new Error('only ride participants may update the ride');
  if (flag !== 'overlayDismissed' && !isDriver)
    throw new Error('only the selected driver may update ride progress');
  if (flag !== 'overlayDismissed' && request.get('status') !== ride.STATUS.SELECTED)
    return {success: false, message: 'this ride is not active'};
  if (request.get(flag) === true) return {success: true, rideRequestId: request.id, flag, duplicate: true};
  request.set(flag, true);
  await request.save(null, master);
  const other = isRider ? driverId : requesterId;
  if (other) {
    try { await push.nudge(request, 'RideRequest:' + request.id + ':' + flag, [other]); } catch (_) {}
  }
  return {success: true, rideRequestId: request.id, flag};
}

async function addRideNote(req) {
  const user = ride.requireUser(req);
  const params = (req && req.params) || {};
  const note = params.note;
  if (typeof note !== 'string' || !note.trim() || note.length > 1000) throw new Error('invalid note');
  const response = await ride.findResponse(String(params.rideResponseId || ''));
  if (!response) throw new Error('no such ride response');
  const request = await ride.findRequest(String(response.get('rideRequestId') || ''));
  if (!request) throw new Error('the ride request no longer exists');
  const requesterId = ride.userPointerValue(request.get('requestedBy'));
  const driverId = ride.userPointerValue(response.get('respondedBy'));
  const counterpart = user.id === requesterId ? driverId : user.id === driverId ? requesterId : null;
  if (!counterpart) throw new Error('only ride participants may add notes');
  if (request.get('status') === ride.STATUS.CANCELLED)
    return {success: false, message: 'this ride is cancelled'};
  const note4Ride = new Parse.Object('AdditionalNote4Ride');
  note4Ride.set('writerId', user.id);
  note4Ride.set('writerName', ride.displayName(user));
  note4Ride.set('note', note.trim());
  note4Ride.set('rideResponseId', response.id);
  const acl = new Parse.ACL();
  acl.setReadAccess(user.id, true);
  acl.setWriteAccess(user.id, true);
  acl.setReadAccess(counterpart, true);
  note4Ride.setACL(acl);
  await note4Ride.save(null, master);
  return {success: true, note: note4Ride.id, rideResponseId: response.id};
}

async function markRideResponseSeen(req) {
  const user = ride.requireUser(req);
  const params = (req && req.params) || {};
  const by = params.by;
  if (by !== 'rider' && by !== 'driver') throw new Error('by must be rider or driver');
  const response = await ride.findResponse(String(params.rideResponseId || ''));
  if (!response) throw new Error('no such ride response');
  const request = await ride.findRequest(String(response.get('rideRequestId') || ''));
  const requesterId = request ? ride.userPointerValue(request.get('requestedBy')) : null;
  const driverId = ride.userPointerValue(response.get('respondedBy'));
  const expected = by === 'rider' ? requesterId : driverId;
  if (user.id !== expected) throw new Error('only the ' + by + ' may mark this response seen');
  const field = by === 'rider' ? 'seen' : 'seenByDriver';
  if (response.get(field) === true) return {success: true, rideResponse: response.id, duplicate: true};
  response.set(field, true);
  await response.save(null, master);
  return {success: true, rideResponse: response.id};
}

Parse.Cloud.define('resolveRideResponse', resolveRideResponse);
Parse.Cloud.define('updateRideStatus', updateRideStatus);
Parse.Cloud.define('addRideNote', addRideNote);
Parse.Cloud.define('markRideResponseSeen', markRideResponseSeen);
