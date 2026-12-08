// Shared ride-domain helpers. Field names and status values match the iOS
// client's Constants.h so both platforms read and write the same rows.
const {validGeoPoint} = require('./modelUtils.cjs');
const master = {useMasterKey: true};
// Matches TIME_TO_LIVE_FOR_RIDE_REQ in the iOS client (30 minutes, in seconds).
const TTL_MS = 30 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MILES_TO_KM = 1.609344;
const MAX_RADIUS_MILES = 100;
const STATUS = {PENDING: 'Pending', SELECTED: 'Selected', CANCELLED: 'Cancelled'};
const RESPONSE_STATUS = {WAITING: 'WAITING', CONFIRMED: 'CONFIRMED', REJECTED: 'REJECTED'};
const REQUEST_FLAGS = ['pickupReached', 'rideCompleted', 'overlayDismissed'];

function pointer(userId) {
  return {__type: 'Pointer', className: '_User', objectId: userId};
}
function userPointerValue(value) {
  return (value && (value.id || value.objectId)) || null;
}
// Wire format for dropLocation is the historical "lat,lng" string the iOS
// client stores; a plain {latitude,longitude} object is normalized to it.
function parseDropLocation(raw) {
  const match = typeof raw === 'string' && raw.trim().match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
  if (match) {
    const latitude = Number(match[1]);
    const longitude = Number(match[2]);
    if (validGeoPoint({latitude, longitude})) return latitude + ',' + longitude;
  }
  if (raw && typeof raw === 'object' && validGeoPoint(raw))
    return raw.latitude.toFixed(6) + ',' + raw.longitude.toFixed(6);
  return null;
}
function geoPoint(input) {
  if (!input || (!(input instanceof Parse.GeoPoint) && input.__type !== 'GeoPoint') || !validGeoPoint(input))
    return null;
  return input instanceof Parse.GeoPoint ? input : new Parse.GeoPoint(input.latitude, input.longitude);
}
async function find(className, objectId) {
  if (typeof objectId !== 'string' || !objectId || objectId.length > 256) return null;
  try { return await new Parse.Query(className).get(objectId, master); }
  catch (error) { if (error.code === 101 || error.code === 105) return null; throw error; }
}
const findRequest = objectId => find('RideRequest', objectId);
const findResponse = objectId => find('RideResponse', objectId);
function isExpired(object) {
  const createdAt = object && object.createdAt instanceof Date ? object.createdAt.getTime() : NaN;
  return !Number.isFinite(createdAt) || Date.now() - createdAt > TTL_MS;
}
function displayName(user) {
  const name = [user.get('firstName'), user.get('lastName')].filter(Boolean).join(' ').trim();
  return name || String(user.get('username') || '');
}
function requireUser(req) {
  const user = req && req.user;
  if (!user || !user.id) throw new Error('caller is not logged in');
  return user;
}
function requireUuid(value, label) {
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw new Error(label + ' must be a UUID');
  return value.toLowerCase();
}
module.exports = {master, TTL_MS, UUID_RE, MILES_TO_KM, MAX_RADIUS_MILES, STATUS, RESPONSE_STATUS,
  REQUEST_FLAGS, pointer, userPointerValue, parseDropLocation, geoPoint, find, findRequest,
  findResponse, isExpired, displayName, requireUser, requireUuid};
