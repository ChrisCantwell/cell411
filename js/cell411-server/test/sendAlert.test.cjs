const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const uuid = '12345678-1234-4234-8234-123456789abc';
function setup(options = {}) {
  let handler, saves = 0, saved;
  const queries = [];
  class GeoPoint {
    constructor(latitude, longitude) { Object.assign(this, {latitude, longitude}); }
    milesTo(point) { return options.distance ? options.distance(this, point) : 0; }
    kilometersTo(point) { return this.milesTo(point) * 1.609344; }
  }
  class ACL {
    constructor() { this.read = []; this.write = []; }
    setReadAccess(id) { this.read.push(id); }
    setWriteAccess(id) { this.write.push(id); }
  }
  class Query {
    constructor(type) { this.type = type; this.filters = {}; queries.push(this); }
    equalTo(key, value) { this.filters[key] = value; return this; }
    withinMiles() { throw new Error('PostGIS queries forbidden'); }
    limit(value) { this.cap = value; return this; }
    async find(config) {
      assert.equal(config.useMasterKey, true);
      return (options[this.type] || []).filter(row => row.patrolMode === this.filters.patrolMode).slice(0, this.cap);
    }
    static or(...parts) { const q = new Query(parts[0].type); q.parts = parts; return q; }
    async first() { return options.existing || (options.race && saves ? options.race : undefined); }
    async each(callback, config) {
      assert.equal(config.useMasterKey, true);
      const rows = options[this.type] || [];
      for (const row of rows) {
        if (this.parts && !this.parts.some(q => q.filters.owner === row.owner || row.members?.includes(q.filters.members))) continue;
        callback(row);
      }
    }
  }
  class ObjectModel {
    constructor(type) { this.className = type; this.fields = {}; }
    set(key, value) { this.fields[key] = value; if (key === 'objectId') this.id = value; }
    setACL(acl) { this.acl = acl; }
    async save(_, config) { saves++; assert.equal(config.useMasterKey, true); if (options.saveError) throw options.saveError; saved = this; }
  }
  const user = {id: 'owner', relation: () => ({query: () => new Query('friends')})};
  const Parse = {allowCustomObjectId: options.customIds !== false, GeoPoint, ACL, Query, Object: ObjectModel, Cloud: {define(name, fn) { assert.equal(name, 'sendAlert'); handler = fn; }}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../cloud/sendAlert.cjs'), 'utf8'), {Parse, require: name => name.endsWith('alert-headline.cjs') ? require('../cloud/lib/alert-headline.cjs') : ({ ...require('../cloud/lib/images.cjs'), ensureAlertImageSchema: async () => {}, ...(options.images || {}) })});
  const req = {user, params: {alert: {alertId: uuid, problemType: 'Medical', location: new GeoPoint(40, -75)}, audience: ['allFriends']}};
  return {run: handler, req, user, queries, state: () => ({saves, saved}), point: (lat, lon) => new GeoPoint(lat, lon), cell(id, className, owner, members) {
    return {id, className, owner, members, relation: () => ({query: () => new Query(id)})};
  }};
}
test('requires authentication before any queries', async () => {
  const s = setup(); delete s.req.user;
  await assert.rejects(s.run(s.req), /logged in/); assert.equal(s.queries.length, 0);
});
test('rejects malformed alert, unsupported media, non-GeoPoint, problem type, UUID and audience', async () => {
  const cases = [
    r => { r.params.alert = '{'; }, r => { r.params.alert = null; },
    r => { r.params.alert.problemType = 'INVALID'; }, r => { r.params.alert.problemType = 'Video'; },
    r => { r.params.alert.photo = 'file'; }, r => { r.params.alert.video = 'file'; },
    r => { r.params.alert.location = {latitude: 40, longitude: -75}; },
    r => { r.params.alert.location.latitude = NaN; }, r => { r.params.alert.location.longitude = 181; },
    r => { r.params.alert.alertId = 'not-a-uuid'; }, r => { r.params.alert.note = {}; },
    r => { r.params.audience = []; }, r => { r.params.audience = 'allFriends'; },
    r => { r.params.audience = [null]; }, r => { r.params.audience = Array(101).fill('allFriends'); }
  ];
  for (const mutate of cases) { const s = setup(); mutate(s.req); await assert.rejects(s.run(s.req)); assert.equal(s.state().saves, 0); }
});
test('requires custom object ID SDK mode for safe retry', async () => {
  const s = setup({customIds: false}); await assert.rejects(s.run(s.req), /custom object IDs/);
});
test('rejects arbitrary user or unauthorized cell ID without saving', async () => {
  for (const id of ['arbitrary-user', 'secret-cell']) {
    const options = {}; const s = setup(options);
    options.PrivateCell = [s.cell('secret-cell', 'PrivateCell', {id: 'other'}, [])];
    s.req.params.audience = [id]; await assert.rejects(s.run(s.req), /unauthorized/); assert.equal(s.state().saves, 0);
  }
});
test('deduplicates authorized cell members and friends; restricts ACL to owner/audience', async () => {
  const options = {friends: [{id: 'friend'}], cell: [{id: 'friend'}, {id: 'member'}]};
  const s = setup(options); options.PrivateCell = [s.cell('cell', 'PrivateCell', s.user, [])];
  s.req.params.audience = ['cell', 'allFriends', 'cell'];
  const result = await s.run(s.req); const {saved, saves} = s.state();
  assert.equal(saves, 1); assert.equal(result.alert, uuid); assert.equal(result.alertId, uuid); assert.equal(result.count, 3);
  assert.equal(JSON.stringify(saved.fields.audience.map(x => x.objectId).sort()), JSON.stringify(['friend','member','owner']));
  assert.deepEqual(saved.acl.read, ['owner', 'friend', 'member']); assert.deepEqual(saved.acl.write, ['owner']);
  assert.equal(saved.fields.status, 'ACTIVE'); assert.equal(saved.fields.owner, s.user);
});
test('allCells includes only authorized public cells; global limits patrol radius', async () => {
  const options = {pub: [{id: 'member'}], priv: [{id: 'private-member'}], _User: []};
  const s = setup(options);
  options._User = [{id: 'patroller', patrolMode: true, get: () => s.point(40, -75)}];
  options.PublicCell = [s.cell('pub', 'PublicCell', null, [s.user]), s.cell('other', 'PublicCell', null, [])];
  options.PrivateCell = [s.cell('priv', 'PrivateCell', s.user, [])];
  s.req.params.audience = ['allCells', 'global'];
  const result = await s.run(s.req); assert.equal(result.count, 3);
  const patrol = s.queries.find(q => q.type === '_User');
  assert.equal(patrol.filters.patrolMode, true); assert.equal(patrol.cap, 1001);
  assert.equal(s.state().saved.fields.isGlobal, true);
});
test('propagates persistence failures without success', async () => {
  const error = new Error('database unavailable'); const s = setup({saveError: error});
  await assert.rejects(s.run(s.req), error); assert.equal(s.state().saves, 1);
});
test('same-owner retry returns original count and ID without another save', async () => {
  const existing = {id: uuid, get: key => key === 'owner' ? {id: 'owner'} : ['owner', 'friend']};
  const s = setup({existing}); const result = await s.run(s.req);
  assert.equal(result.count, 2); assert.equal(result.alertId, uuid); assert.equal(s.state().saves, 0);
});
test('another owner cannot reuse UUID', async () => {
  const s = setup({existing: {id: uuid, get: () => ({id: 'other'})}});
  await assert.rejects(s.run(s.req), /another caller/); assert.equal(s.state().saves, 0);
});
test('concurrent duplicate resolves winner after save collision', async () => {
  const race = {id: uuid, get: key => key === 'owner' ? {id: 'owner'} : ['owner']};
  const s = setup({saveError: new Error('duplicate'), race});
  assert.equal((await s.run(s.req)).alert, uuid); assert.equal(s.state().saves, 1);
});

test('wire GeoPoint is converted before patrol queries and persistence, including JSON alerts', async () => {
  for (const serialized of [false, true]) {
    let measuredFrom;
    const options = {distance: (from) => { measuredFrom = from; return 0; }};
    const s = setup(options);
    options._User = [{id: 'patroller', patrolMode: true, get: () => s.point(40, -75)}];
    s.req.params.alert.location = {__type: 'GeoPoint', latitude: 40, longitude: -75};
    s.req.params.audience = ['global'];
    if (serialized) s.req.params.alert = JSON.stringify(s.req.params.alert);
    const result = await s.run(s.req);
    const location = s.state().saved.fields.location;
    assert.equal(location.constructor.name, 'GeoPoint');
    assert.equal(location.latitude, 40); assert.equal(location.longitude, -75);
    assert.equal(measuredFrom, location);
    assert.equal(result.success, true);
  }
});
test('wire GeoPoint rejects missing, malformed, nonnumeric and out-of-range coordinates before queries', async () => {
  const invalid = [null, {}, {latitude: 40, longitude: -75},
    ...['Point', null].map(__type => ({__type, latitude: 40, longitude: -75})),
    ...[undefined, null, '40', NaN, Infinity, -Infinity, 91, -91].map(latitude =>
      ({__type: 'GeoPoint', latitude, longitude: -75})),
    ...[undefined, null, '-75', NaN, Infinity, -Infinity, 181, -181].map(longitude =>
      ({__type: 'GeoPoint', latitude: 40, longitude}))];
  for (const location of invalid) {
    const s = setup(); s.req.params.alert.location = location;
    await assert.rejects(s.run(s.req), /valid GeoPoint/);
    assert.equal(s.queries.length, 0); assert.equal(s.state().saves, 0);
  }
});
test('wire GeoPoint accepts inclusive coordinate boundaries', async () => {
  for (const [latitude, longitude] of [[90, 180], [-90, -180], [0, 0]]) {
    const s = setup(); s.req.params.alert.location = {__type: 'GeoPoint', latitude, longitude};
    await s.run(s.req);
    assert.equal(s.state().saved.fields.location.latitude, latitude);
    assert.equal(s.state().saved.fields.location.longitude, longitude);
  }
});

test('global filters opted-in valid locations with inclusive 50-mile radius and keeps requester', async () => {
  const options = {distance: (_, point) => point.distance};
  const s = setup(options);
  const at = distance => Object.assign(s.point(40, -75), {distance});
  options._User = [
    ['inside', at(49.999)], ['boundary', at(50)], ['outside', at(50.001)],
    ['missing', undefined], ['null', null], ['plain', {latitude: 40, longitude: -75}],
    ['invalid', s.point(91, 0)], ['nonfinite', s.point(NaN, 0)],
    ['bad-distance', at(NaN)], ['negative-distance', at(-1)]
  ].map(([id, point]) => ({id, patrolMode: true, get: () => point}));
  options._User.push({id: 'not-opted-in', patrolMode: false, get: () => at(0)});
  s.req.params.audience = ['global'];
  await s.run(s.req);
  assert.equal(JSON.stringify(s.state().saved.fields.audience.map(x => x.objectId).sort()), JSON.stringify(['boundary','inside','owner']));
});
test('global caps query at 1001 and rejects overflow before persistence', async () => {
  for (const count of [1000, 1001, 1100]) {
    const options = {}; const s = setup(options);
    options._User = Array.from({length: count}, (_, i) => ({id: `patrol-${i}`, patrolMode: true, get: () => undefined}));
    s.req.params.audience = ['global'];
    if (count > 1000) {
      await assert.rejects(s.run(s.req), /exceeds safe limit/);
      assert.equal(s.state().saves, 0);
    } else {
      const result = await s.run(s.req); assert.equal(result.count, 1);
    }
    assert.equal(s.queries.find(q => q.type === '_User').cap, 1001);
  }
});

test('optional alert image is validated after authorization and committed atomically with recipient ACL', async () => {
  let calls = 0;
  const s = setup({friends: [{id:'recipient'}], images: {prepareAlertImage: async data => { calls++; assert.equal(data, 'anBlZw=='); return '/9j/boundedjpeg'; }}});
  s.req.params.alert.imageData = 'anBlZw==';
  await s.run(s.req);
  const alert = s.state().saved;
  assert.equal(calls, 1); assert.equal(s.state().saves, 1);
  assert.equal(alert.fields.imageData, '/9j/boundedjpeg');
  assert.equal(alert.fields.imageExpired, false);
  assert(Math.abs(alert.fields.imageExpiresAt.getTime() - Date.now() - 7*86400000) < 5000);
  assert.deepEqual(alert.acl.read, ['owner','recipient']);
  assert.equal(alert.fields.photo, undefined); // Never persist a public file URL.
});

test('invalid alert images fail without persistence; no compression before audience authorization', async () => {
  for (const imageData of ['', {}, 4, 'x'.repeat(17*1024*1024), 'https://example.com/image.jpg', 'data:image/png;base64,AAAA', 'not image bytes']) {
    const s = setup(); s.req.params.alert.imageData = imageData;
    await assert.rejects(s.run(s.req)); assert.equal(s.state().saves, 0);
  }
  let calls = 0;
  const s = setup({images:{prepareAlertImage: async () => { calls++; return 'jpeg'; }}});
  s.req.params.alert.imageData = 'anBlZw=='; s.req.params.audience = ['unknown'];
  await assert.rejects(s.run(s.req), /unauthorized/); assert.equal(calls,0);
});

test('same-UUID photo retry neither reprocesses nor overwrites the original alert image', async () => {
  const existing = {id:uuid, get:key => key==='owner' ? {id:'owner'} : ['owner']};
  const s = setup({existing, images:{prepareAlertImage:async () => {throw new Error('must not resize duplicate');}}});
  s.req.params.alert.imageData='anBlZw==';
  assert.equal((await s.run(s.req)).alertId,uuid); assert.equal(s.state().saves,0);
});

test('new headline is normalized and persisted separately from note; legacy missing headline stays valid',async()=>{
 const s=setup();s.req.params.alert.headline='  Car stopped on bridge  ';s.req.params.alert.note='Longer detail';
 await s.run(s.req);assert.equal(s.state().saved.fields.headline,'Car stopped on bridge');assert.equal(s.state().saved.fields.note,'Longer detail');
 const legacy=setup();await legacy.run(legacy.req);assert.equal(legacy.state().saved.fields.headline,undefined);
});
test('rejects blank, multiline, overlong, non-text and control-character headlines before queries or saves',async()=>{
 for(const headline of ['', '   ', 'a'.repeat(81), 'one\ntwo', 'one\rtwo', 'one\u2028two', '\u0000bad', 123]){
  const s=setup();s.req.params.alert.headline=headline;await assert.rejects(s.run(s.req),/headline/);assert.equal(s.state().saves,0);assert.equal(s.queries.length,0);
 }
});
