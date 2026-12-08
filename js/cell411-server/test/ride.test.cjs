const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const rideLib = require('../cloud/lib/ride.cjs');

const UUID = '12345678-1234-4234-8234-123456789abc';
const UUID2 = '22345678-1234-4234-8234-123456789abc';

function pointer(userId) {
  return {__type: 'Pointer', className: '_User', objectId: userId};
}

function makeParse(options = {}) {
  const state = {rows: {}, saves: []};

  class GeoPoint {
    constructor(latitude, longitude) {
      this.__type = 'GeoPoint';
      this.latitude = latitude;
      this.longitude = longitude;
    }
    kilometersTo(other) {
      if (options.distance) return options.distance(this, other);
      const dLat = other.latitude - this.latitude;
      const dLon = other.longitude - this.longitude;
      return Math.sqrt(dLat * dLat + dLon * dLon) * 111;
    }
    milesTo(other) { return this.kilometersTo(other) / 1.609344; }
  }

  class ACL {
    constructor() { this.read = {}; this.write = {}; this.publicRead = false; }
    setReadAccess(id, value) { this.read[id] = value; }
    setWriteAccess(id, value) { this.write[id] = value; }
    setPublicReadAccess(value) { this.publicRead = value; }
    setPublicWriteAccess() {}
    getReadAccess(id) { return this.read[id] === true; }
    toJSON() {
      const out = {};
      if (this.publicRead) out['*'] = {read: true};
      for (const [id, value] of Object.entries(this.read)) if (value) out[id] = {read: true};
      for (const [id, value] of Object.entries(this.write))
        if (value) out[id] = {...(out[id] || {}), write: true};
      return out;
    }
  }

  function assertMaster(config) {
    if (!config || config.useMasterKey !== true) throw new Error('master key required');
  }
  const normalize = value => (value && (value.objectId || value.id)) || value;
  const fieldOf = (row, key) =>
    (key === 'objectId' ? (row.id || (row.fields || {}).objectId) : (row.fields || row)[key]);

  class Query {
    constructor(type) {
      this.type = typeof type === 'string' ? type : (type && (type.className || type.name)) || String(type);
      this.filters = {};
      this.cap = null;
      this.parts = null;
    }
    equalTo(key, value) { this.filters[key] = normalize(value); return this; }
    limit(value) { this.cap = value; return this; }
    static or(...parts) { const query = new Query(parts[0].type); query.parts = parts; return query; }
    matches(row) {
      for (const [key, value] of Object.entries(this.filters)) {
        const actual = fieldOf(row, key);
        if (Array.isArray(actual)) {
          if (!actual.some(item => normalize(item) === value)) return false;
        } else if (normalize(actual) !== value) return false;
      }
      return true;
    }
    rows() {
      const seen = new Set();
      const all = [...(state.rows[this.type] || []), ...state.saves.filter(row => row.className === this.type)];
      let rows = all.filter(row => (seen.has(row) ? false : (seen.add(row), true)));
      if (this.parts) rows = rows.filter(row => this.parts.some(part => part.matches(row)));
      rows = rows.filter(row => this.matches(row));
      return this.cap == null ? rows : rows.slice(0, this.cap);
    }
    async find(config) { assertMaster(config); return this.rows(); }
    async first(config) { assertMaster(config); return this.rows()[0]; }
    async count(config) { assertMaster(config); return this.rows().length; }
    async get(objectId, config) {
      assertMaster(config);
      const row = this.rows().find(item => item.id === objectId);
      if (!row) { const error = new Error('Object not found'); error.code = 101; throw error; }
      return row;
    }
    async each(callback, config) { assertMaster(config); for (const row of this.rows()) await callback(row); }
  }

  class ObjectModel {
    constructor(type) {
      this.className = typeof type === 'string' ? type : (type && (type.className || type.name));
      this.fields = {};
      this.createdAt = new Date();
    }
    set(key, value) {
      if (key && typeof key === 'object' && value === undefined) {
        for (const [name, item] of Object.entries(key)) this.set(name, item);
        return;
      }
      this.fields[key] = value;
      if (key === 'objectId') this.id = value;
    }
    get(key) { return this.fields[key]; }
    dirty() { return true; }
    existed() { return Boolean(this.id); }
    setACL(acl) { this.acl = acl; }
    getACL() { return this.acl; }
    relation(name) {
      this.relations = this.relations || {};
      if (!this.relations[name]) {
        this.relations[name] = {added: [], add(user) { this.added.push(user); return this; }};
      }
      return this.relations[name];
    }
    async save(_, config) {
      assertMaster(config);
      if (options.saveError) throw options.saveError;
      if (!this.id) this.id = 'generated-' + (state.saves.length + 1);
      state.saves.push(this);
    }
  }

  class User {
    static createWithoutData(id) { return {...pointer(id), id}; }
  }

  class Schema {
    constructor(name) { this.name = name; }
    async get() { const error = new Error('no such schema'); error.code = 103; throw error; }
    addPointer() {}
    addString() {}
    addDate() {}
    addNumber() {}
    addBoolean() {}
    setCLP() {}
    async save(config) { assertMaster(config); }
    async update(config) { assertMaster(config); }
  }

  const handlers = {};
  const Parse = {
    GeoPoint, ACL, Query, Object: ObjectModel, User, Schema,
    Cloud: {define(name, fn) { handlers[name] = fn; }},
    allowCustomObjectId: options.customIds !== false,
  };
  const fixture = (className, id, fields = {}, createdAt = new Date()) => {
    const row = new ObjectModel(className);
    row.set('objectId', id);
    for (const [key, value] of Object.entries(fields)) row.set(key, value);
    row.createdAt = createdAt;
    (state.rows[className] = state.rows[className] || []).push(row);
    return row;
  };
  const user = (id, fields = {}) => ({id, get: key => fields[key]});
  const deliveries = () => state.saves.filter(row => row.className === 'PushDelivery');
  const saved = className => [...new Set(state.saves.filter(row => row.className === className))];
  return {Parse, state, handlers, fixture, user, deliveries, saved, GeoPoint};
}

function load(mock, ...files) {
  global.Parse = mock.Parse;
  const dir = path.join(__dirname, '../cloud');
  for (const key of Object.keys(require.cache)) if (key.startsWith(dir)) delete require.cache[key];
  for (const file of files) require(path.join(dir, file));
  return {
    handlers: mock.handlers,
    push: require(path.join(dir, 'lib/push.cjs')),
    ride: require(path.join(dir, 'lib/ride.cjs')),
  };
}

test('dropLocation keeps the "lat,lng" wire format and normalizes objects', () => {
  assert.equal(rideLib.parseDropLocation('39.9,-75.1'), '39.9,-75.1');
  assert.equal(rideLib.parseDropLocation({latitude: 39.9, longitude: -75.1}), '39.900000,-75.100000');
  assert.equal(rideLib.parseDropLocation('over there'), null);
  assert.equal(rideLib.parseDropLocation('91,0'), null);
  assert.equal(rideLib.parseDropLocation({latitude: 0, longitude: 181}), null);
  assert.equal(rideLib.parseDropLocation(42), null);
});

test('sendRideRequest requires authentication and validates every parameter', async () => {
  const base = s => ({rideRequestId: UUID, pickupLocation: new s.GeoPoint(40, -75),
    dropLocation: '39.9,-75.1', radiusMiles: 5});
  {
    const s = makeParse();
    const {handlers} = load(s, 'sendRideRequest.cjs');
    await assert.rejects(handlers.sendRideRequest({params: base(s)}), /logged in/);
    assert.equal(s.state.saves.length, 0);
  }
  const cases = [
    r => { r.rideRequestId = 'not-a-uuid'; },
    r => { delete r.pickupLocation; },
    r => { r.pickupLocation = {latitude: 91, longitude: 0}; },
    r => { r.dropLocation = 'over there'; },
    r => { r.radiusMiles = 0; },
    r => { r.radiusMiles = 101; },
    r => { r.additionalNote = 'x'.repeat(1001); },
  ];
  for (const mutate of cases) {
    const s = makeParse();
    const {handlers} = load(s, 'sendRideRequest.cjs');
    const params = base(s);
    mutate(params);
    await assert.rejects(handlers.sendRideRequest({user: s.user('rider'), params}));
    assert.equal(s.state.saves.length, 0);
  }
  const s = makeParse({customIds: false});
  const {handlers} = load(s, 'sendRideRequest.cjs');
  await assert.rejects(handlers.sendRideRequest({user: s.user('rider'), params: base(s)}),
    /custom object IDs/);
});

test('sendRideRequest resolves drivers by opt-in, radius and spam in both directions', async () => {
  const s = makeParse();
  s.fixture('User', 'rider', {rideRequestAlert: true, location: {latitude: 40, longitude: -75},
    spamUsers: [pointer('driver-spammed')]});
  s.fixture('User', 'driver-1', {rideRequestAlert: true, location: {latitude: 40.01, longitude: -75.01}});
  s.fixture('User', 'driver-2', {rideRequestAlert: true, location: {latitude: 39.99, longitude: -75.0}});
  s.fixture('User', 'driver-far', {rideRequestAlert: true, location: {latitude: 41, longitude: -76}});
  s.fixture('User', 'driver-off', {rideRequestAlert: false, location: {latitude: 40.005, longitude: -75.005}});
  s.fixture('User', 'driver-spam', {rideRequestAlert: true, location: {latitude: 40.002, longitude: -75.002},
    spamUsers: [pointer('rider')]});
  s.fixture('User', 'driver-spammed', {rideRequestAlert: true, location: {latitude: 40.003, longitude: -75.003}});
  const {handlers, push} = load(s, 'sendRideRequest.cjs');
  const result = await handlers.sendRideRequest({user: s.user('rider'),
    params: {rideRequestId: UUID, pickupLocation: new s.GeoPoint(40, -75),
      dropLocation: '39.9,-75.1', radiusMiles: 5, additionalNote: 'blue house'}});
  assert.deepEqual(result, {success: true, count: 2, rideRequest: UUID, rideRequestId: UUID});
  const [request] = s.saved('RideRequest');
  assert.equal(request.fields.status, 'Pending');
  assert.equal(request.fields.dropLocation, '39.9,-75.1');
  assert.equal(request.fields.additionalNote, 'blue house');
  assert.deepEqual(request.fields.requestedBy, pointer('rider'));
  assert.ok(request.fields.pickUpLocation instanceof s.GeoPoint);
  const members = request.fields.targetMembers.map(item => item.objectId).sort();
  assert.deepEqual(members, ['driver-1', 'driver-2']);
  assert.deepEqual(Object.keys(request.acl.read).filter(id => request.acl.read[id]).sort(),
    ['driver-1', 'driver-2', 'rider']);
  await push.enqueue({object: request});
  assert.deepEqual(s.deliveries().map(row => row.fields.user.objectId).sort(), ['driver-1', 'driver-2']);
  for (const row of s.deliveries()) assert.equal(row.fields.eventId, 'RideRequest:' + UUID);
});

test('sendRideRequest is idempotent for retries and rejects foreign ids', async () => {
  const s = makeParse();
  s.fixture('RideRequest', UUID, {requestedBy: pointer('rider'),
    targetMembers: [pointer('driver-1')], status: 'Pending'});
  const {handlers} = load(s, 'sendRideRequest.cjs');
  const params = {rideRequestId: UUID, pickupLocation: new s.GeoPoint(40, -75),
    dropLocation: '39.9,-75.1', radiusMiles: 5};
  const result = await handlers.sendRideRequest({user: s.user('rider'), params});
  assert.equal(result.success, true);
  assert.equal(result.count, 1);
  assert.equal(s.state.saves.length, 0);
  await assert.rejects(handlers.sendRideRequest({user: s.user('other'), params}), /another caller/);
});

test('sendRideRequest fails closed on oversized driver pools and soft-fails when empty', async () => {
  const s = makeParse();
  s.fixture('User', 'rider', {rideRequestAlert: true, location: {latitude: 40, longitude: -75}});
  for (let i = 0; i < 1001; i++)
    s.fixture('User', 'driver-' + i, {rideRequestAlert: true, location: {latitude: 40, longitude: -75}});
  const {handlers} = load(s, 'sendRideRequest.cjs');
  const params = {rideRequestId: UUID, pickupLocation: new s.GeoPoint(40, -75),
    dropLocation: '39.9,-75.1', radiusMiles: 5};
  await assert.rejects(handlers.sendRideRequest({user: s.user('rider'), params}), /safe limit/);
  const empty = makeParse();
  empty.fixture('User', 'rider', {rideRequestAlert: true, location: {latitude: 40, longitude: -75}});
  const fresh = load(empty, 'sendRideRequest.cjs');
  const result = await fresh.handlers.sendRideRequest({user: empty.user('rider'), params});
  assert.equal(result.success, false);
  assert.match(result.message, /no driver/);
  assert.equal(empty.state.saves.length, 0);
});

test('sendRideResponse stores a WAITING offer, coerces cost and nudges only the rider', async () => {
  const s = makeParse();
  s.fixture('User', 'rider');
  s.fixture('User', 'driver');
  s.fixture('RideRequest', 'req-1', {requestedBy: pointer('rider'), status: 'Pending',
    targetMembers: [pointer('driver')]});
  const {handlers, push} = load(s, 'sendRideResponse.cjs');
  const result = await handlers.sendRideResponse({user: s.user('driver'),
    params: {rideResponseId: UUID, rideRequestId: 'req-1', cost: '12.5', additionalNote: 'near the park'}});
  assert.equal(result.success, true);
  const [response] = s.saved('RideResponse');
  assert.equal(response.fields.status, 'WAITING');
  assert.equal(response.fields.cost, 12.5);
  assert.equal(response.fields.seen, false);
  assert.equal(response.fields.seenByDriver, false);
  assert.equal(response.fields.rideRequestId, 'req-1');
  assert.equal(response.fields.additionalNote, 'near the park');
  assert.deepEqual(response.fields.respondedBy, pointer('driver'));
  assert.deepEqual(Object.keys(response.acl.read).filter(id => response.acl.read[id]).sort(),
    ['driver', 'rider']);
  const [request] = s.saved('RideRequest');
  assert.equal(request.relations.initiatedBy.added.length, 1);
  await push.enqueue({object: response});
  assert.deepEqual(s.deliveries().map(row => row.fields.user.objectId), ['rider']);
  const again = await handlers.sendRideResponse({user: s.user('driver'),
    params: {rideResponseId: UUID2, rideRequestId: 'req-1', cost: 12.5}});
  assert.equal(again.duplicate, true);
  assert.equal(s.saved('RideResponse').length, 1);
});

test('sendRideResponse guard rails: audience, expiry, status and cost', async () => {
  const s = makeParse();
  s.fixture('User', 'rider');
  s.fixture('User', 'driver');
  s.fixture('User', 'stranger');
  const fresh = s.fixture('RideRequest', 'req-1', {requestedBy: pointer('rider'), status: 'Pending',
    targetMembers: [pointer('driver')]});
  const {handlers} = load(s, 'sendRideResponse.cjs');
  const params = {rideResponseId: UUID, rideRequestId: 'req-1', cost: 10};
  const outside = await handlers.sendRideResponse({user: s.user('stranger'), params});
  assert.equal(outside.success, false);
  assert.match(outside.message, /not addressed/);
  fresh.createdAt = new Date(Date.now() - 31 * 60 * 1000);
  const expired = await handlers.sendRideResponse({user: s.user('driver'), params});
  assert.match(expired.message, /expired/);
  fresh.createdAt = new Date();
  fresh.fields.status = 'Selected';
  const closed = await handlers.sendRideResponse({user: s.user('driver'), params});
  assert.match(closed.message, /no longer pending/);
  fresh.fields.status = 'Pending';
  await assert.rejects(handlers.sendRideResponse({user: s.user('driver'),
    params: {...params, cost: 'abc'}}), /cost/);
  await assert.rejects(handlers.sendRideResponse({user: s.user('driver'),
    params: {...params, cost: -1}}), /cost/);
  await assert.rejects(handlers.sendRideResponse({user: s.user('driver'),
    params: {...params, rideResponseId: 'nope'}}), /UUID/);
  assert.equal(s.state.saves.length, 0);
});

test('resolveRideResponse accept selects the driver and wakes every offerer', async () => {
  const s = makeParse();
  s.fixture('User', 'rider');
  s.fixture('User', 'driver');
  s.fixture('User', 'driver-2');
  const request = s.fixture('RideRequest', 'req-1', {requestedBy: pointer('rider'), status: 'Pending'});
  const first = s.fixture('RideResponse', 'resp-1', {respondedBy: pointer('driver'),
    rideRequestId: 'req-1', status: 'WAITING'});
  s.fixture('RideResponse', 'resp-2', {respondedBy: pointer('driver-2'),
    rideRequestId: 'req-1', status: 'WAITING'});
  const {handlers} = load(s, 'resolveRideResponse.cjs');
  const result = await handlers.resolveRideResponse({user: s.user('rider'),
    params: {rideResponseId: 'resp-1', action: 'accept'}});
  assert.equal(result.success, true);
  assert.equal(first.fields.status, 'CONFIRMED');
  assert.equal(first.fields.seen, true);
  assert.equal(first.fields.seenByDriver, false);
  assert.equal(request.fields.status, 'Selected');
  assert.deepEqual(request.fields.selectedUser, pointer('driver'));
  assert.deepEqual(s.deliveries().map(row => row.fields.user.objectId).sort(), ['driver', 'driver-2']);
  for (const row of s.deliveries()) assert.equal(row.fields.eventId, 'RideRequest:req-1:resolved');
});

test('resolveRideResponse reject marks REJECTED and wakes only that driver', async () => {
  const s = makeParse();
  s.fixture('User', 'rider');
  s.fixture('User', 'driver');
  const request = s.fixture('RideRequest', 'req-1', {requestedBy: pointer('rider'), status: 'Pending'});
  const first = s.fixture('RideResponse', 'resp-1', {respondedBy: pointer('driver'),
    rideRequestId: 'req-1', status: 'WAITING'});
  const {handlers} = load(s, 'resolveRideResponse.cjs');
  const result = await handlers.resolveRideResponse({user: s.user('rider'),
    params: {rideResponseId: 'resp-1', action: 'reject'}});
  assert.equal(result.success, true);
  assert.equal(first.fields.status, 'REJECTED');
  assert.equal(request.fields.status, 'Pending');
  const deliveries = s.deliveries();
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].fields.user.objectId, 'driver');
  assert.equal(deliveries[0].fields.eventId, 'RideResponse:resp-1:rejected');
});

test('resolveRideResponse enforces requester authority and one-shot resolution', async () => {
  const s = makeParse();
  s.fixture('User', 'rider');
  s.fixture('User', 'driver');
  s.fixture('User', 'stranger');
  const request = s.fixture('RideRequest', 'req-1', {requestedBy: pointer('rider'), status: 'Pending'});
  const first = s.fixture('RideResponse', 'resp-1', {respondedBy: pointer('driver'),
    rideRequestId: 'req-1', status: 'WAITING'});
  const {handlers} = load(s, 'resolveRideResponse.cjs');
  await assert.rejects(handlers.resolveRideResponse({user: s.user('stranger'),
    params: {rideResponseId: 'resp-1', action: 'accept'}}), /only the requester/);
  await assert.rejects(handlers.resolveRideResponse({user: s.user('rider'),
    params: {rideResponseId: 'resp-1', action: 'maybe'}}), /accept or reject/);
  await assert.rejects(handlers.resolveRideResponse({user: s.user('rider'),
    params: {rideResponseId: 'missing', action: 'accept'}}), /no such ride response/);
  request.fields.status = 'Selected';
  const closed = await handlers.resolveRideResponse({user: s.user('rider'),
    params: {rideResponseId: 'resp-1', action: 'accept'}});
  assert.equal(closed.success, false);
  assert.match(closed.message, /no longer pending/);
  assert.equal(first.fields.status, 'WAITING');
  first.fields.status = 'REJECTED';
  const again = await handlers.resolveRideResponse({user: s.user('rider'),
    params: {rideResponseId: 'resp-1', action: 'reject'}});
  assert.equal(again.duplicate, true);
  assert.equal(s.deliveries().length, 0);
});

test('updateRideStatus lets the selected driver progress the ride and wakes the rider', async () => {
  const s = makeParse();
  s.fixture('User', 'rider');
  s.fixture('User', 'driver');
  s.fixture('User', 'stranger');
  const request = s.fixture('RideRequest', 'req-1', {requestedBy: pointer('rider'),
    selectedUser: pointer('driver'), status: 'Selected', pickupReached: false, rideCompleted: false});
  const loose = s.fixture('RideRequest', 'req-2', {requestedBy: pointer('rider'), status: 'Pending',
    overlayDismissed: false});
  const {handlers} = load(s, 'resolveRideResponse.cjs');
  const result = await handlers.updateRideStatus({user: s.user('driver'),
    params: {rideRequestId: 'req-1', flag: 'pickupReached'}});
  assert.equal(result.success, true);
  assert.equal(request.fields.pickupReached, true);
  let deliveries = s.deliveries();
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].fields.user.objectId, 'rider');
  assert.equal(deliveries[0].fields.eventId, 'RideRequest:req-1:pickupReached');
  const again = await handlers.updateRideStatus({user: s.user('driver'),
    params: {rideRequestId: 'req-1', flag: 'pickupReached'}});
  assert.equal(again.duplicate, true);
  assert.equal(s.deliveries().length, 1);
  await assert.rejects(handlers.updateRideStatus({user: s.user('rider'),
    params: {rideRequestId: 'req-1', flag: 'rideCompleted'}}), /selected driver/);
  await assert.rejects(handlers.updateRideStatus({user: s.user('stranger'),
    params: {rideRequestId: 'req-1', flag: 'rideCompleted'}}), /only ride participants/);
  await assert.rejects(handlers.updateRideStatus({user: s.user('driver'),
    params: {rideRequestId: 'req-1', flag: 'nonsense'}}), /flag/);
  const dismissed = await handlers.updateRideStatus({user: s.user('rider'),
    params: {rideRequestId: 'req-2', flag: 'overlayDismissed'}});
  assert.equal(dismissed.success, true);
  assert.equal(loose.fields.overlayDismissed, true);
  deliveries = s.deliveries();
  assert.equal(deliveries.length, 1);
});

test('addRideNote is participant-only and nudges the counterparty, not the writer', async () => {
  const s = makeParse();
  s.fixture('User', 'rider');
  s.fixture('User', 'driver');
  s.fixture('User', 'stranger');
  s.fixture('RideRequest', 'req-1', {requestedBy: pointer('rider'), selectedUser: pointer('driver'),
    status: 'Selected'});
  s.fixture('RideResponse', 'resp-1', {respondedBy: pointer('driver'), rideRequestId: 'req-1',
    status: 'CONFIRMED'});
  const {handlers, push} = load(s, 'resolveRideResponse.cjs');
  const driver = s.user('driver', {firstName: 'Doug', lastName: 'Driver'});
  const result = await handlers.addRideNote({user: driver,
    params: {rideResponseId: 'resp-1', note: '  at the gate  '}});
  assert.equal(result.success, true);
  const [note] = s.saved('AdditionalNote4Ride');
  assert.equal(note.fields.writerId, 'driver');
  assert.equal(note.fields.writerName, 'Doug Driver');
  assert.equal(note.fields.note, 'at the gate');
  assert.equal(note.fields.rideResponseId, 'resp-1');
  assert.deepEqual(Object.keys(note.acl.read).filter(id => note.acl.read[id]).sort(),
    ['driver', 'rider']);
  await push.enqueue({object: note});
  assert.deepEqual(s.deliveries().map(row => row.fields.user.objectId), ['rider']);
  await assert.rejects(handlers.addRideNote({user: s.user('stranger'),
    params: {rideResponseId: 'resp-1', note: 'hello'}}), /only ride participants/);
  await assert.rejects(handlers.addRideNote({user: driver,
    params: {rideResponseId: 'resp-1', note: '   '}}), /invalid note/);
});

test('markRideResponseSeen is per-party', async () => {
  const s = makeParse();
  s.fixture('User', 'rider');
  s.fixture('User', 'driver');
  s.fixture('RideRequest', 'req-1', {requestedBy: pointer('rider'), status: 'Selected'});
  const response = s.fixture('RideResponse', 'resp-1', {respondedBy: pointer('driver'),
    rideRequestId: 'req-1', status: 'CONFIRMED', seen: false, seenByDriver: false});
  const {handlers} = load(s, 'resolveRideResponse.cjs');
  await assert.rejects(handlers.markRideResponseSeen({user: s.user('driver'),
    params: {rideResponseId: 'resp-1', by: 'rider'}}), /only the rider/);
  const asDriver = await handlers.markRideResponseSeen({user: s.user('driver'),
    params: {rideResponseId: 'resp-1', by: 'driver'}});
  assert.equal(asDriver.success, true);
  assert.equal(response.fields.seenByDriver, true);
  const asRider = await handlers.markRideResponseSeen({user: s.user('rider'),
    params: {rideResponseId: 'resp-1', by: 'rider'}});
  assert.equal(asRider.success, true);
  assert.equal(response.fields.seen, true);
  const again = await handlers.markRideResponseSeen({user: s.user('driver'),
    params: {rideResponseId: 'resp-1', by: 'driver'}});
  assert.equal(again.duplicate, true);
});

test('saveDriverProfile upserts one profile with strict validation', async () => {
  const s = makeParse();
  s.fixture('User', 'driver');
  const {handlers} = load(s, 'rideProfile.cjs');
  const params = {pickUpCost: 5, perMinuteCost: 1, perMileCost: 2, currency: '$',
    isCashAccepted: true, isSilverAccepted: true, isCryptoAccepted: true,
    isBarteringAccepted: false, isCreditCardAccepted: false};
  await assert.rejects(handlers.saveDriverProfile({params}), /logged in/);
  await assert.rejects(handlers.saveDriverProfile({user: s.user('driver'),
    params: {...params, pickUpCost: 'x'}}), /pickUpCost/);
  await assert.rejects(handlers.saveDriverProfile({user: s.user('driver'),
    params: {...params, perMileCost: -1}}), /perMileCost/);
  await assert.rejects(handlers.saveDriverProfile({user: s.user('driver'),
    params: {...params, currency: ''}}), /currency/);
  await assert.rejects(handlers.saveDriverProfile({user: s.user('driver'),
    params: {...params, isCashAccepted: 1}}), /isCashAccepted/);
  assert.equal(s.state.saves.length, 0);
  const result = await handlers.saveDriverProfile({user: s.user('driver'), params});
  assert.equal(result.success, true);
  const [profile] = s.saved('DriverProfile');
  assert.equal(profile.fields.pickUpCost, 5);
  assert.equal(profile.fields.perMileCost, 2);
  assert.equal(profile.fields.currency, '$');
  assert.equal(profile.fields.isCryptoAccepted, true);
  assert.equal(profile.acl.publicRead, true);
  const updated = await handlers.saveDriverProfile({user: s.user('driver'),
    params: {...params, pickUpCost: 7}});
  assert.equal(updated.success, true);
  assert.equal(s.saved('DriverProfile').length, 1);
  assert.equal(profile.fields.pickUpCost, 7);
});

test('submitReview requires a completed ride and upserts one review per reviewer', async () => {
  const s = makeParse();
  s.fixture('User', 'rider');
  s.fixture('User', 'driver');
  s.fixture('User', 'stranger');
  const {handlers} = load(s, 'rideProfile.cjs');
  const params = {ratedUserId: 'driver', rating: 5, title: 'great', comment: 'on time'};
  await assert.rejects(handlers.submitReview({user: s.user('rider'),
    params: {...params, ratedUserId: 'rider'}}), /review yourself/);
  await assert.rejects(handlers.submitReview({user: s.user('rider'),
    params: {...params, rating: 6}}), /rating/);
  await assert.rejects(handlers.submitReview({user: s.user('rider'),
    params: {...params, rating: 0}}), /rating/);
  const noRide = await handlers.submitReview({user: s.user('rider'), params});
  assert.equal(noRide.success, false);
  assert.match(noRide.message, /completed ride/);
  assert.equal(s.saved('Review').length, 0);
  s.fixture('RideRequest', 'req-1', {requestedBy: pointer('rider'), selectedUser: pointer('driver'),
    status: 'Selected', rideCompleted: true});
  s.fixture('RideRequest', 'req-2', {requestedBy: pointer('rider'), selectedUser: pointer('stranger'),
    status: 'Selected', rideCompleted: true});
  await assert.rejects(handlers.submitReview({user: s.user('rider'),
    params: {...params, rideRequestId: 'req-2'}}), /does not involve/);
  const missingRide = await handlers.submitReview({user: s.user('rider'),
    params: {...params, rideRequestId: 'missing'}});
  assert.equal(missingRide.success, false);
  assert.match(missingRide.message, /completed ride/);
  const result = await handlers.submitReview({user: s.user('rider'),
    params: {...params, rideRequestId: 'req-1'}});
  assert.equal(result.success, true);
  const [review] = s.saved('Review');
  assert.deepEqual(review.fields.ratedUser, pointer('driver'));
  assert.deepEqual(review.fields.ratedBy, pointer('rider'));
  assert.equal(review.fields.rideRequestId, 'req-1');
  assert.equal(review.fields.rating, 5);
  assert.equal(review.fields.title, 'great');
  assert.equal(review.fields.comment, 'on time');
  assert.equal(review.acl.publicRead, true);
  const again = await handlers.submitReview({user: s.user('rider'),
    params: {...params, rating: 4, title: 'updated', rideRequestId: 'req-1'}});
  assert.equal(again.success, true);
  assert.equal(again.updated, true);
  assert.equal(s.saved('Review').length, 1);
  assert.equal(review.fields.rating, 4);
  assert.equal(review.fields.title, 'updated');
  assert.equal(review.fields.comment, 'on time');
  const fromDriver = await handlers.submitReview({user: s.user('driver'),
    params: {ratedUserId: 'rider', rating: 4, title: 'good passenger',
      rideRequestId: 'req-1'}});
  assert.equal(fromDriver.success, true);
  assert.equal(fromDriver.updated, false);
  assert.equal(s.saved('Review').length, 2);
});
