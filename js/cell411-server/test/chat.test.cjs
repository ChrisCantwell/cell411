const {test} = require("node:test");
const assert = require("node:assert/strict");

const store = {};
const friends = {};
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
  exists(key) { this.filters[key] = {exists: true}; return this; }
  async get(id) {
    const row = (store[this.type] || {})[id];
    if (!row) throw new Error(`${this.type} ${id} not found`);
    return row;
  }
  async each(callback) {
    let rows = Object.values(store[this.type] || {});
    if (this.filters.objectId) rows = rows.filter((row) => row.id === this.filters.objectId);
    if (this.filters.owner) rows = rows.filter((row) => row.get("owner")?.id === this.filters.owner.id);
    if (Object.hasOwn(this.filters, "chatRoom")) {
      rows = rows.filter((row) => row.get("chatRoom") === this.filters.chatRoom);
    }
    if (this.filters.chatRoomFilter) rows = rows.filter((row) => row.get("chatRoom"));
    for (const row of rows) await callback(row);
  }
}

class FriendQuery extends Query {
  constructor(ownerId) { super("_User"); this.ownerId = ownerId; }
  async count() { return friends[this.ownerId]?.has(this.filters.objectId) ? 1 : 0; }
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
  setCLP(clp) { this.clp = clp; }
  async get() { return {fields: schemas[this.className]?.fields || {}}; }
  async update() { schemas[this.className] = {fields: {...(schemas[this.className]?.fields || {}), ...this.fields}, clp: this.clp || schemas[this.className]?.clp}; }
}

function user(id) {
  return {id, className: "_User", relation() { return {query: () => new FriendQuery(id)}; }};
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
