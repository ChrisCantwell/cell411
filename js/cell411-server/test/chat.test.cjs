const {test} = require("node:test");
const assert = require("node:assert/strict");

const store = {};
const friends = {};
const blocked = {};
let sequence = 1;
const schemas = {};

class ACL {
  constructor() { this.read = []; this.publicRead = true; }
  setReadAccess(id) { this.read.push(id); }
  setPublicReadAccess(allowed) { this.publicRead = allowed; }
  setPublicWriteAccess() {}
}

class Query {
  constructor(type) { this.type = type; this.filters = {}; }
  equalTo(key, value) { this.filters[key] = value; return this; }
  containsAll(key, values) { this.filters[key] = {all: values}; return this; }
  exists(key) { this.filters[key] = {exists: true}; return this; }
  async get(id) {
    const row = (store[this.type] || {})[id];
    if (!row) throw new Error(`${this.type} ${id} not found`);
    return row;
  }
  async each(callback) {
    let rows = Object.values(store[this.type] || {});
    for (const [key, value] of Object.entries(this.filters)) {
      rows = rows.filter((row) => {
        const actual = key === "objectId" ? row.id : row.get(key);
        if (value && value.exists) return Boolean(actual);
        if (value && value.all) return Array.isArray(actual) && value.all.every(item => actual.includes(item));
        if (key === "participantIds") throw new Error("Use explicit array membership for PostgreSQL JSON arrays");
        if (Array.isArray(actual)) return actual.includes(value);
        return (actual?.id || actual) === (value?.id || value);
      });
    }
    for (const row of rows) await callback(row);
  }
}

class FriendQuery extends Query {
  constructor(ownerId, field = "friends") { super("_User"); this.ownerId = ownerId; this.field = field; }
  async count() { return (this.field === "spamUsers" ? blocked : friends)[this.ownerId]?.has(this.filters.objectId) ? 1 : 0; }
  async each(callback) {
    for (const id of friends[this.ownerId] || []) await callback({id});
  }
}

class Obj {
  constructor(className) {
    this.className = className;
    this.fields = {};
    this.existed = () => Boolean(this.saved);
  }
  get(key) { return this.fields[key]; }
  set(key, value) { this.fields[key] = value; if (key === "objectId") this.id = value; }
  unset(key) { delete this.fields[key]; }
  setACL(acl) { this.acl = acl; }
  relation() { return {query: () => new MemberQuery(this)}; }
  async save() {
    if (!this.id) this.id = `id-${sequence++}`;
    this.saved = true;
    store[this.className][this.id] = this;
  }
}

class MemberQuery extends Query {
  constructor(entity) { super("_User"); this.entity = entity; }
  async each(callback) {
    for (const id of this.entity.get("members") || []) await callback({id});
  }
}

class Schema {
  constructor(className) { this.className = className; this.fields = {}; this.clp = null; }
  addString(name) { this.fields[name] = {type: "String"}; }
  addPointer(name, targetClass) { this.fields[name] = {type: "Pointer", targetClass}; }
  addFile(name) { this.fields[name] = {type: "File"}; }
  addDate(name) { this.fields[name] = {type: "Date"}; }
  addBoolean(name) { this.fields[name] = {type: "Boolean"}; }
  addArray(name) { this.fields[name] = {type: "Array"}; }
  setCLP(clp) { this.clp = clp; }
  async get() { return {fields: schemas[this.className]?.fields || {}}; }
  async update() { schemas[this.className] = {fields: {...(schemas[this.className]?.fields || {}), ...this.fields}, clp: this.clp || schemas[this.className]?.clp}; }
}

function user(id) {
  return {id, className: "_User", relation(field) { return {query: () => new FriendQuery(id, field)}; }};
}

class StoredFile {
  constructor(name, data) {
    this._name = name;
    this._data = data && data.base64 ? data.base64 : "";
  }
  name() { return this._name; }
  async getData() { return this._data; }
  url() { return `https://files.example.invalid/${this._name}`; }
  async save() {
    this._name = `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa_${this._name}`;
    return this;
  }
  async destroy() { this.destroyed = true; }
}

global.Parse = {
  ACL,
  Query,
  Object: Obj,
  Schema,
  File: StoredFile,
  User: {createWithoutData: (id) => user(id)},
  Cloud: {define() {}, beforeSave() {}, beforeDelete() {}, beforeSaveFile() {}},
};

const chat = require("../cloud/lib/chat.cjs");

function reset() {
  for (const name of ["Alert", "PrivateCell", "PublicCell", "ChatRoom", "ChatMsg"]) store[name] = {};
  for (const key of Object.keys(friends)) delete friends[key];
  for (const key of Object.keys(blocked)) delete blocked[key];
}

function entity(className, id, fields) {
  const row = new Obj(className);
  row.id = id;
  row.saved = true;
  row.fields = {owner: user(fields.owner), ...fields, owner: user(fields.owner)};
  store[className][id] = row;
  return row;
}

async function nonMember() {
  reset();
  entity("PrivateCell", "cell", {owner: "owner", members: [], name: "Friends"});
  await assert.rejects(chat.openChat(user("stranger"), "PrivateCell", "cell"), /not a member/);
  assert.equal(Object.keys(store.ChatRoom).length, 0);
}

async function mutualFriends() {
  reset();
  friends.owner = new Set(["friend"]);
  friends.friend = new Set(["owner"]);
  entity("PrivateCell", "cell", {owner: "owner", members: ["friend", "former"], name: "Friends"});
  const opened = await chat.openChat(user("friend"), "PrivateCell", "cell");
  const room = store.ChatRoom[opened.roomId];
  assert.equal(opened.name, "Friends");
  assert.deepEqual(room.acl.read.sort(), ["friend", "owner"]);
  assert.equal(room.acl.publicRead, false);
  assert.equal(room.get("entityClass"), "PrivateCell");
  assert.equal(schemas.ChatRoom.clp.create.requiresAuthentication, undefined);
  assert.equal(schemas.ChatMsg.clp.create.requiresAuthentication, true);
  await assert.rejects(chat.openChat(user("former"), "PrivateCell", "cell"), /not a member/);
}

async function textOnly() {
  reset();
  friends.owner = new Set(["friend"]);
  friends.friend = new Set(["owner"]);
  const cell = entity("PrivateCell", "cell", {owner: "owner", members: ["friend"], name: "Friends"});
  const opened = await chat.openChat(user("owner"), "PrivateCell", "cell");
  const room = store.ChatRoom[opened.roomId];
  const message = new Obj("ChatMsg");
  message.set("text", "  hello  ");
  message.set("chatRoom", room);
  await chat.beforeSaveChatMsg({user: user("friend"), object: message});
  assert.equal(message.get("text"), "hello");
  assert.equal(message.get("owner").id, "friend");
  assert.deepEqual(message.acl.read.sort(), ["friend", "owner"]);
  const {execFileSync} = require("child_process");
  const jpeg = execFileSync("python3", ["-c", "from PIL import Image; from io import BytesIO; b=BytesIO(); Image.new('RGB',(32,16),'red').save(b,format='JPEG'); import sys; sys.stdout.buffer.write(b.getvalue())"]);
  const picture = new Obj("ChatMsg");
  picture.set("text", "pic");
  picture.set("image", {async getData() { return jpeg.toString("base64"); }, name() { return "chat.jpg"; }});
  picture.set("chatRoom", room);
  await chat.beforeSaveChatMsg({user: user("friend"), object: picture});
  assert.equal(picture.get("text"), "pic");
  assert.ok(picture.get("imageExpiresAt") instanceof Date);
  assert.ok(picture.get("imageExpiresAt").getTime() > Date.now() + 6 * 86400000);
  const located = new Obj("ChatMsg");
  located.set("text", "pin");
  located.set("location", {latitude: 1, longitude: 2});
  located.set("chatRoom", room);
  await assert.rejects(chat.beforeSaveChatMsg({user: user("friend"), object: located}), /locations/);
  const stranger = new Obj("ChatMsg");
  stranger.set("text", "nope");
  stranger.set("chatRoom", room);
  await assert.rejects(chat.beforeSaveChatMsg({user: user("stranger"), object: stranger}), /not a member/);
  message.saved = true;
  await assert.rejects(chat.beforeSaveChatMsg({user: user("friend"), object: message}), /edited/);
  cell.set("chatRoom", room);
  friends.owner.delete("friend");
  friends.friend.delete("owner");
  await chat.refreshEntityRoom(cell);
  assert.deepEqual(room.acl.read, ["owner"]);
}

async function expiredAlert() {
  reset();
  const alert = entity("Alert", "alert", {owner: "owner", audience: [user("friend")], problemType: "Medical"});
  alert.createdAt = new Date(Date.now() - chat.ALERT_CHAT_MS - 1000);
  const opened = await chat.ensureChatRoomForAlert(alert);
  const room = store.ChatRoom[opened.roomId];
  assert.equal(alert.get("chatRoom"), room);
  const message = new Obj("ChatMsg");
  message.set("text", "late");
  message.set("chatRoom", room);
  await assert.rejects(chat.beforeSaveChatMsg({user: user("friend"), object: message}), /expired/);
}

test("chat rooms follow current membership and store text or a resized photo", async () => {
  await nonMember();
  await mutualFriends();
  await textOnly();
  await expiredAlert();
});


test("friend conversations reuse one private room and reject nonfriends, blocks and forged participants", async () => {
  reset();
  await assert.rejects(chat.openChat(null, "_User", "friend"), /not logged in/);
  await assert.rejects(chat.openChat(user("owner"), "_User", "owner"), /invalid/);
  await assert.rejects(chat.openChat(user("owner"), "_User", "friend"), /mutual/);
  friends.owner = new Set(["friend"]);
  await assert.rejects(chat.openChat(user("owner"), "_User", "friend"), /mutual/);
  assert.equal(Object.keys(store.ChatRoom).length, 0);
  friends.friend = new Set(["owner"]);
  const [first, second] = await Promise.all([
    chat.openChat(user("owner"), "_User", "friend"),
    chat.openChat(user("friend"), "_User", "owner"),
  ]);
  assert.equal(first.roomId, second.roomId);
  assert.equal(Object.keys(store.ChatRoom).length, 1);
  const room = store.ChatRoom[first.roomId];
  assert.deepEqual(room.acl.read.sort(), ["friend", "owner"]);
  assert.equal(room.acl.publicRead, false);
  assert.equal(schemas.ChatRoom.fields.participantIds.type, "Array");
  assert.equal((await chat.listDirectRooms(user("owner"))).length, 1);
  assert.equal((await chat.listDirectRooms(user("stranger"))).length, 0);
  const message = new Obj("ChatMsg"); message.set("text", "fixture only"); message.set("chatRoom", room);
  await assert.rejects(chat.beforeSaveChatMsg({user: user("stranger"), object: message}), /not a member/);
  await chat.beforeSaveChatMsg({user: user("friend"), object: message});
  assert.equal(message.get("owner").id, "friend");
  assert.deepEqual(message.acl.read.sort(), ["friend", "owner"]);
  room.set("entityId", "owner:stranger");
  await assert.rejects(chat.beforeSaveChatMsg({user: user("friend"), object: message}), /invalid/);
  room.set("entityId", "friend:owner");
  blocked.friend = new Set(["owner"]);
  await assert.rejects(chat.openChat(user("owner"), "_User", "friend"), /unblocked/);
  await assert.rejects(chat.beforeSaveChatMsg({user: user("owner"), object: message}), /unblocked/);
  assert.equal((await chat.listDirectRooms(user("owner"))).length, 0);
  await chat.refreshDirectRooms(user("friend"));
  assert.deepEqual(room.acl.read, []);
});

test("unfriending revokes direct-room and message ACLs; reopening requires mutual friendship", async () => {
  reset(); friends.owner = new Set(["friend"]); friends.friend = new Set(["owner"]);
  const first = await chat.openChat(user("owner"), "_User", "friend");
  const room = store.ChatRoom[first.roomId];
  const message = new Obj("ChatMsg"); message.set("text", "fixture history"); message.set("chatRoom", room);
  await chat.beforeSaveChatMsg({user: user("owner"), object: message}); await message.save();
  friends.friend.clear();
  await chat.refreshOwnedPrivateRooms(user("owner"));
  assert.deepEqual(room.acl.read, []); assert.deepEqual(message.acl.read, []);
  await assert.rejects(chat.openChat(user("owner"), "_User", "friend"), /mutual/);
  const late = new Obj("ChatMsg"); late.set("text", "no"); late.set("chatRoom", room);
  await assert.rejects(chat.beforeSaveChatMsg({user: user("owner"), object: late}), /mutual/);
  friends.friend.add("owner");
  const reopened = await chat.openChat(user("friend"), "_User", "owner");
  assert.equal(reopened.roomId, first.roomId);
  assert.deepEqual(message.acl.read.sort(), ["friend", "owner"]);
});

test('alert chat opens directly for its audience and uses headline instead of category or note',async()=>{
 reset();
 entity('Alert','alert-headline',{owner:'owner',audience:[{id:'friend'}],problemType:'BrokenCar',headline:'Car stopped on bridge',note:'Long detail '.repeat(100)});
 const room=await chat.openChat(user('friend'),'Alert','alert-headline');
 assert.equal(room.name,'Car stopped on bridge');
 await assert.rejects(chat.openChat(user('stranger'),'Alert','alert-headline'),/not a member/);
 reset();entity('Alert','legacy-alert',{owner:'owner',audience:[],problemType:'General'});
 assert.equal((await chat.openChat(user('owner'),'Alert','legacy-alert')).name,'General');
});
