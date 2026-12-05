"use strict";
// Explicit dependency injection only. No environment flag silently enables a lane.
// Production cloud.cjs loads the verified-account hook, but it does nothing
// until install() is called. Production does not call install().
let retireVerified=null;
async function onVerified(accountId){if(retireVerified)await retireVerified(accountId);}
function install(Parse,{enabled=false,recovery,publication}={}) {
 if(!enabled)return;
 if(!recovery)throw Error("recovery service required");
 if(publication){
 Parse.Cloud.define("listHistoricalPublicGroups",req=>{
 if(!req.user)throw Error("authentication required");
 return publication.list(req.user.id);
 });
 Parse.Cloud.define("publishHistoricalGroup",req=>{
 if(!req.user)throw Error("authentication required");
 return publication.publish(req.user.id,req.params);
 });
 }
 Parse.Cloud.define("beginHistoricalClaim",async req=>{
  try {
   await recovery.begin({email:req.params.email,password:req.params.password,principal:req.ip});
  }catch(_){}
  return {accepted:true};
 });
 Parse.Cloud.define("confirmHistoricalClaim",async req=>{
  if(!req.user)throw Error("invalid claim");
  // Never accept accountId from a client. Reload trusted account state in the SQL
  // adapter; session ownership alone does not grant historical data.
  try{return await recovery.confirm({token:req.params.token,accountId:req.user.id});}
  catch(_){throw Error("invalid claim");}
 });
 // Confirmation uses the existing _User afterSave. Registering another one would
 // replace the friend-list hook. An outstanding password proof still delays retirement.
 retireVerified=accountId=>recovery.retireVerified({accountId});
}
module.exports={install,onVerified};
