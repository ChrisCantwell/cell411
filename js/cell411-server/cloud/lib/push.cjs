// FCM is a wake-up hint only: no message text, names, locations or session tokens.
// Every device must refetch the object using its own authenticated ACL.
const crypto = require("node:crypto");
const fs = require("node:fs");
const master = {useMasterKey: true};
const SERVER_URL = "https://mail.getcell411.com/parse/";
const KEY_PATH = "/etc/cell411-backend/firebase-service-account.json";
const TYPES = new Set(["Alert", "ChatMsg", "Request", "Response", "RideRequest", "RideResponse", "AdditionalNote4Ride"]);
// Author fields across classes; the writer never gets a wake-up for its own object.
const AUTHOR_FIELDS = ["owner", "requestedBy", "respondedBy", "ratedBy", "writerId"];
const hash = value => crypto.createHash("sha256").update(value).digest("hex");
const idOf = value => value?.id || value?.objectId || (typeof value === "string" && value ? value : undefined);
let schemaReady, bearer, draining = false;
function deviceParams(params) {
  if (!params || typeof params.deviceId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(params.deviceId)) throw new Error("invalid deviceId");
  return hash(params.deviceId);
}
async function ensureSchema() {
  if (!schemaReady) schemaReady = (async () => {
    for (const [name, fields] of Object.entries({
      PushDevice: {user:"Pointer", token:"String", deviceKey:"String"},
      PushDelivery: {user:"Pointer", targetClass:"String", objectIdValue:"String", eventId:"String",
        expiresAt:"Date", nextAttempt:"Date", attempts:"Number", done:"Boolean"},
    })) {
      const schema = new Parse.Schema(name);
      let exists = false, known = {};
      try { known = (await schema.get(master)).fields; exists = true; }
      catch (error) { if (error.code !== 103 && error.code !== 101) throw error; }
      for (const [key, type] of Object.entries(fields)) {
        if (known[key]) continue;
        if (type === "Pointer") schema.addPointer(key, "_User");
        else schema["add" + type](key);
      }
      // Empty maps are master-only; tokens and delivery audience are never client readable.
      schema.setCLP(Object.fromEntries(["find","get","count","create","update","delete","addField"].map(k=>[k,{}])));
      await schema[exists ? "update" : "save"](master);
    }
  })().catch(error => { schemaReady = null; throw error; });
  return schemaReady;
}
async function register(req) {
  if (!req.user?.id) throw new Error("login required");
  const deviceKey = deviceParams(req.params);
  const token = req.params.token;
  if (typeof token !== "string" || token.length < 40 || token.length > 4096 || /\s/.test(token))
    throw new Error("invalid push token");
  await ensureSchema();
  const row = await new Parse.Query("PushDevice").equalTo("deviceKey", deviceKey).first(master)
    || new Parse.Object("PushDevice");
  // deviceId is an unguessable per-install capability, not an account identifier.
  // Remove old token associations when the same device changes account.
  const duplicates = await new Parse.Query("PushDevice").equalTo("token", token).find(master);
  for (const duplicate of duplicates) if (duplicate.id !== row.id) await duplicate.destroy(master);
  row.set({user:req.user, token, deviceKey});
  row.setACL(new Parse.ACL());
  await row.save(null, master);
  return {success:true};
}
async function unregister(req) {
  if (!req.user?.id) throw new Error("login required");
  const deviceKey = deviceParams(req.params);
  await ensureSchema();
  const rows = await new Parse.Query("PushDevice").equalTo("deviceKey", deviceKey)
    .equalTo("user", req.user).find(master);
  for (const row of rows) await row.destroy(master);
  return {success:true};
}
function recipients(object) {
  const acl = object.getACL()?.toJSON() || {};
  const skip = new Set(["*"]);
  for (const field of AUTHOR_FIELDS) {
    const author = idOf(object.get(field));
    if (author) skip.add(author);
  }
  return Object.keys(acl).filter(id => !skip.has(id) && !id.startsWith("role:") &&
    acl[id]?.read === true);
}
async function nudge(object, eventId, recipientIds) {
  await ensureSchema();
  for (const userId of (recipientIds || recipients(object))) {
    const objectId = hash(eventId + ":" + userId);
    if (await new Parse.Query("PushDelivery").equalTo("objectId", objectId).first(master)) continue;
    const row = new Parse.Object("PushDelivery");
    row.set("objectId", objectId);
    row.set({user:Parse.User.createWithoutData(userId), targetClass:object.className,
      objectIdValue:object.id, eventId, expiresAt:new Date(Date.now()+86400000),
      nextAttempt:new Date(), attempts:0, done:false});
    row.setACL(new Parse.ACL());
    try { await row.save(null, master); }
    catch (error) {
      if (!(await new Parse.Query("PushDelivery").equalTo("objectId", objectId).first(master))) throw error;
    }
  }
}
async function enqueue(req) {
  const object = req.object;
  if (!TYPES.has(object.className) || req.original) return;
  await nudge(object, object.className + ":" + object.id);
}
async function accessToken() {
  if (bearer && bearer.until > Date.now()) return bearer;
  const key = JSON.parse(fs.readFileSync(KEY_PATH,"utf8"));
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now()/1000);
  const input = encode({alg:"RS256",typ:"JWT"})+"."+encode({
    iss:key.client_email, scope:"https://www.googleapis.com/auth/firebase.messaging",
    aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600});
  const signature = crypto.sign("RSA-SHA256",Buffer.from(input),key.private_key).toString("base64url");
  const response = await fetch("https://oauth2.googleapis.com/token",{
    method:"POST", headers:{"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion:input+"."+signature}), signal:AbortSignal.timeout(15000)});
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Error("FCM authorization failed");
  bearer = {token:result.access_token,project:key.project_id,
    until:Date.now()+Math.max(60,(result.expires_in||3600)-120)*1000};
  return bearer;
}
async function send(token, data) {
  const auth = await accessToken();
  const response = await fetch("https://fcm.googleapis.com/v1/projects/"+encodeURIComponent(auth.project)+"/messages:send",{
    method:"POST",headers:{Authorization:"Bearer "+auth.token,"Content-Type":"application/json"},
    body:JSON.stringify({message:{token,data,android:{priority:"high",ttl:"3600s"}}}),
    signal:AbortSignal.timeout(15000)});
  const result = await response.json();
  if (response.ok) return "sent";
  if (result.error?.details?.some(item => item.errorCode === "UNREGISTERED")) return "unregistered";
  // Never log provider response/token; a 400 other than UNREGISTERED is not proof of a dead token.
  throw new Error("FCM HTTP "+response.status);
}
async function drain() {
  if (draining) return;
  draining = true;
  try {
    await ensureSchema();
    const rows = await new Parse.Query("PushDelivery").equalTo("done",false)
      .lessThanOrEqualTo("nextAttempt",new Date()).limit(25).find(master);
    for (const row of rows) {
      const user = row.get("user");
      let object;
      try { object = await new Parse.Query(row.get("targetClass")).get(row.get("objectIdValue"),master); }
      catch (error) { if (error.code !== 101) throw error; }
      // Membership can be revoked while work is queued: recheck the current ACL.
      const allowed = object?.getACL()?.getReadAccess(user.id) === true;
      if (!allowed || row.get("expiresAt") < new Date()) {
        row.set("done",true); await row.save(null,master); continue;
      }
      const devices = fs.existsSync(KEY_PATH)
        ? await new Parse.Query("PushDevice").equalTo("user",user).limit(100).find(master) : [];
      let failed = false;
      for (const device of devices) {
        try {
          const result = await send(device.get("token"),{className:object.className,objectId:object.id,
            userId:user.id,serverUrl:SERVER_URL,eventId:row.get("eventId")});
          if (result === "unregistered") await device.destroy(master);
        } catch (_) { failed = true; }
      }
      if (await require("./webpush.cjs").deliver(user, object, row.get("eventId"))) failed = true;
      const attempts = (row.get("attempts")||0)+1;
      row.set({done:!failed,attempts,nextAttempt:new Date(Date.now()+Math.min(3600000,10000*2**Math.min(attempts,9)))});
      await row.save(null,master);
    }
    // Bound retention of tokens/account ids and avoid accumulating successful queue entries.
    const old = await new Parse.Query("PushDelivery").lessThan("expiresAt",new Date(Date.now()-86400000)).limit(100).find(master);
    for (const row of old) await row.destroy(master);
  } finally { draining = false; }
}
function install({background=true}={}) {
  require("./webpush.cjs").install();
  Parse.Cloud.define("registerPushDevice",register);
  Parse.Cloud.define("unregisterPushDevice",unregister);
  for (const type of TYPES) Parse.Cloud.afterSave(type, async req => {
    // Delivery/provider failure must not turn a successfully persisted emergency alert into a client error.
    try { await enqueue(req); } catch (_) { console.error("Push enqueue failed for "+type); }
  });
  if (!background) return; // Offline capture/rehearsal never drains provider delivery.
  const timer = setInterval(()=>drain().catch(()=>console.error("Push delivery retry pending")),10000);
  timer.unref();
}
module.exports={install,register,unregister,ensureSchema,recipients,enqueue,nudge,send,drain,deviceParams};
