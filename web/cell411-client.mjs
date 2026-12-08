export const DEFAULTS = {
  serverURL: globalThis.location?.hostname === "app.cell411.org" ? "https://app.cell411.org/parse/" : "https://mail.getcell411.com/parse/",
  appId: "cell411-live",
  clientKey: "cell411-public-android-v1",
  liveQueryURL: globalThis.location?.hostname === "app.cell411.org" ? "wss://app.cell411.org/parse/" : "wss://mail.getcell411.com/parse/",
};

export const PROBLEM_TYPES = [
  "BrokenCar", "Bullied", "Crime", "General", "PulledOver", "Danger", "Fire",
  "Medical", "CopBlocking", "Arrested", "Hijack", "Panic", "Trapped",
  "CarAccident", "NaturalDisaster", "PhysicalAbuse",
];

const PROBLEM_INFO = {
  BrokenCar: { label: "Car Broken", color: "#a824cecc" },
  Bullied: { label: "Harassed", color: "#928dffcc" },
  Crime: { label: "Crime", color: "#2e49bdcc" },
  General: { label: "General", color: "#202020e3" },
  PulledOver: { label: "Pulled Over", color: "#2e49bdcc" },
  Danger: { label: "Danger", color: "#da3636cc" },
  Fire: { label: "Fire", color: "#ffa70fcc" },
  Medical: { label: "Medical", color: "#008d45cc" },
  CopBlocking: { label: "Police Interaction", color: "#2e49bdcc" },
  Arrested: { label: "Police Arrest", color: "#2e49bdcc" },
  Hijack: { label: "Hijack", color: "#da3636cc" },
  Panic: { label: "Panic", color: "#da3636" },
  Trapped: { label: "Trapped", color: "#2e49bdcc" },
  CarAccident: { label: "Car Accident", color: "#a824cecc" },
  NaturalDisaster: { label: "Natural Disaster", color: "#2e49bdcc" },
  PhysicalAbuse: { label: "Physical Abuse", color: "#2e49bdcc" },
  Photo: { label: "Photo", color: "#ff4eb2cc" },
  Video: { label: "Video", color: "#ff4eb2cc" },
};

export function problemInfo(type) {
  return PROBLEM_INFO[type] || { label: type || "Alert", color: "#8d6e63" };
}

function root(serverURL) {
  const url = new URL(serverURL);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("server URL must be http or https");
  }
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url;
}

function headers(config, sessionToken) {
  const result = {
    "X-Parse-Application-Id": config.appId,
    "X-Parse-Client-Key": config.clientKey,
    "Content-Type": "application/json",
  };
  if (sessionToken) result["X-Parse-Session-Token"] = sessionToken;
  return result;
}

async function parseFetch(config, path, { method = "GET", sessionToken, body, query } = {}) {
  const url = new URL(path.replace(/^\//, ""), root(config.serverURL));
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.set(key, typeof value === "string" ? value : JSON.stringify(value));
    }
  }
  const response = await fetch(url, {
    method,
    headers: headers(config, sessionToken),
    body: body == null ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ParseCallError(payload.error || payload.message || `Parse HTTP ${response.status}`, payload.code);
  }
  return payload;
}

/** Parse REST error carrying the server's numeric error code, when present. */
export class ParseCallError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "ParseCallError";
    this.code = code;
  }
}

/** The server rejects login for an unconfirmed address with code 205 plus a "not verified" message. */
export function isEmailNotVerifiedError(error) {
  return error instanceof ParseCallError
    && error.code === 205
    && /not verified/i.test(String(error.message || ""));
}

export function userPointer(objectId) {
  return { __type: "Pointer", className: "_User", objectId };
}

/** Parse stores images as File objects ({ __type: "File", url }); older rows may hold a bare URL string. */
export function fileUrl(value) {
  if (typeof value === "string") return value;
  return value && typeof value.url === "string" ? value.url : "";
}

export async function signUp(config, { email, password, captchaToken }) {
  const address = String(email || "").trim();
  const result = await parseFetch(config, "functions/signUp", {
    method: "POST",
    body: { username: address, email: address, password, captchaToken: String(captchaToken || "") },
  });
  const user = result.result?.user;
  if (!result.result?.success || !user) {
    throw new Error(result.result?.message || "signup failed");
  }
  // Signup completes without a session by design: parse-server never creates
  // session tokens for Cloud Code requests (installationId "cloud"), and the
  // product flow is verify-by-email-link, then log in. sessionToken is carried
  // when a transport ever provides one but must never be required here.
  return sessionFromUser(user);
}

/**
 * Asks the server to resend the signup confirmation email. Rate-limited
 * server-side; the result message is meant for the user.
 */
export async function resendVerification(config, email) {
  const result = await parseFetch(config, "functions/resendVerification", {
    method: "POST",
    body: { email: String(email || "").trim() },
  });
  return result.result || {};
}

export async function logIn(config, { email, password }) {
  const user = await parseFetch(config, "login", {
    query: { username: String(email || "").trim(), password },
  });
  if (!user.sessionToken) throw new Error("login failed");
  return sessionFromUser(user);
}

function sessionFromUser(user) {
  return {
    sessionToken: user.sessionToken,
    objectId: user.objectId,
    username: user.username,
    email: user.email,
  };
}

export async function listCells(config, session) {
  const owner = userPointer(session.objectId);
  const [owned, member] = await Promise.all([
    parseFetch(config, "classes/PrivateCell", {
      sessionToken: session.sessionToken,
      query: { where: { owner }, order: "type", limit: 100 },
    }),
    parseFetch(config, "classes/PrivateCell", {
      sessionToken: session.sessionToken,
      query: { where: { members: owner }, limit: 100 },
    }),
  ]);
  const byId = new Map();
  for (const cell of [...(owned.results || []), ...(member.results || [])]) byId.set(cell.objectId, cell);
  return [...byId.values()].sort((a, b) => (a.type || 0) - (b.type || 0));
}

export async function listAlerts(config, session) {
  const me = userPointer(session.objectId);
  const payload = await parseFetch(config, "classes/Alert", {
    sessionToken: session.sessionToken,
    query: {
      where: { $or: [{ owner: me }, { audience: me }] },
      include: "owner",
      order: "-createdAt",
      limit: 50,
    },
  });
  return payload.results || [];
}

export const AUDIENCE_KEYS = [
  ["global", "Global (patrol, within 50 miles)"],
  ["allCells", "All public cells"],
  ["allFriends", "All friends"],
];

export async function currentUser(config, session) {
  return parseFetch(config, "users/me", { sessionToken: session.sessionToken });
}

export const PROFILE_FIELDS = [
  "firstName", "lastName", "email", "mobileNumber",
  "emergencyContactName", "emergencyContactNumber",
  "bloodType", "allergies", "otherMedicalConditions",
];

export const BLOOD_TYPES = ["?", "A-", "A+", "B-", "B+", "AB-", "AB+", "O-", "O+"];

export async function saveUser(config, session, { patrolMode, patrolRadiusKm, latitude, longitude, consented, rideRequestAlert, profile } = {}) {
  const body = {};
  if (patrolMode != null) body.patrolMode = Boolean(patrolMode);
  if (rideRequestAlert != null) body.rideRequestAlert = Boolean(rideRequestAlert);
  if (patrolRadiusKm != null) {
    // sendAlert clamps the server side at 400 km; match it here.
    const km = Number(patrolRadiusKm);
    if (!Number.isFinite(km) || km <= 0 || km > 400) throw new Error("patrol radius must be between 1 and 400 km");
    body.patrolRadiusKm = km;
  }
  if (consented != null) body.consented = Boolean(consented);
  if (latitude != null || longitude != null) {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) throw new Error("location must be coordinates");
    body.location = { __type: "GeoPoint", latitude, longitude };
  }
  if (profile) {
    for (const key of PROFILE_FIELDS) {
      if (profile[key] != null) body[key] = String(profile[key]).trim();
    }
    if (body.bloodType && !BLOOD_TYPES.includes(body.bloodType)) throw new Error("unknown blood type");
  }
  if (!Object.keys(body).length) throw new Error("nothing to save");
  await parseFetch(config, `users/${session.objectId}`, {
    method: "PUT",
    sessionToken: session.sessionToken,
    body,
  });
  return currentUser(config, session);
}

export async function logOut(config, session) {
  await parseFetch(config, "logout", { method: "POST", sessionToken: session.sessionToken });
}

export async function changePassword(config, session, password) {
  const next = String(password || "");
  if (!next) throw new Error("password must not be empty");
  await parseFetch(config, `users/${session.objectId}`, {
    method: "PUT",
    sessionToken: session.sessionToken,
    body: { password: next },
  });
}

export async function deleteAccount(config, session) {
  await parseFetch(config, `users/${session.objectId}`, {
    method: "DELETE",
    sessionToken: session.sessionToken,
  });
}

export async function sendAlert(config, session, { problemType, headline, note, audience, latitude, longitude, imageData, alertId = crypto.randomUUID() }) {
  headline = normalizeAlertHeadline(headline);
  if (!PROBLEM_TYPES.includes(problemType)) throw new Error("invalid problem type");
  if (!Array.isArray(audience) || !audience.length) throw new Error("choose an audience");
  const result = await parseFetch(config, "functions/sendAlert", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: {
      alert: {
        problemType,
        headline,
        alertId,
        note: note || undefined,
        imageData: imageData || undefined,
        location: { __type: "GeoPoint", latitude, longitude },
      },
      audience,
    },
  });
  if (!result.result?.success) throw new Error("sendAlert failed");
  return result.result;
}


export function subscribeAlerts(config, session, onEvent) {
  const socket = new WebSocket(config.liveQueryURL);
  let requestId = 1;
  const where = { audience: userPointer(session.objectId) };
  socket.addEventListener("open", () => {
    socket.send(JSON.stringify({
      op: "connect",
      applicationId: config.appId,
      clientKey: config.clientKey,
      sessionToken: session.sessionToken,
    }));
  });
  let markReady = () => {};
  let markFailed = () => {};
  const ready = new Promise((resolve, reject) => {
    markReady = resolve;
    markFailed = reject;
  });
  socket.addEventListener("error", () => markFailed(new Error("LiveQuery socket failed")));
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.op === "connected") {
      socket.send(JSON.stringify({
        op: "subscribe",
        requestId: requestId++,
        query: { className: "Alert", where },
      }));
    } else if (message.op === "subscribed") {
      markReady();
    } else if (message.op === "create" || message.op === "enter" || message.op === "update") {
      onEvent(message);
    } else if (message.op === "error") {
      markFailed(new Error(message.error || "LiveQuery error"));
      onEvent(message);
    }
  });
  const close = () => {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close();
  };
  return { close, ready };
}

export async function searchUsers(config, session, text) {
  const tokens = String(text || "").trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!tokens.length || tokens.some((token) => token.length < 2)) throw new Error("enter at least two letters");
  const match = (field, token) => ({ [field]: { $regex: `^${token}`, $options: "i" } });
  const where = tokens.length === 1
    ? { $or: [match("firstName", tokens[0]), match("lastName", tokens[0])] }
    : { $or: [
        { $and: [match("firstName", tokens[0]), match("lastName", tokens[1])] },
        { $and: [match("lastName", tokens[0]), match("firstName", tokens[1])] },
      ] };
  const payload = await parseFetch(config, "users", {
    sessionToken: session.sessionToken,
    query: { where, limit: 20, order: "firstName,lastName", keys: "firstName,lastName" },
  });
  return (payload.results || []).filter((user) => user.objectId !== session.objectId);
}

export async function loadGraph(config, session) {
  const payload = await parseFetch(config, "functions/relations", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: {},
  });
  return payload.result || { rels: {}, objs: {} };
}

function person(graph, objectId) {
  const user = graph.objs?.[objectId] || {};
  return {
    objectId,
    firstName: user.firstName || "",
    lastName: user.lastName || "",
  };
}

export function friendsFromGraph(graph, session) {
  const ids = graph.rels?.[`_User:friends:_User:objectId:${session.objectId}`] || [];
  return ids.map((objectId) => person(graph, objectId));
}

/** Project only profile fields viewable through the caller's current friend graph. */
export function friendProfileFromGraph(graph, session, objectId) {
  if (!session?.objectId || objectId === session.objectId) return null;
  const ids = graph.rels?.[`_User:friends:_User:objectId:${session.objectId}`] || [];
  if (!ids.includes(objectId)) return null;
  const user = graph.objs?.[objectId] || {};
  const avatar = fileUrl(user.avatar || user.avatarURL || user.thumbNailURL);
  return {
    objectId,
    firstName: typeof user.firstName === "string" ? user.firstName : "",
    lastName: typeof user.lastName === "string" ? user.lastName : "",
    avatar: /^https:\/\//.test(avatar) ? avatar : "",
  };
}

export function directChatTargetsFromGraph(graph, session) {
  if (!session?.objectId) return [];
  const roomIds = graph.rels?.[`_User:connectedTo:ChatRoom:objectId:${session.objectId}`] || [];
  const targets = [], peers = new Set();
  for (const roomId of roomIds) {
    const room = graph.objs?.[roomId];
    if (room?.entityClass !== "_User" || !Array.isArray(room.participantIds) || room.participantIds.length !== 2) continue;
    const ids = [...room.participantIds].sort();
    if (!ids.includes(session.objectId) || ids[0] === ids[1] || ids.join(":") !== room.entityId) continue;
    const other = ids.find(id => id !== session.objectId);
    const profile = friendProfileFromGraph(graph, session, other);
    if (!profile || peers.has(other)) continue;
    peers.add(other);
    targets.push({ entityClass: "_User", entityId: other, roomId,
      label: [profile.firstName, profile.lastName].filter(Boolean).join(" ") || "Friend" });
  }
  return targets;
}

export function requestsFromGraph(graph, session) {
  const outgoing = graph.rels?.[`_User:ownerOf:Request:objectId:${session.objectId}`] || [];
  const incoming = graph.rels?.[`_User:sentToOf:Request:objectId:${session.objectId}`] || [];
  return [...new Set([...outgoing, ...incoming])].map((objectId) => {
    const request = graph.objs?.[objectId] || {};
    return {
      objectId,
      status: request.status,
      ownerId: request.owner?.objectId,
      sentToId: request.sentTo?.objectId,
      cellId: request.cell?.objectId || null,
    };
  }).filter((request) => !request.cellId && ["PENDING", "RESENT"].includes(request.status));
}

export async function sendFriendRequest(config, session, objectId) {
  const payload = await parseFetch(config, "functions/sendRequest", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: { type: "FriendRequest", objectId },
  });
  if (payload.result?.success === false) throw new Error(payload.result.message || "request failed");
  return payload.result;
}

export async function respondToRequest(config, session, { type, objectId }) {
  const payload = await parseFetch(config, "functions/sendRequestResponse", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: { type, objectId },
  });
  if (payload.result?.success === false) throw new Error(payload.result.message || "request failed");
  return payload.result;
}

export async function flagUser(config, session, objectId) {
  if (!objectId || objectId === session.objectId) throw new Error("Choose someone else to flag");
  await parseFetch(config, `users/${session.objectId}`, {
    method: "PUT",
    sessionToken: session.sessionToken,
    body: {
      spamUsers: {
        __op: "AddRelation",
        objects: [userPointer(objectId)],
      },
    },
  });
}

export async function removeFriend(config, session, objectId) {
  await parseFetch(config, `users/${session.objectId}`, {
    method: "PUT",
    sessionToken: session.sessionToken,
    body: {
      friends: {
        __op: "RemoveRelation",
        objects: [userPointer(objectId)],
      },
    },
  });
}

export async function cancelFriendRequest(config, session, objectId) {
  const payload = await parseFetch(config, "functions/sendRequest", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: { type: "FriendCancel", objectId },
  });
  if (payload.result?.success === false) throw new Error(payload.result.message || "cancel failed");
  return payload.result;
}

export function privateCellDeletable(cell) {
  const type = Number(cell?.type);
  return !(type >= 1 && type <= 4);
}

export async function createPrivateCell(config, session, name, existing = []) {
  const trimmed = String(name || "").trim();
  if (!trimmed) throw new Error("Enter a cell name");
  const blocked = existing.some((cell) => cell.name === trimmed && !privateCellDeletable(cell));
  if (blocked) throw new Error(`Cell ${trimmed} already created`);
  return parseFetch(config, "classes/PrivateCell", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: {
      owner: userPointer(session.objectId),
      name: trimmed,
    },
  });
}

export async function deletePrivateCell(config, session, cell) {
  const cellId = typeof cell === "string" ? cell : cell?.objectId;
  if (!cellId) throw new Error("choose a cell");
  if (typeof cell === "object" && !privateCellDeletable(cell)) {
    throw new Error("Default cells cannot be deleted");
  }
  await parseFetch(config, `classes/PrivateCell/${cellId}`, {
    method: "DELETE",
    sessionToken: session.sessionToken,
  });
}

export async function changeCellMembers(config, session, cellId, { add = [], remove = [], className = "PrivateCell" } = {}) {
  const op = add.length ? "AddRelation" : "RemoveRelation";
  const ids = add.length ? add : remove;
  if (!ids.length) throw new Error("choose a person");
  if (className !== "PrivateCell" && className !== "PublicCell") throw new Error("choose a cell");
  await parseFetch(config, `classes/${className}/${cellId}`, {
    method: "PUT",
    sessionToken: session.sessionToken,
    body: {
      members: {
        __op: op,
        objects: ids.map((objectId) => userPointer(objectId)),
      },
    },
  });
}

export function cellMembersFromGraph(graph, cellId, className = "PrivateCell") {
  const ids = graph.rels?.[`${className}:members:_User:objectId:${cellId}`] || [];
  return ids.map((objectId) => person(graph, objectId));
}

export const PUBLIC_CELL_CATEGORIES = [
  ["Activism", "Activism"],
  ["Commercial", "Commercial"],
  ["Community_Safety", "Community Safety"],
  ["Education", "Education"],
  ["Government", "Government"],
  ["Journalism", "Journalism"],
  ["Personal_Safety", "Personal Safety"],
];

function geoPoint(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new Error("A current location is required");
  }
  return { __type: "GeoPoint", latitude: lat, longitude: lng };
}

function milesBetween(from, to) {
  const radians = (value) => value * Math.PI / 180;
  const latitude = radians(to.latitude - from.latitude);
  const longitude = radians(to.longitude - from.longitude);
  const start = radians(from.latitude);
  const end = radians(to.latitude);
  const haversine = Math.sin(latitude / 2) ** 2 +
    Math.cos(start) * Math.cos(end) * Math.sin(longitude / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function publicCellFields({ name, description, category, latitude, longitude, coverage }, { forUpdate = false } = {}) {
  const trimmedName = String(name || "").trim();
  const trimmedDescription = String(description || "").trim();
  if (!trimmedName) throw new Error("Enter a cell name");
  if (!trimmedDescription) throw new Error("Enter a cell description");
  if (!PUBLIC_CELL_CATEGORIES.some(([value]) => value === category)) {
    throw new Error("Please select a category");
  }
  const body = {
    name: trimmedName,
    description: trimmedDescription,
    category,
    location: geoPoint(latitude, longitude),
  };
  // Coverage (Android XPublicCell/CoverageLogic): legacy = no fields at all;
  // "circle" = radiusMeters; "area" = Nominatim bounds ring with radiusMeters
  // only as the fallback when the lookup produced no boundary.
  const unset = (key) => { if (forUpdate) body[key] = { __op: "Delete" }; };
  const mode = coverage?.mode || "";
  if (mode === "circle") {
    const radius = Number(coverage.radiusMeters);
    if (!Number.isFinite(radius) || radius <= 0) throw new Error("Enter a coverage radius");
    body.coverage = "circle";
    body.radiusMeters = radius;
    unset("areaName");
    unset("bounds");
  } else if (mode === "area") {
    const areaName = String(coverage.areaName || "").trim();
    if (!areaName) throw new Error("Look up the area first");
    body.coverage = "area";
    body.areaName = areaName;
    const bounds = Array.isArray(coverage.bounds) ? coverage.bounds : null;
    if (bounds && bounds.length >= 3) {
      body.bounds = bounds.map((point) => geoPoint(point.latitude, point.longitude));
      unset("radiusMeters");
    } else {
      const radius = Number(coverage.radiusMeters);
      if (!Number.isFinite(radius) || radius <= 0) throw new Error("Look up the area first");
      body.radiusMeters = radius;
      unset("bounds");
    }
  } else {
    unset("coverage");
    unset("radiusMeters");
    unset("areaName");
    unset("bounds");
  }
  return body;
}

export async function createPublicCell(config, session, fields) {
  return parseFetch(config, "classes/PublicCell", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: {
      ...publicCellFields(fields),
      owner: userPointer(session.objectId),
      verificationStatus: 0,
      isVerified: false,
    },
  });
}

export async function updatePublicCell(config, session, cellId, fields) {
  if (!cellId) throw new Error("choose a cell");
  return parseFetch(config, `classes/PublicCell/${cellId}`, {
    method: "PUT",
    sessionToken: session.sessionToken,
    body: publicCellFields(fields, { forUpdate: true }),
  });
}

export async function deletePublicCell(config, session, cellId) {
  if (!cellId) throw new Error("choose a cell");
  await parseFetch(config, `classes/PublicCell/${cellId}`, {
    method: "DELETE",
    sessionToken: session.sessionToken,
  });
}

export async function searchPublicCells(config, session, { text, latitude, longitude, miles } = {}) {
  const tokens = String(text || "").trim().split(/\s+/).filter(Boolean).slice(0, 5)
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!tokens.length && (latitude == null || longitude == null)) {
    throw new Error("Enter a cell name or search nearby");
  }
  const where = {
    owner: { $ne: userPointer(session.objectId) },
  };
  if (tokens.length) where.name = { $regex: tokens.join("|"), $options: "i" };
  let origin = null;
  let radius = null;
  if (latitude != null && longitude != null) {
    origin = geoPoint(latitude, longitude);
    radius = Number(miles);
    if (!Number.isFinite(radius) || radius < 0 || radius > 1000) throw new Error("Enter a search radius");
  }
  const payload = await parseFetch(config, "classes/PublicCell", {
    sessionToken: session.sessionToken,
    query: { where, order: "name", limit: 50 },
  });
  // The live Postgres backend rejects $nearSphere. Android's nearby search is the
  // same shape, so distance is applied to these name matches instead.
  const rows = (payload.results || []).filter((cell) => {
    if (!origin) return true;
    const location = cell.location;
    if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) return true;
    return milesBetween(origin, location) <= radius;
  });
  return rows.map((cell) => ({
    objectId: cell.objectId,
    name: cell.name || "",
    description: cell.description || "",
    category: cell.category || "",
    ownerId: cell.owner?.objectId || "",
    image: fileUrl(cell.image),
  }));
}

// --- map data (mirrors MapBrowseFragment.loadOverlays) ---

/** Every public cell with its coverage fields, newest first (map cap 500). */
export async function listMapCells(config, session) {
  const payload = await parseFetch(config, "classes/PublicCell", {
    sessionToken: session.sessionToken,
    query: { order: "-createdAt", limit: 500, include: "owner" },
  });
  return (payload.results || []).map((cell) => ({
    objectId: cell.objectId,
    name: cell.name || "",
    description: cell.description || "",
    category: cell.category || "",
    ownerId: cell.owner?.objectId || "",
    owner: cell.owner || null,
    image: fileUrl(cell.image),
    location: cell.location || null,
    coverage: cell.coverage || null,
    radiusMeters: typeof cell.radiusMeters === "number" ? cell.radiusMeters : null,
    areaName: typeof cell.areaName === "string" ? cell.areaName : "",
    bounds: Array.isArray(cell.bounds) ? cell.bounds : null,
  }));
}

/** Cells whose members relation contains me (decides the bubble's "+"). */
export async function listMapMemberCellIds(config, session) {
  const payload = await parseFetch(config, "classes/PublicCell", {
    sessionToken: session.sessionToken,
    query: { where: { members: userPointer(session.objectId) }, limit: 100, keys: "objectId" },
  });
  return new Set((payload.results || []).map((cell) => cell.objectId));
}

/** Member names for a cell profile view ($relatedTo relation query). */
export async function listCellMembers(config, session, cellId) {
  if (!cellId) throw new Error("choose a cell");
  const payload = await parseFetch(config, "classes/_User", {
    sessionToken: session.sessionToken,
    query: {
      where: { $relatedTo: { object: { __type: "Pointer", className: "PublicCell", objectId: cellId }, key: "members" } },
      keys: "firstName,lastName",
      limit: 50,
    },
  });
  return (payload.results || []).map((user) => ({
    objectId: user.objectId,
    firstName: user.firstName || "",
    lastName: user.lastName || "",
  }));
}

async function cellRequest(config, session, type, objectId) {
  const payload = await parseFetch(config, "functions/sendRequest", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: { type, objectId },
  });
  if (payload.result?.success === false) throw new Error(payload.result.message || "request failed");
  return payload.result;
}

export function joinPublicCell(config, session, objectId) {
  return cellRequest(config, session, "CellJoinRequest", objectId);
}

export function cancelPublicCellJoin(config, session, requestId) {
  return cellRequest(config, session, "CellJoinCancel", requestId);
}

export function leavePublicCell(config, session, objectId) {
  return cellRequest(config, session, "CellLeave", objectId);
}

export function privateCellsFromGraph(graph, session) {
  const ownedIds = graph.rels?.[`_User:ownerOf:PrivateCell:objectId:${session.objectId}`] || [];
  const memberIds = graph.rels?.[`_User:memberOf:PrivateCell:objectId:${session.objectId}`] || [];
  const owned = new Set(ownedIds);
  return [...new Set([...ownedIds, ...memberIds])].map((objectId) => {
    const cell = graph.objs?.[objectId] || {};
    const ownerId = cell.owner?.objectId || "";
    const owner = person(graph, ownerId);
    return {
      objectId,
      name: cell.name || "Private cell",
      owned: owned.has(objectId),
      ownerId,
      ownerName: [owner.firstName, owner.lastName].filter(Boolean).join(" "),
      roomId: cell.chatRoom?.objectId || "",
    };
  });
}

export function publicCellsFromGraph(graph, session) {
  const owned = graph.rels?.[`_User:ownerOf:PublicCell:objectId:${session.objectId}`] || [];
  const joined = graph.rels?.[`_User:memberOf:PublicCell:objectId:${session.objectId}`] || [];
  return [...new Set([...owned, ...joined])].map((objectId) => {
    const cell = graph.objs?.[objectId] || {};
    return {
      objectId,
      name: cell.name || "",
      description: cell.description || "",
      category: cell.category || "",
      ownerId: cell.owner?.objectId || "",
      location: cell.location || null,
      image: fileUrl(cell.image),
      coverage: cell.coverage || null,
      radiusMeters: typeof cell.radiusMeters === "number" ? cell.radiusMeters : null,
      areaName: typeof cell.areaName === "string" ? cell.areaName : "",
      bounds: Array.isArray(cell.bounds) ? cell.bounds : null,
      owned: owned.includes(objectId),
      joined: joined.includes(objectId),
    };
  });
}

export async function ensureChatRoom(config, session, entityClass, entityId) {
  const payload = await parseFetch(config, "functions/ensureChatRoom", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: { entityClass, entityId },
  });
  if (!payload.result?.roomId) throw new Error("chat could not be opened");
  return payload.result;
}

function chatRoomPointer(roomId) {
  return { __type: "Pointer", className: "ChatRoom", objectId: roomId };
}

export async function listChatMessages(config, session, roomId) {
  const payload = await parseFetch(config, "classes/ChatMsg", {
    sessionToken: session.sessionToken,
    query: {
      where: { chatRoom: chatRoomPointer(roomId) },
      order: "-createdAt",
      limit: 100,
      include: "owner",
    },
  });
  return (payload.results || []).reverse().map((message) => ({
    objectId: message.objectId,
    text: message.text || "",
    ownerId: message.owner?.objectId || "",
    ownerName: [message.owner?.firstName, message.owner?.lastName].filter(Boolean).join(" "),
    createdAt: message.createdAt,
    imageURL: typeof message.image?.url === "string" ? message.image.url : "",
    imageExpired: Boolean(message.imageExpired),
  }));
}

export async function uploadChatImage(config, session, bytes) {
  const url = new URL("files/chat.jpg", root(config.serverURL));
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "X-Parse-Application-Id": config.appId,
      "X-Parse-Client-Key": config.clientKey,
      "X-Parse-Session-Token": session.sessionToken,
      "Content-Type": "image/jpeg",
    },
    body: bytes,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.name || !payload.url) {
    throw new Error(payload.error || "That picture could not be saved.");
  }
  return {__type: "File", name: payload.name, url: payload.url};
}

export async function saveProfileImage(config, session, data) {
  const payload = await parseFetch(config, "functions/saveProfileImage", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: {data},
  });
  if (!payload.result?.avatar) throw new Error("That picture could not be saved.");
  return payload.result.avatar;
}

// Cell profile photos stay forever; replacing one deletes the old file
// server-side. Only the cell owner may set the photo (saveCellImage checks).
export async function saveCellImage(config, session, cellId, data) {
  const payload = await parseFetch(config, "functions/saveCellImage", {
    method: "POST",
    sessionToken: session.sessionToken,
    body: {cellId, data},
  });
  if (!payload.result?.image) throw new Error("That picture could not be saved.");
  return payload.result.image;
}

export async function sendChatMessage(config, session, roomId, text, image) {
  const trimmed = String(text || "").trim();
  if (!trimmed && !image) throw new Error("enter a message");
  if (trimmed.length > 2000) throw new Error("enter a message");
  const body = {
    chatRoom: chatRoomPointer(roomId),
    owner: userPointer(session.objectId),
  };
  if (trimmed) body.text = trimmed;
  if (image) body.image = image;
  return parseFetch(config, "classes/ChatMsg", {
    method: "POST",
    sessionToken: session.sessionToken,
    body,
  });
}

export function subscribeChat(config, session, roomId, onEvent) {
  const socket = new WebSocket(config.liveQueryURL);
  let requestId = 1;
  const where = roomId ? { chatRoom: chatRoomPointer(roomId) } : {};
  socket.addEventListener("open", () => {
    socket.send(JSON.stringify({
      op: "connect",
      applicationId: config.appId,
      clientKey: config.clientKey,
      sessionToken: session.sessionToken,
    }));
  });
  let markReady = () => {};
  let markFailed = () => {};
  const ready = new Promise((resolve, reject) => {
    markReady = resolve;
    markFailed = reject;
  });
  socket.addEventListener("error", () => markFailed(new Error("LiveQuery socket failed")));
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.op === "connected") {
      socket.send(JSON.stringify({
        op: "subscribe",
        requestId: requestId++,
        query: { className: "ChatMsg", where },
      }));
    } else if (message.op === "subscribed") {
      markReady();
    } else if (message.op === "create" || message.op === "enter" || message.op === "update") {
      onEvent(message);
    } else if (message.op === "error") {
      markFailed(new Error(message.error || "LiveQuery error"));
      onEvent(message);
    }
  });
  const close = () => {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close();
  };
  return { close, ready };
}

export function cellRequestsFromGraph(graph, session) {
  const outgoing = graph.rels?.[`_User:ownerOf:Request:objectId:${session.objectId}`] || [];
  const incoming = graph.rels?.[`_User:sentToOf:Request:objectId:${session.objectId}`] || [];
  return [...new Set([...outgoing, ...incoming])].map((objectId) => {
    const request = graph.objs?.[objectId] || {};
    return {
      objectId,
      status: request.status,
      ownerId: request.owner?.objectId,
      sentToId: request.sentTo?.objectId,
      cellId: request.cell?.objectId || null,
    };
  }).filter((request) => request.cellId && ["PENDING", "RESENT"].includes(request.status));
  // RESENT is still open (server requestIsOpen = PENDING|RESENT); anything
  // resolved is never rendered as pending (Android 03b49d9b parity).
}

/** Resolve a notification only through authenticated message and room reads. */
export async function chatTargetFromNotification(config, session, messageId) {
  if (typeof messageId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(messageId)) throw Error('Invalid message notification');
  const message = await parseFetch(config, 'classes/ChatMsg/' + encodeURIComponent(messageId), {sessionToken:session.sessionToken});
  const roomId = message.chatRoom?.objectId;
  if (!roomId) throw Error('That conversation is unavailable');
  const room = await parseFetch(config, 'classes/ChatRoom/' + encodeURIComponent(roomId), {sessionToken:session.sessionToken});
  if (room.entityClass === '_User') {
    const ids = room.participantIds;
    if (!Array.isArray(ids) || ids.length !== 2 || !ids.includes(session.objectId)) throw Error('That conversation is unavailable');
    return {entityClass:'_User',entityId:ids.find(id=>id!==session.objectId),roomId,label:'Private conversation'};
  }
  if (!['Alert','PrivateCell','PublicCell'].includes(room.entityClass) || typeof room.entityId !== 'string') throw Error('That conversation is unavailable');
  return {entityClass:room.entityClass,entityId:room.entityId,roomId,label:room.name || 'Chat'};
}

export async function chatUnreadState(config, session) {
  const response = await parseFetch(config, 'functions/chatUnreadState', {method:'POST',sessionToken:session.sessionToken,body:{}});
  return response.result;
}
export async function markChatRead(config, session, roomId, messageIds) {
  return parseFetch(config, 'functions/markChatRead', {method:'POST',sessionToken:session.sessionToken,body:{roomId,messageIds}});
}

export function alertHeadline(alert) {
  const headline = typeof alert?.headline === 'string' ? alert.headline.replace(/[\p{Cc}\u2028\u2029]/gu, ' ').trim().slice(0,80) : '';
  return headline || problemInfo(alert?.problemType).label;
}
export function normalizeAlertHeadline(value) {
  if (value == null) return undefined;
  if (typeof value !== 'string') throw Error('Headline must be text');
  const headline = value.trim();
  if (!headline || headline.length > 80 || /[\p{Cc}\u2028\u2029]/u.test(headline)) throw Error('Enter a one-line headline (1–80 characters)');
  return headline;
}

// ---- Ride hailing ----------------------------------------------------------
// Wire contract shared with client-ios (Constants.h) and the Android model
// layer: dropLocation is "lat,lng", cost is a Number, statuses are
// Pending/Selected/Cancelled and WAITING/CONFIRMED/REJECTED. All rides go
// through the vetted cloud functions; the classes are master-only on write.

async function rideCall(config, session, name, params) {
  const payload = await parseFetch(config, 'functions/' + name, {
    method: 'POST', sessionToken: session.sessionToken, body: params,
  });
  return payload.result || {};
}

/** sendRideRequest {rideRequestId:uuid, pickupLocation:{latitude,longitude}, dropLocation:"lat,lng", radiusMiles, additionalNote?}. */
export function sendRideRequest(config, session, { rideRequestId, pickupLocation, dropLocation, radiusMiles, additionalNote }) {
  return rideCall(config, session, 'sendRideRequest', {
    rideRequestId,
    pickupLocation: { __type: 'GeoPoint', latitude: pickupLocation.latitude, longitude: pickupLocation.longitude },
    dropLocation,
    radiusMiles,
    additionalNote,
  });
}

/** cancelRideRequest {rideRequestId}. Rider-only. */
export function cancelRideRequest(config, session, rideRequestId) {
  return rideCall(config, session, 'cancelRideRequest', { rideRequestId });
}

/** sendRideResponse {rideResponseId:uuid, rideRequestId, cost:Number, additionalNote?}. Driver-only. */
export function sendRideResponse(config, session, params) {
  return rideCall(config, session, 'sendRideResponse', params);
}

/** declineRideRequest {rideRequestId}. Driver declines without countering. */
export function declineRideRequest(config, session, rideRequestId) {
  return rideCall(config, session, 'declineRideRequest', { rideRequestId });
}

/** resolveRideResponse {rideResponseId, action:'accept'|'reject'}. Rider-only. */
export function resolveRideResponse(config, session, rideResponseId, action) {
  return rideCall(config, session, 'resolveRideResponse', { rideResponseId, action });
}

/** updateRideStatus {rideRequestId, flag:'pickupReached'|'rideCompleted'|'overlayDismissed'}. */
export function updateRideStatus(config, session, rideRequestId, flag) {
  return rideCall(config, session, 'updateRideStatus', { rideRequestId, flag });
}

/** addRideNote {rideResponseId, note}. Both participants of that response. */
export function addRideNote(config, session, rideResponseId, note) {
  return rideCall(config, session, 'addRideNote', { rideResponseId, note });
}

/** markRideResponseSeen {rideResponseId, by:'rider'|'driver'}. */
export function markRideResponseSeen(config, session, rideResponseId, by) {
  return rideCall(config, session, 'markRideResponseSeen', { rideResponseId, by });
}

/** saveDriverProfile {pickUpCost, perMinuteCost, perMileCost, currency, is*Accepted}. */
export function saveDriverProfile(config, session, params) {
  return rideCall(config, session, 'saveDriverProfile', params);
}

/** submitReview {ratedUserId, rating:Number 1..5, title, comment?, rideRequestId?}. */
export function submitReview(config, session, params) {
  return rideCall(config, session, 'submitReview', params);
}

/** Ride requests I issued (rider side), newest first, with my responses. */
export async function listMyRideRequests(config, session) {
  const payload = await parseFetch(config, 'classes/RideRequest', {
    sessionToken: session.sessionToken,
    query: {
      where: { requestedBy: userPointer(session.objectId) },
      include: 'requestedBy,selectedUser',
      order: '-createdAt', limit: 50,
    },
  });
  return payload.results || [];
}

/** Ride requests targeting me (driver side), open ones first, newest first. */
export async function listDriverRideRequests(config, session) {
  const payload = await parseFetch(config, 'classes/RideRequest', {
    sessionToken: session.sessionToken,
    query: {
      where: { targetMembers: userPointer(session.objectId) },
      include: 'requestedBy,selectedUser',
      order: '-createdAt', limit: 50,
    },
  });
  return payload.results || [];
}

/** Responses to one ride request (rider side), newest first. */
export async function listRideResponses(config, session, rideRequestIds) {
  if (!Array.isArray(rideRequestIds) || !rideRequestIds.length) return [];
  const payload = await parseFetch(config, 'classes/RideResponse', {
    sessionToken: session.sessionToken,
    query: {
      where: { rideRequestId: { $in: rideRequestIds } },
      include: 'respondedBy',
      order: '-createdAt', limit: 50,
    },
  });
  return payload.results || [];
}

/** My offers (driver side), newest first. */
export async function listMyRideResponses(config, session) {
  const payload = await parseFetch(config, 'classes/RideResponse', {
    sessionToken: session.sessionToken,
    query: {
      where: { respondedBy: userPointer(session.objectId) },
      include: 'respondedBy',
      order: '-createdAt', limit: 50,
    },
  });
  return payload.results || [];
}

/** Notes on one response's thread, oldest first (chat order). */
export async function listRideNotes(config, session, rideResponseId) {
  const payload = await parseFetch(config, 'classes/AdditionalNote4Ride', {
    sessionToken: session.sessionToken,
    query: {
      where: { rideResponseId: String(rideResponseId) },
      order: 'createdAt', limit: 100,
    },
  });
  return payload.results || [];
}

/** Reviews of one user (driver trust row), newest first. */
export async function listRideReviews(config, session, userObjectId) {
  const payload = await parseFetch(config, 'classes/Review', {
    sessionToken: session.sessionToken,
    query: {
      where: { ratedUser: userPointer(userObjectId) },
      include: 'ratedBy',
      order: '-createdAt', limit: 50,
    },
  });
  return payload.results || [];
}

/** One user's saved DriverProfile (null when never saved). */
export async function getDriverProfile(config, session, userObjectId) {
  const payload = await parseFetch(config, 'classes/DriverProfile', {
    sessionToken: session.sessionToken,
    query: { where: { user: userPointer(userObjectId) }, limit: 1 },
  });
  return (payload.results || [])[0] || null;
}
