// Text chat for an alert, private cell, or public cell. Pictures are stored
// for seven days. Locations, edits, and deletes stay off. The old
// beforeSaveChatMsg file is not loaded.
const images = require("./images.cjs");
const master = {useMasterKey: true};
const ALERT_CHAT_MS = 86400 * 1000 * 3;
const CLASSES = new Set(["Alert", "PrivateCell", "PublicCell"]);
const TEXT_LIMIT = 2000;
const directOpens = new Map();
let schemaReady = null;

function pointerId(value) {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.id || value.objectId || null;
}

function memberAcl(ids) {
  const acl = new Parse.ACL();
  acl.setPublicReadAccess(false);
  acl.setPublicWriteAccess(false);
  for (const id of ids) acl.setReadAccess(id, true);
  return acl;
}

async function collect(query) {
  const rows = [];
  await query.each((row) => rows.push(row), master);
  return rows;
}

async function listsFriend(ownerId, friendId) {
  const query = Parse.User.createWithoutData(ownerId).relation("friends").query();
  query.equalTo("objectId", friendId);
  return (await query.count(master)) > 0;
}

async function membersOf(entity) {
  const ownerId = pointerId(entity.get("owner"));
  if (!ownerId) throw new Error("owner is required");
  const ids = new Set([ownerId]);
  if (entity.className === "Alert") {
    for (const person of entity.get("audience") || []) {
      const id = pointerId(person);
      if (id) ids.add(id);
    }
    return [...ids];
  }
  const members = await collect(entity.relation("members").query());
  for (const member of members) {
    if (!member.id || member.id === ownerId) continue;
    if (entity.className === "PrivateCell") {
      if (!(await listsFriend(ownerId, member.id)) || !(await listsFriend(member.id, ownerId))) continue;
    }
    ids.add(member.id);
  }
  return [...ids];
}

function roomName(entity) {
  const name = entity.className === "Alert"
    ? (entity.get("headline") || entity.get("problemType") || "Alert")
    : String(entity.get("name") || "Cell");
  return name.slice(0, 80);
}

function addField(schema, name, field) {
  if (field.type === "String") schema.addString(name);
  else if (field.type === "Pointer") schema.addPointer(name, field.targetClass);
  else if (field.type === "File") schema.addFile(name);
  else if (field.type === "Date") schema.addDate(name);
  else if (field.type === "Boolean") schema.addBoolean(name);
  else if (field.type === "Array") schema.addArray(name);
}

async function setupSchema() {
  const roomFields = {
    name: {type: "String"},
    entityId: {type: "String"},
    entityClass: {type: "String"},
    owner: {type: "Pointer", targetClass: "_User"},
    participantIds: {type: "Array"},
  };
  const messageFields = {
    text: {type: "String"},
    owner: {type: "Pointer", targetClass: "_User"},
    chatRoom: {type: "Pointer", targetClass: "ChatRoom"},
    image: {type: "File"},
    imageExpiresAt: {type: "Date"},
    imageExpired: {type: "Boolean"},
  };
  const authenticated = {requiresAuthentication: true};
  const masterOnly = {};
  await tighten("ChatRoom", roomFields, {
    find: authenticated, get: authenticated, count: authenticated,
    create: masterOnly, update: masterOnly, delete: masterOnly, addField: masterOnly,
  });
  await tighten("ChatMsg", messageFields, {
    find: authenticated, get: authenticated, count: authenticated,
    create: authenticated, update: masterOnly, delete: masterOnly, addField: masterOnly,
  });
}

async function tighten(className, fields, clp) {
  const current = new Parse.Schema(className);
  let known = {};
  try {
    known = (await current.get(master)).fields || {};
  } catch (_) {
    known = {};
  }
  const next = new Parse.Schema(className);
  for (const [name, field] of Object.entries(fields)) {
    if (!known[name]) addField(next, name, field);
  }
  next.setCLP(clp);
  await next.update(master);
}

function ensureSchema() {
  if (!schemaReady) {
    schemaReady = setupSchema().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

function directPair(first, second) {
  if (typeof first !== "string" || typeof second !== "string" || first === second
      || !/^[A-Za-z0-9_-]{1,128}$/.test(first) || !/^[A-Za-z0-9_-]{1,128}$/.test(second)) {
    throw new Error("invalid friend conversation");
  }
  return [first, second].sort();
}

function directIds(room) {
  if (room.get("entityClass") !== "_User") return null;
  const ids = room.get("participantIds");
  if (!Array.isArray(ids) || ids.length !== 2) throw new Error("invalid friend conversation");
  const pair = directPair(ids[0], ids[1]);
  if (pair.join(":") !== room.get("entityId") || pointerId(room.get("owner")) !== pair[0]) {
    throw new Error("invalid friend conversation");
  }
  return pair;
}

async function blocks(first, second) {
  const query = Parse.User.createWithoutData(first).relation("spamUsers").query();
  query.equalTo("objectId", second);
  return (await query.count(master)) > 0;
}

async function directAllowed(ids) {
  return await listsFriend(ids[0], ids[1]) && await listsFriend(ids[1], ids[0])
    && !(await blocks(ids[0], ids[1])) && !(await blocks(ids[1], ids[0]));
}

async function openDirectChat(user, friendId) {
  const ids = directPair(user.id, friendId);
  if (!(await directAllowed(ids))) throw new Error("Only mutual, unblocked friends can message");
  const key = ids.join(":");
  if (directOpens.has(key)) return directOpens.get(key);
  const opening = (async () => {
    await ensureSchema();
    const query = new Parse.Query("ChatRoom");
    query.equalTo("entityClass", "_User"); query.equalTo("entityId", key);
    const existing = await collect(query);
    if (!(await directAllowed(ids))) throw new Error("Only mutual, unblocked friends can message");
    const room = existing[0] || new Parse.Object("ChatRoom");
    room.set("entityClass", "_User"); room.set("entityId", key);
    room.set("participantIds", ids); room.set("owner", Parse.User.createWithoutData(ids[0]));
    room.set("name", "Private conversation"); room.setACL(memberAcl(ids));
    await room.save(null, master);
    await syncMessageAcls(room, ids);
    return {roomId: room.id, name: room.get("name")};
  })();
  directOpens.set(key, opening);
  try { return await opening; }
  finally { if (directOpens.get(key) === opening) directOpens.delete(key); }
}

async function directRoomsFor(user) {
  if (!user || !user.id) return [];
  await ensureSchema();
  const query = new Parse.Query("ChatRoom");
  query.equalTo("entityClass", "_User"); query.containsAll("participantIds", [user.id]);
  return collect(query);
}

async function listDirectRooms(user) {
  const visible = [];
  for (const room of await directRoomsFor(user)) {
    const ids = directIds(room);
    if (ids.includes(user.id) && await directAllowed(ids)) visible.push(room);
  }
  return visible;
}

async function refreshDirectRooms(user) {
  for (const room of await directRoomsFor(user)) {
    const pair = directIds(room);
    const opening = directOpens.get(pair.join(":"));
    if (opening) await opening.catch(() => {});
    const ids = await directAllowed(pair) ? pair : [];
    room.setACL(memberAcl(ids)); await room.save(null, master);
    await syncMessageAcls(room, ids);
  }
}

async function parentOf(room) {
  const entityClass = room.get("entityClass");
  const entityId = room.get("entityId");
  if (!CLASSES.has(entityClass) || typeof entityId !== "string" || !entityId) {
    throw new Error("chat room is not attached");
  }
  return new Parse.Query(entityClass).get(entityId, master);
}

async function syncMessageAcls(room, ids) {
  const query = new Parse.Query("ChatMsg");
  query.equalTo("chatRoom", room);
  const messages = await collect(query);
  const acl = memberAcl(ids);
  for (const message of messages) {
    message.setACL(acl);
    await message.save(null, master);
  }
}

async function saveRoom(entity, ids) {
  await ensureSchema();
  let room = null;
  const existingId = pointerId(entity.get("chatRoom"));
  if (existingId) {
    try {
      room = await new Parse.Query("ChatRoom").get(existingId, master);
    } catch (_) {
      room = null;
    }
  }
  if (!room) room = new Parse.Object("ChatRoom");
  const ownerId = pointerId(entity.get("owner"));
  room.set("name", roomName(entity));
  room.set("entityId", entity.id);
  room.set("entityClass", entity.className);
  room.set("owner", Parse.User.createWithoutData(ownerId));
  room.setACL(memberAcl(ids));
  await room.save(null, master);
  if (pointerId(entity.get("chatRoom")) !== room.id) {
    entity.set("chatRoom", room);
    await entity.save(null, master);
  }
  await syncMessageAcls(room, ids);
  return {roomId: room.id, name: room.get("name")};
}

async function openChat(user, entityClass, entityId) {
  if (!user || !user.id) throw new Error("caller is not logged in");
  if (entityClass === "_User") return openDirectChat(user, entityId);
  if (!CLASSES.has(entityClass) || typeof entityId !== "string" || !entityId || entityId.length > 128) {
    throw new Error("invalid chat entity");
  }
  const entity = await new Parse.Query(entityClass).get(entityId, master);
  const ids = await membersOf(entity);
  if (!ids.includes(user.id)) throw new Error("you are not a member of this chat");
  return saveRoom(entity, ids);
}

async function ensureChatRoomForAlert(alert) {
  if (!alert || !alert.id) throw new Error("alert is required");
  return saveRoom(alert, await membersOf(alert));
}

async function refreshEntityRoom(entity) {
  if (!entity || !entity.id || !CLASSES.has(entity.className)) return;
  const fresh = await new Parse.Query(entity.className).get(entity.id, master);
  if (!pointerId(fresh.get("chatRoom"))) return;
  await saveRoom(fresh, await membersOf(fresh));
}

async function refreshOwnedPrivateRooms(user) {
  if (!user || !user.id) return;
  const query = new Parse.Query("PrivateCell");
  query.equalTo("owner", Parse.User.createWithoutData(user.id));
  query.exists("chatRoom");
  for (const cell of await collect(query)) await refreshEntityRoom(cell);
  await refreshDirectRooms(user);
}

function alertExpired(entity) {
  if (entity.className !== "Alert") return false;
  const created = entity.get("createdAt") || entity.createdAt;
  if (!created) return false;
  return Date.now() - new Date(created).getTime() > ALERT_CHAT_MS;
}

async function beforeSaveChatMsg(req) {
  if (req.master) return;
  if (!req.user || !req.user.id) throw new Error("caller is not logged in");
  const message = req.object;
  if (message.existed()) throw new Error("chat messages cannot be edited");
  if (message.get("location") != null) throw new Error("locations are not available in chat");
  const text = typeof message.get("text") === "string" ? message.get("text").trim() : "";
  const hasImage = message.get("image") != null;
  if (text.length > TEXT_LIMIT || (!text && !hasImage)) throw new Error("enter a message");
  const roomId = pointerId(message.get("chatRoom"));
  if (!roomId) throw new Error("chatroom is required");
  await ensureSchema();
  const room = await new Parse.Query("ChatRoom").get(roomId, master);
  let ids;
  if (room.get("entityClass") === "_User") {
    ids = directIds(room);
    if (!ids.includes(req.user.id)) throw new Error("you are not a member of this chat");
    if (!(await directAllowed(ids))) throw new Error("Only mutual, unblocked friends can message");
  } else {
    const entity = await parentOf(room);
    if (alertExpired(entity)) throw new Error("alert chat has expired");
    ids = await membersOf(entity);
  }
  if (!ids.includes(req.user.id)) throw new Error("you are not a member of this chat");
  if (hasImage) await images.attachChatImage(message);
  if (text) message.set("text", text);
  else if (typeof message.unset === "function") message.unset("text");
  message.set("owner", req.user);
  message.set("chatRoom", room);
  if (typeof message.unset === "function") message.unset("location");
  message.setACL(memberAcl(ids));
}

function rejectClientDelete(label) {
  return (req) => {
    if (!req.master) throw new Error(`${label} cannot be deleted`);
  };
}

Parse.Cloud.define("ensureChatRoom", (req) => {
  const params = req.params || {};
  return openChat(req.user, params.entityClass, params.entityId);
});
Parse.Cloud.beforeSave("ChatMsg", beforeSaveChatMsg);
Parse.Cloud.beforeDelete("ChatMsg", rejectClientDelete("chat messages"));
Parse.Cloud.beforeDelete("ChatRoom", rejectClientDelete("chat rooms"));
require("./chat-unread.cjs").install();

module.exports = {
  ensureChatRoomForAlert,
  listDirectRooms,
  refreshDirectRooms,
  ensureSchema,
  refreshEntityRoom,
  refreshOwnedPrivateRooms,
  openChat,
  beforeSaveChatMsg,
  ALERT_CHAT_MS,
};
