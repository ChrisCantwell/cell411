// Persistence + LiveQuery; optional private still image, never external push/video.
const images = require("./lib/images.cjs");
const {normalizeHeadline} = require("./lib/alert-headline.cjs");
const problemTypes = new Set(['BrokenCar', 'Bullied', 'Crime', 'General', 'PulledOver',
  'Danger', 'Fire', 'Medical', 'CopBlocking', 'Arrested', 'Hijack', 'Panic',
  'Trapped', 'CarAccident', 'NaturalDisaster', 'PhysicalAbuse']);
const master = {useMasterKey: true};
async function collect(query) {
  const result = [];
  await query.each(object => result.push(object), master);
  return result;
}
async function sendAlert(req) {
  const user = req.user;
  if (!user || !user.id) throw new Error('caller is not logged in');
  const params = req.params || {};
  let data = params.alert;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch (_) { throw new Error('invalid alert JSON'); }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid alert');
  if (data.photo != null || data.video != null || data.problemType === 'Photo' || data.problemType === 'Video')
    throw new Error('photo/video alerts are unsupported');
  if (!problemTypes.has(data.problemType)) throw new Error('invalid problemType');
  if (data.imageData != null && (typeof data.imageData !== 'string' || !data.imageData.length || data.imageData.length > Math.ceil(images.RAW_MAX_BYTES / 3) * 4))
    throw new Error('invalid alert image');
  const headline = normalizeHeadline(data.headline);
  const inputLocation = data.location;
  if (!inputLocation ||
      (!(inputLocation instanceof Parse.GeoPoint) && inputLocation.__type !== 'GeoPoint') ||
      !Number.isFinite(inputLocation.latitude) || !Number.isFinite(inputLocation.longitude) ||
      Math.abs(inputLocation.latitude) > 90 || Math.abs(inputLocation.longitude) > 180)
    throw new Error('location must be a valid GeoPoint');
  // Nested cloud parameters can retain their JSON wire representation.
  const location = inputLocation instanceof Parse.GeoPoint ? inputLocation :
    new Parse.GeoPoint(inputLocation.latitude, inputLocation.longitude);
  if (data.note != null && (typeof data.note !== 'string' || data.note.length > 10000))
    throw new Error('invalid note');
  if (typeof data.alertId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.alertId))
    throw new Error('alertId must be a UUID');
  if (!Array.isArray(params.audience) || !params.audience.length || params.audience.length > 100 ||
      params.audience.some(key => typeof key !== 'string' || !key.length || key.length > 128))
    throw new Error('invalid audience');

  if (!Parse.allowCustomObjectId) throw new Error('custom object IDs must be enabled for safe retries');
  const objectId = data.alertId.toLowerCase();
  const existingAlert = () => new Parse.Query('Alert').equalTo('objectId', objectId).first(master);
  const attachRoom = async alert => {
    const hook = globalThis.ensureChatRoomForAlert;
    if (typeof hook === 'function') await hook(alert);
  };
  const resultFor = async alert => {
    if (alert.get('owner')?.id !== user.id) throw new Error('alertId belongs to another caller');
    await attachRoom(alert);
    return {success: true, count: alert.get('audience').length, alert: alert.id, alertId: alert.id};
  };
  const existing = await existingAlert();
  if (existing) return resultFor(existing);
  const recipients = new Set([user.id]);
  const addMembers = async cell => {
    for (const member of await collect(cell.relation('members').query())) recipients.add(member.id);
  };
  const authorizedCells = async className => collect(Parse.Query.or(
    new Parse.Query(className).equalTo('owner', user),
    new Parse.Query(className).equalTo('members', user)));
  const selectors = new Set(params.audience);
  // Resolve only caller-owned/member cells, never arbitrary master-key cell IDs.
  const explicit = [...selectors].filter(key => !['global', 'allFriends', 'allCells'].includes(key));
  if (explicit.length || selectors.has('allCells')) {
    const cells = [...await authorizedCells('PrivateCell'), ...await authorizedCells('PublicCell')];
    for (const id of explicit) {
      const matches = cells.filter(cell => cell.id === id);
      if (!matches.length) throw new Error('unauthorized or unknown cell');
      for (const cell of matches) await addMembers(cell);
    }
    // Historical allCells selector means public cells the caller owns/belongs to.
    if (selectors.has('allCells')) for (const cell of cells.filter(cell => cell.className === 'PublicCell')) await addMembers(cell);
  }
  if (selectors.has('allFriends'))
    for (const friend of await collect(user.relation('friends').query())) recipients.add(friend.id);
  if (selectors.has('global')) {
    const query = new Parse.Query('_User').equalTo('patrolMode', true);
    // Avoid PostGIS-dependent geo queries; fail closed rather than truncate.
    const patrols = await query.limit(1001).find(master);
    if (patrols.length > 1000) throw new Error('global patrol audience exceeds safe limit');
    for (const patrol of patrols) {
      const point = patrol.get('location');
      if (!(point instanceof Parse.GeoPoint) ||
          !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude) ||
          Math.abs(point.latitude) > 90 || Math.abs(point.longitude) > 180) continue;
      // Per-patrol radius in km, uploaded when the user moves the Settings
      // slider. Unset/garbage keeps the historical 50-mile (80.4672 km)
      // reach; clamp absurd values to 400 km as a sanity bound.
      const rawKm = Number(patrol.get('patrolRadiusKm'));
      const limitKm = Number.isFinite(rawKm) && rawKm > 0 ? Math.min(rawKm, 400) : 80.4672;
      const km = location.kilometersTo(point);
      if (Number.isFinite(km) && km >= 0 && km <= limitKm) recipients.add(patrol.id);
    }
  }
  // Resize after audience authorization, before the single atomic Alert save.
  const imageData = data.imageData == null ? null : await images.prepareAlertImage(data.imageData);
  await images.ensureAlertImageSchema();
  const audience = [...recipients];
  const acl = new Parse.ACL();
  for (const id of audience) acl.setReadAccess(id, true);
  acl.setWriteAccess(user.id, true);
  const alert = new Parse.Object('Alert');
  alert.set('objectId', objectId);
  alert.set('owner', user);
  alert.set('problemType', data.problemType);
  if (headline !== undefined) alert.set('headline', headline);
  alert.set('location', location);
  alert.set('status', 'ACTIVE');
  alert.set('isGlobal', selectors.has('global'));
  // The Android alerts query matches an array of user pointers, not raw ids.
  alert.set('audience', audience.map(id => ({
    __type: 'Pointer', className: '_User', objectId: id
  })));
  if (data.note != null) alert.set('note', data.note);
  if (imageData) {
    alert.set('imageData', imageData);
    alert.set('imageExpiresAt', new Date(Date.now() + images.IMAGE_RETENTION_MS));
    alert.set('imageExpired', false);
  }
  alert.setACL(acl);
  try {
    await alert.save(null, master);
    await attachRoom(alert);
  } catch (error) {
    // Another concurrent request may have won the same deterministic object ID.
    let winner;
    try { winner = await existingAlert(); } catch (_) { throw error; }
    if (winner) return resultFor(winner);
    throw error;
  }
  return {success: true, count: audience.length, alert: alert.id, alertId: alert.id};
}
Parse.Cloud.define('sendAlert', sendAlert);
