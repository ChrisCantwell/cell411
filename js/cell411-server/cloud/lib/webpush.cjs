// Browser subscriptions share the authenticated ChatMsg delivery queue.
// Notification payloads contain object identity only, never message text or tokens.
const fs = require("node:fs");
const crypto = require("node:crypto");
const master = {useMasterKey:true};
const KEY_PATH = "/etc/cell411-backend/web-push-vapid.json";
const ORIGINS = new Set(["https://app.cell411.org", "https://mail.getcell411.com"]);
const HOSTS = new Set(["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"]);
let schemaReady;
let mutations = Promise.resolve();
function serialMutation(action) {
  const next = mutations.then(action);
  mutations = next.catch(()=>{});
  return next;
}
function generationOf(params) {
  if (!Number.isSafeInteger(params?.generation) || params.generation <= 0)
    throw new Error("invalid browser registration generation");
  return params.generation;
}
function assertNewer(generation, rows, userId) {
  for (const row of rows.filter(Boolean)) {
    const current = row.get("generation") || 0;
    if (generation < current || (generation === current && row.get("user")?.id !== userId))
      throw new Error("stale browser registration");
  }
}
const hash = value => crypto.createHash("sha256").update(value).digest("hex");
function deviceKey(params) {
  if (typeof params?.deviceId !== "string" || !/^[0-9a-f-]{36}$/i.test(params.deviceId))
    throw new Error("invalid browser device");
  return hash(params.deviceId);
}
function validateSubscription(subscription) {
  if (!subscription || typeof subscription.endpoint !== "string" || subscription.endpoint.length > 2048)
    throw new Error("invalid subscription");
  let url;
  try { url = new URL(subscription.endpoint); } catch { throw new Error("invalid push endpoint"); }
  if (url.protocol !== "https:" || !HOSTS.has(url.hostname) || url.port || url.username || url.password || url.hash)
    throw new Error("unsupported push endpoint");
  const keys = subscription.keys;
  if (!keys || !/^[A-Za-z0-9_-]{87}$/.test(keys.p256dh || "") || !/^[A-Za-z0-9_-]{22}$/.test(keys.auth || ""))
    throw new Error("invalid subscription keys");
  const publicKey = Buffer.from(keys.p256dh, "base64url");
  if (publicKey.length !== 65 || publicKey[0] !== 4 || Buffer.from(keys.auth,"base64url").length !== 16)
    throw new Error("invalid subscription keys");
  return {endpoint:url.href, keys:{p256dh:keys.p256dh, auth:keys.auth}};
}
function keyConfig() {
  if (!fs.existsSync(KEY_PATH)) return null;
  return JSON.parse(fs.readFileSync(KEY_PATH,"utf8"));
}
async function ensureSchema() {
  if (!schemaReady) schemaReady = (async()=>{
    const schema = new Parse.Schema("PushBrowser");
    let known = {}, exists = false;
    try { known = (await schema.get(master)).fields; exists = true; }
    catch (error) { if (error.code !== 103 && error.code !== 101) throw error; }
    if (!known.user) schema.addPointer("user","_User");
    if (!known.deviceKey) schema.addString("deviceKey");
    if (!known.endpointHash) schema.addString("endpointHash");
    if (!known.origin) schema.addString("origin");
    if (!known.subscription) schema.addObject("subscription");
    if (!known.generation) schema.addNumber("generation");
    if (!known.revoked) schema.addBoolean("revoked");
    schema.setCLP(Object.fromEntries(["find","get","count","create","update","delete","addField"].map(k=>[k,{}])));
    await schema[exists ? "update" : "save"](master);
  })().catch(error=>{schemaReady=null;throw error;});
  return schemaReady;
}
async function config(req) {
  if (!req.user?.id) throw new Error("login required");
  const key = keyConfig();
  return {enabled:!!key, publicKey:key?.publicKey || ""};
}
async function register(req) {
  if (!req.user?.id) throw new Error("login required");
  const params = req.params || {}, key = deviceKey(params);
  if (!ORIGINS.has(params.origin)) throw new Error("unsupported web origin");
  const subscription = validateSubscription(params.subscription);
  if (!keyConfig()) throw new Error("browser notifications are not configured");
  const generation = generationOf(params);
  await ensureSchema();
  return serialMutation(async()=>{
    const existing = await new Parse.Query("PushBrowser").equalTo("deviceKey",key).first(master);
    const duplicates = await new Parse.Query("PushBrowser").equalTo("endpointHash",hash(subscription.endpoint)).find(master);
    assertNewer(generation,[existing,...duplicates],req.user.id);
    const row = existing || new Parse.Object("PushBrowser");
    for (const duplicate of duplicates) if (duplicate.id !== row.id) await duplicate.destroy(master);
    row.set({user:req.user, deviceKey:key, endpointHash:hash(subscription.endpoint), origin:params.origin,
      subscription, generation, revoked:false});
    row.setACL(new Parse.ACL());
    await row.save(null,master);
    return {success:true};
  });
}
async function unregister(req) {
  if (!req.user?.id) throw new Error("login required");
  const key = deviceKey(req.params), generation = generationOf(req.params);
  await ensureSchema();
  return serialMutation(async()=>{
    const row = await new Parse.Query("PushBrowser").equalTo("deviceKey",key).first(master)
      || new Parse.Object("PushBrowser");
    if (row.id && row.get("user")?.id !== req.user.id) return {success:true};
    assertNewer(generation,[row],req.user.id);
    // Retain ordering metadata so an older in-flight enable cannot resurrect a revoked subscription.
    row.set({deviceKey:key,user:req.user,generation,revoked:true});
    row.unset("subscription"); row.unset("origin"); row.setACL(new Parse.ACL());
    await row.save(null,master);
    return {success:true};
  });
}
async function deliver(user, object, eventId) {
  if (object.className !== "ChatMsg") return false;
  const key = keyConfig();
  if (!key) return false;
  await ensureSchema();
  const rows = await new Parse.Query("PushBrowser").equalTo("user",user).equalTo("revoked",false).limit(100).find(master);
  const webpush = require("web-push");
  let failed = false;
  for (const row of rows) {
    try {
      const subscription = validateSubscription(row.get("subscription"));
      await webpush.sendNotification(subscription,JSON.stringify({
        className:"ChatMsg", objectId:object.id, userId:user.id, eventId
      }),{vapidDetails:{subject:"mailto:app@getcell411.com",publicKey:key.publicKey,privateKey:key.privateKey},
        TTL:3600,urgency:"high",timeout:15000});
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) await row.destroy(master);
      else failed = true;
    }
  }
  return failed;
}
function install() {
  Parse.Cloud.define("webPushConfig",config);
  Parse.Cloud.define("registerWebPush",register);
  Parse.Cloud.define("unregisterWebPush",unregister);
}
module.exports = {install,config,register,unregister,deliver,validateSubscription,deviceKey,ensureSchema,assertNewer,generationOf};
