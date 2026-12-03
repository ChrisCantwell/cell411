// Profile photos stay. Chat photos expire. The user never has to compress by hand.
const {spawn} = require("child_process");
const path = require("path");

const RAW_MAX_BYTES = 12 * 1024 * 1024;
const TARGET_BYTES = 500 * 1024;
const IMAGE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const SCRIPT = path.join(__dirname, "resize_image.py");
const PLAIN_ERROR = "That picture could not be saved.";
const OWNED_NAME = /^[a-fA-F0-9]{32}_(?:avatar|chat|cell)[A-Za-z0-9_.-]*\.jpe?g$/;

function plainFailure() {
  return new Error(PLAIN_ERROR);
}

function isImage(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12) return false;
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return true;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  const head = bytes.toString("ascii", 0, 6);
  if (head === "GIF87a" || head === "GIF89a") return true;
  return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
}

async function bytesOf(file) {
  if (Buffer.isBuffer(file)) return file;
  if (!file || typeof file.getData !== "function") throw plainFailure();
  const data = await file.getData();
  if (typeof data === "string" && data.length > Math.ceil(RAW_MAX_BYTES / 3) * 4 + 8) {
    throw plainFailure();
  }
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(String(data || ""), "base64");
  if (!bytes.length || bytes.length > RAW_MAX_BYTES) throw plainFailure();
  return bytes;
}

function resizeImage(bytes, edge) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > RAW_MAX_BYTES) {
    return Promise.reject(plainFailure());
  }
  if (!Number.isInteger(edge) || edge < 1 || edge > 4096) return Promise.reject(plainFailure());
  return new Promise((resolve, reject) => {
    const child = spawn("python3", [SCRIPT, String(edge), String(TARGET_BYTES)], {stdio: ["pipe", "pipe", "pipe"]});
    const out = [];
    const timer = setTimeout(() => child.kill(), 20000);
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    child.stdout.on("data", (chunk) => out.push(chunk));
    child.on("error", () => finish(plainFailure()));
    child.on("close", (code) => {
      const jpeg = Buffer.concat(out);
      if (code !== 0 || jpeg.length < 3 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) finish(plainFailure());
      else finish(null, jpeg);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(bytes);
  });
}

function fileNameFromUrl(url) {
  if (typeof url !== "string" || !/^https?:\/\//.test(url)) return null;
  try {
    const name = new URL(url).pathname.split("/").pop();
    return OWNED_NAME.test(name) ? name : null;
  } catch (_) {
    return null;
  }
}

function storedName(file) {
  return file && typeof file.name === "function" ? String(file.name() || "") : "";
}

async function destroyNamed(name) {
  if (!OWNED_NAME.test(name || "")) return;
  const file = new Parse.File(name);
  await file.destroy({useMasterKey: true});
}

async function saveJpeg(jpeg, label) {
  const file = new Parse.File(`${label}.jpg`, {base64: jpeg.toString("base64")}, "image/jpeg");
  await file.save({useMasterKey: true});
  return file;
}

async function attachChatImage(message) {
  const incoming = message.get("image");
  if (incoming == null) return false;
  const previous = storedName(incoming);
  const jpeg = await resizeImage(await bytesOf(incoming), 1280);
  const saved = await saveJpeg(jpeg, "chat");
  message.set("image", saved);
  message.set("imageExpiresAt", new Date(Date.now() + IMAGE_RETENTION_MS));
  if (typeof message.unset === "function") message.unset("imageExpired");
  if (previous && previous !== storedName(saved)) {
    try { await destroyNamed(previous); } catch (_) {}
  }
  return true;
}

// Alert photos are inline private bytes governed by the Alert ACL, not public file URLs.
async function prepareAlertImage(data) {
  if (typeof data !== "string" || !data.length || data.length > Math.ceil(RAW_MAX_BYTES / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 !== 0) throw plainFailure();
  const jpeg = await resizeImage(Buffer.from(data, "base64"), 1280);
  return jpeg.toString("base64");
}

// Cell profile photos stay forever; replacing one destroys the old file.
async function saveCellImage(req) {
  if (!req.user || !req.user.id) throw new Error("caller is not logged in");
  const params = req.params || {};
  const cellId = typeof params.cellId === "string" ? params.cellId : "";
  const data = params.data;
  if (!cellId) throw new Error("cellId is required");
  if (typeof data !== "string") throw plainFailure();
  const cell = await new Parse.Query("PublicCell").get(cellId, {useMasterKey: true});
  if (!cell) throw new Error("cell not found");
  const owner = cell.get("owner");
  if (!owner || owner.id !== req.user.id) throw new Error("only the cell owner may set the photo");
  const jpeg = await resizeImage(await bytesOf({async getData() { return data; }}), 512);
  const saved = await saveJpeg(jpeg, "cell");
  const previous = cell.get("image");
  cell.set("image", saved.url());
  // Master-key save: the "image" column may not exist yet, and adding a
  // column through a session-token save is rejected by Parse (403
  // invalidRequest). Ownership was already verified above, and
  // guardPublicCell is master-aware.
  await cell.save(null, {useMasterKey: true});
  const previousName = fileNameFromUrl(previous);
  if (previousName && previousName !== storedName(saved)) {
    try { await destroyNamed(previousName); } catch (_) {}
  }
  return {image: saved.url()};
}

let alertSchemaReady;
async function ensureAlertImageSchema() {
  if (!alertSchemaReady) alertSchemaReady = (async () => {
    const fields = (await new Parse.Schema("Alert").get({useMasterKey: true})).fields || {};
    const schema = new Parse.Schema("Alert");
    let changed = false;
    for (const [name, type] of [["imageData", "String"], ["imageExpiresAt", "Date"], ["imageExpired", "Boolean"], ["headline", "String"]]) {
      if (!fields[name]) { schema["add" + type](name); changed = true; }
      else if (fields[name].type !== type) throw new Error("Alert image schema mismatch");
    }
    if (changed) await schema.update({useMasterKey: true}); // Preserve existing CLPs.
  })().catch(error => { alertSchemaReady = null; throw error; });
  return alertSchemaReady;
}

function guardAlertImage(req) {
  if (req.master) return;
  const obj = req.object;
  if (!obj.existed()) throw new Error("Use sendAlert to create alerts.");
  if (obj.dirty("headline")) obj.set("headline", require("./alert-headline.cjs").normalizeHeadline(obj.get("headline")));
  for (const field of ["imageData", "imageExpiresAt", "imageExpired", "owner", "audience", "ACL"]) {
    if (obj.dirty(field)) throw new Error("Alert audience and image are immutable.");
  }
}

async function sweepExpiredAlertImages() {
  await ensureAlertImageSchema();
  const rows = await new Parse.Query("Alert").lessThan("imageExpiresAt", new Date()).exists("imageData").limit(50).find({useMasterKey: true});
  for (const row of rows) {
    row.unset("imageData");
    row.set("imageExpired", true);
    await row.save(null, {useMasterKey: true});
  }
  return rows.length;
}

async function prepareUpload(request) {
  const file = request && request.file;
  if (!file) return;
  const name = storedName(file);
  const type = typeof file.type === "function" ? String(file.type() || "") : "";
  const bytes = await bytesOf(file);
  if (!type.startsWith("image/") && !isImage(bytes)) return;
  const label = name.startsWith("avatar") ? "avatar" : "chat";
  const jpeg = await resizeImage(bytes, label === "avatar" ? 512 : 1280);
  const base64 = jpeg.toString("base64");
  file._name = `${label}.jpg`;
  file._data = base64;
  file._source = {format: "base64", base64, type: "image/jpeg"};
}

async function saveProfileImage(req) {
  if (!req.user || !req.user.id) throw new Error("caller is not logged in");
  const data = req.params && req.params.data;
  if (typeof data !== "string") throw plainFailure();
  const jpeg = await resizeImage(await bytesOf({async getData() { return data; }}), 512);
  const saved = await saveJpeg(jpeg, "avatar");
  const user = await new Parse.Query(Parse.User).get(req.user.id, {useMasterKey: true});
  const previous = user.get("avatar");
  user.set("avatar", saved.url());
  if (typeof user.unset === "function") user.unset("avatarURL");
  await user.save(null, {useMasterKey: true});
  const previousName = fileNameFromUrl(previous);
  if (previousName && previousName !== storedName(saved)) {
    try { await destroyNamed(previousName); } catch (_) {}
  }
  return {avatar: saved.url()};
}

let ensureSchema = async () => {};

function setSchemaReady(fn) {
  ensureSchema = fn;
}

async function sweepExpiredImages() {
  await ensureSchema();
  const query = new Parse.Query("ChatMsg");
  query.lessThan("imageExpiresAt", new Date());
  query.exists("image");
  query.limit(50);
  const rows = await query.find({useMasterKey: true});
  for (const row of rows) {
    try { await destroyNamed(storedName(row.get("image"))); } catch (_) {}
    if (typeof row.unset === "function") row.unset("image");
    row.set("imageExpired", true);
    if (!row.get("text")) row.set("text", "Image expired");
    await row.save(null, {useMasterKey: true});
  }
  return rows.length;
}

function install() {
  Parse.Cloud.define("saveProfileImage", saveProfileImage);
  Parse.Cloud.define("saveCellImage", saveCellImage);
  Parse.Cloud.beforeSave("Alert", guardAlertImage);
  // This live Parse Cloud build has no beforeSaveFile hook. Chat and profile
  // saves resize in attachChatImage and saveProfileImage instead.
  if (typeof Parse.Cloud.beforeSaveFile === "function") {
    Parse.Cloud.beforeSaveFile((request) => prepareUpload(request));
  }
}

function startSweeper() {
  const run = () => Promise.all([sweepExpiredImages(), sweepExpiredAlertImages()]).catch((error) => {
    console.error("image sweep", error && error.message ? error.message : error);
  });
  const timer = setInterval(run, 15 * 60 * 1000);
  if (typeof timer.unref === "function") timer.unref();
  const first = setTimeout(run, 20000);
  if (typeof first.unref === "function") first.unref();
}

module.exports = {
  RAW_MAX_BYTES,
  TARGET_BYTES,
  IMAGE_RETENTION_MS,
  PLAIN_ERROR,
  isImage,
  resizeImage,
  fileNameFromUrl,
  attachChatImage,
  prepareAlertImage,
  ensureAlertImageSchema,
  guardAlertImage,
  sweepExpiredAlertImages,
  prepareUpload,
  saveProfileImage,
  saveCellImage,
  sweepExpiredImages,
  setSchemaReady,
  install,
  startSweeper,
};
