// Driver pricing profile and post-ride reviews. Reviews require a completed
// ride between the two users; profiles are world-readable to signed-in users.
const ride = require('./lib/ride.cjs');
const master = ride.master;
const PAYMENT_FIELDS = ['isCashAccepted', 'isSilverAccepted', 'isCryptoAccepted',
  'isBarteringAccepted', 'isCreditCardAccepted'];
const COST_FIELDS = ['pickUpCost', 'perMinuteCost', 'perMileCost'];

async function saveDriverProfile(req) {
  const user = ride.requireUser(req);
  const params = (req && req.params) || {};
  const profile = {};
  for (const key of COST_FIELDS) {
    const value = Number(params[key]);
    if (!Number.isFinite(value) || value < 0 || value > 100000)
      throw new Error(key + ' must be a number between 0 and 100000');
    profile[key] = value;
  }
  const currency = params.currency;
  if (typeof currency !== 'string' || !currency.trim() || currency.trim().length > 8)
    throw new Error('currency must be a short symbol such as "$"');
  profile.currency = currency.trim();
  for (const key of PAYMENT_FIELDS) {
    if (typeof params[key] !== 'boolean') throw new Error(key + ' must be true or false');
    profile[key] = params[key];
  }
  const query = new Parse.Query('DriverProfile');
  query.equalTo('user', ride.pointer(user.id));
  let row = await query.first(master);
  if (!row) {
    row = new Parse.Object('DriverProfile');
    row.set('user', ride.pointer(user.id));
    const acl = new Parse.ACL();
    acl.setPublicReadAccess(true);
    acl.setWriteAccess(user.id, true);
    row.setACL(acl);
  }
  row.set(profile);
  await row.save(null, master);
  return {success: true, driverProfile: row.id};
}

async function completedRideBetween(aId, bId) {
  const legs = Parse.Query.or(
    new Parse.Query('RideRequest').equalTo('requestedBy', ride.pointer(aId))
      .equalTo('selectedUser', ride.pointer(bId)),
    new Parse.Query('RideRequest').equalTo('requestedBy', ride.pointer(bId))
      .equalTo('selectedUser', ride.pointer(aId)));
  legs.equalTo('rideCompleted', true);
  return legs.first(master);
}

async function submitReview(req) {
  const user = ride.requireUser(req);
  const params = (req && req.params) || {};
  const ratedUserId = String(params.ratedUserId || '');
  if (!ratedUserId || ratedUserId === user.id) throw new Error('you cannot review yourself');
  const rating = Number(params.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    throw new Error('rating must be an integer between 1 and 5');
  const title = params.title;
  if (typeof title !== 'string' || !title.trim() || title.length > 120) throw new Error('invalid title');
  const comment = params.comment;
  if (comment != null && (typeof comment !== 'string' || comment.length > 2000)) throw new Error('invalid comment');
  try { await new Parse.Query(Parse.User).get(ratedUserId, master); }
  catch (error) {
    if (error.code === 101 || error.code === 105) return {success: false, message: 'no such user'};
    throw error;
  }
  const reviewRequestId = params.rideRequestId == null ? null : String(params.rideRequestId);
  let targetRide;
  if (reviewRequestId != null) {
    targetRide = await ride.findRequest(reviewRequestId);
    if (!targetRide || targetRide.get('rideCompleted') !== true)
      return {success: false, message: 'a completed ride is required before reviewing'};
    const pair = [ride.userPointerValue(targetRide.get('requestedBy')),
      ride.userPointerValue(targetRide.get('selectedUser'))].sort().join(',');
    if (pair !== [user.id, ratedUserId].sort().join(','))
      throw new Error('this ride does not involve both users');
  } else {
    targetRide = await completedRideBetween(user.id, ratedUserId);
    if (!targetRide) return {success: false, message: 'a completed ride is required before reviewing'};
  }
  // iOS parity: C411RideReviewsVC keeps reviewByCurrentUser and updates it in
  // place, so there is one review per reviewer->target pair and both sides of a
  // ride may review each other (each rates the other user).
  const mine = new Parse.Query('Review');
  mine.equalTo('ratedBy', ride.pointer(user.id));
  mine.equalTo('ratedUser', ride.pointer(ratedUserId));
  const review = await mine.first(master) || new Parse.Object('Review');
  const updated = Boolean(review.id);
  if (!updated) {
    review.set('ratedUser', ride.pointer(ratedUserId));
    review.set('ratedBy', ride.pointer(user.id));
    const acl = new Parse.ACL();
    acl.setPublicReadAccess(true);
    acl.setWriteAccess(user.id, true);
    review.setACL(acl);
  }
  if (reviewRequestId != null) review.set('rideRequestId', reviewRequestId);
  review.set('title', title.trim());
  if (comment != null) review.set('comment', comment);
  review.set('rating', rating);
  await review.save(null, master);
  return {success: true, review: review.id, rideRequestId: targetRide.id, updated};
}

Parse.Cloud.define('saveDriverProfile', saveDriverProfile);
Parse.Cloud.define('submitReview', submitReview);
