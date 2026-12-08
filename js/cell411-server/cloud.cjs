// Explicit vetted allowlist: no legacy uploads, geocoder or crashing logIn handler.
Parse.allowCustomObjectId=true;
for(const name of ['PrivateCell','PublicCell','Alert','Response','ChatRoom','ChatMsg','Request','AdditionalNote']) global[name]=Parse.Object.extend(name);
global.findFully=async query=>{const out=[];await query.each(obj=>out.push(obj),{useMasterKey:true});return out;};
for(const file of ['signUp.cjs','setPassword.cjs','checkLogin.cjs','relations.cjs','sendAlert.cjs','sendRequest.cjs','sendRequestResponse.cjs','sendRideRequest.cjs','sendRideResponse.cjs','resolveRideResponse.cjs','rideProfile.cjs']) require(__dirname+'/cloud/'+file);
const { mirrorFriendRemovals, assertMembersAreFriends, privateCellAcl, guardPublicCell, guardPublicCellDelete } = require(__dirname+'/cloud/lib/modelUtils.cjs');
const chat = require(__dirname+'/cloud/lib/chat.cjs');
const images = require(__dirname+'/cloud/lib/images.cjs');
images.setSchemaReady(() => chat.ensureSchema());
images.install();
// Trusted process-only rehearsal flag; never accepted from request context.
const offlineRehearsal = process.env.CELL411_OFFLINE_REHEARSAL === "1";
if (!offlineRehearsal) images.startSweeper();
require(__dirname+'/cloud/lib/push.cjs').install({background:!offlineRehearsal});
require(__dirname+'/cloud/lib/verify.cjs').install(Parse);
globalThis.ensureChatRoomForAlert = chat.ensureChatRoomForAlert;
globalThis.listDirectChatRooms = chat.listDirectRooms;
function friendsChanged(object) {
  try { return typeof object.op === 'function' && Boolean(object.op('friends') || object.op('spamUsers')); }
  catch (_) { return false; }
}
// A client removes only its own friends relation. Mirror that onto the other user.
// The nested save carries friendMirror so the two saves cannot call each other forever.
// New accounts may only be created by the signUp cloud function (which proves a
// captcha first, then stamps an unforgeable per-process flag on the save context)
// or by a master-key request (grandfather/user imports are exempt by design).
// Plain REST creates are refused outright. The captchaToken field, when present,
// is stripped before anything can persist it.
Parse.Cloud.beforeSave('_User', async req => {
  const captcha = require(__dirname+'/cloud/lib/captcha.cjs');
  captcha.strip(req);
  if (!req.object.existed()) captcha.requireApprovedSignup(req);
  req.context = req.context || {};
  if (req.context.friendMirror) return;
  if (friendsChanged(req.object)) req.context.chatFriends = true;
  await mirrorFriendRemovals(req.object);
});
Parse.Cloud.afterSave('_User', async req => {
  if (req.object && req.object.get('emailVerified') === true && !(req.original && req.original.get('emailVerified') === true)) {
    try { await require(__dirname+'/cloud/lib/recoveryEndpoints.cjs').onVerified(req.object.id); }
    catch (_) {}
  }
  if (!req.context || !req.context.chatFriends) return;
  await chat.refreshOwnedPrivateRooms(req.object);
});
Parse.Cloud.afterSave('PrivateCell', async req => { await chat.refreshEntityRoom(req.object); });
Parse.Cloud.afterSave('PublicCell', async req => { await chat.refreshEntityRoom(req.object); });
// Default personal groups must never become publicly writable/readable.
// This is the only PrivateCell beforeSave. Parse Server keeps the last registration.
Parse.Cloud.beforeSave('PrivateCell', async req => {
 const obj=req.object;
 const owner=obj.get('owner');
 if(!owner)throw new Error('owner is required');
 if(!req.master && (!req.user || owner.id!==req.user.id))throw new Error('only the owner may edit a private cell');
 if(!obj.existed()){
  if(!req.master && owner.id!==req.user.id)throw new Error('invalid owner');
 }else if(!req.master && obj.dirty('owner'))throw new Error('owner is immutable');
 await assertMembersAreFriends(req, obj);
 obj.setACL(await privateCellAcl(obj));
});
// Public cells stay world-readable and owner-writable. Verification cannot be self-granted.
Parse.Cloud.beforeSave('PublicCell', guardPublicCell);
Parse.Cloud.beforeDelete('PublicCell', guardPublicCellDelete);
