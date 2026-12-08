// Driver-side offer and decline on a pending ride request. The saved response
// triggers the shared identifier-only wake-up nudge for the rider
// (cloud/lib/push.cjs); declines are silent, matching the iOS client.
const ride = require('./lib/ride.cjs');
const master = ride.master;

function isTarget(request, user) {
  return (request.get('targetMembers') || []).some(item => ride.userPointerValue(item) === user.id);
}

async function sendRideResponse(req) {
  const user = ride.requireUser(req);
  const params = (req && req.params) || {};
  const responseId = ride.requireUuid(params.rideResponseId, 'rideResponseId');
  const request = await ride.findRequest(String(params.rideRequestId || ''));
  if (!request) throw new Error('no such ride request');
  const cost = Number(params.cost);
  if (!Number.isFinite(cost) || cost < 0 || cost > 100000)
    throw new Error('cost must be a number between 0 and 100000');
  const note = params.additionalNote;
  if (note != null && (typeof note !== 'string' || note.length > 1000)) throw new Error('invalid additionalNote');
  if (!Parse.allowCustomObjectId) throw new Error('custom object IDs must be enabled for safe retries');
  if (!isTarget(request, user)) return {success: false, message: 'this request is not addressed to you'};
  if (ride.isExpired(request)) return {success: false, message: 'this request is expired'};
  if (request.get('status') !== ride.STATUS.PENDING)
    return {success: false, message: 'this request is no longer pending'};
  const existing = new Parse.Query('RideResponse');
  existing.equalTo('rideRequestId', request.id);
  existing.equalTo('respondedBy', ride.pointer(user.id));
  const already = await existing.first(master);
  if (already) return {success: true, rideResponse: already.id, rideRequestId: request.id, duplicate: true};
  const requesterId = ride.userPointerValue(request.get('requestedBy'));
  const acl = new Parse.ACL();
  acl.setReadAccess(user.id, true);
  acl.setWriteAccess(user.id, true);
  if (requesterId) acl.setReadAccess(requesterId, true);
  const response = new Parse.Object('RideResponse');
  response.set('objectId', responseId);
  response.set('respondedBy', ride.pointer(user.id));
  response.set('rideRequestId', request.id);
  response.set('cost', cost);
  if (note) response.set('additionalNote', note);
  response.set('seen', false);
  response.set('status', ride.RESPONSE_STATUS.WAITING);
  response.set('seenByDriver', false);
  response.set('overlayDismissed', false);
  response.setACL(acl);
  try {
    await response.save(null, master);
  } catch (error) {
    const winner = await ride.findResponse(responseId);
    if (!winner) throw error;
    return {success: true, rideResponse: winner.id, rideRequestId: request.id, duplicate: true};
  }
  // Track interest on the request the way the iOS client does (initiatedBy).
  request.relation('initiatedBy').add(user);
  await request.save(null, master);
  return {success: true, rideResponse: responseId, rideRequestId: request.id};
}

async function declineRideRequest(req) {
  const user = ride.requireUser(req);
  const params = (req && req.params) || {};
  const request = await ride.findRequest(String(params.rideRequestId || ''));
  if (!request) throw new Error('no such ride request');
  if (!isTarget(request, user)) return {success: false, message: 'this request is not addressed to you'};
  if (ride.isExpired(request)) return {success: false, message: 'this request is expired'};
  if (request.get('status') !== ride.STATUS.PENDING)
    return {success: false, message: 'this request is no longer pending'};
  request.relation('rejectedBy').add(user);
  await request.save(null, master);
  return {success: true, rideRequestId: request.id};
}

Parse.Cloud.define('sendRideResponse', sendRideResponse);
Parse.Cloud.define('declineRideRequest', declineRideRequest);
