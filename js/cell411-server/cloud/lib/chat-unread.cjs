const crypto=require("node:crypto");
const master={useMasterKey:true};
let schemaReady;
const writes=new Map();
async function ensureSchema(){
 if(!schemaReady)schemaReady=(async()=>{
  const schema=new Parse.Schema("ChatReadState");let known={},exists=false;
  try{known=(await schema.get(master)).fields;exists=true;}catch(e){if(e.code!==101&&e.code!==103)throw e;}
  if(!known.user)schema.addPointer("user","_User");
  if(!known.room)schema.addPointer("room","ChatRoom");
  if(!known.readAt)schema.addDate("readAt");
  if(!known.readIds)schema.addArray("readIds");
  schema.setCLP(Object.fromEntries(["find","get","count","create","update","delete","addField"].map(k=>[k,{}])));
  await schema[exists?"update":"save"](master);
 })().catch(e=>{schemaReady=null;throw e;});
 return schemaReady;
}
function auth(req){
 if(!req.user?.id)throw Error("login required");
 const token=req.user.getSessionToken?.() || req.headers?.["x-parse-session-token"];
 if(!token)throw Error("authenticated session required");
 return {sessionToken:token};
}
async function collect(query,options){const rows=[];await query.each(row=>rows.push(row),options);return rows;}
function cursor(messages,previous){
 const dated=messages.filter(m=>m.createdAt instanceof Date);
 if(!dated.length)throw Error("No readable displayed messages");
 const latest=Math.max(...dated.map(m=>m.createdAt.getTime()));
 const old=previous?.readAt?.getTime()||0;
 if(latest<old)return previous;
 const ids=dated.filter(m=>m.createdAt.getTime()===latest).map(m=>m.id);
 return {readAt:new Date(latest),readIds:[...new Set([...(latest===old?previous?.readIds||[]:[]),...ids])]};
}
async function unread(req){
 const options=auth(req);await ensureSchema();
 // Session-authenticated reads enforce current ChatRoom/ChatMsg ACLs, not a master query.
 const rooms=await collect(new Parse.Query("ChatRoom"),options);
 const states=await collect(new Parse.Query("ChatReadState").equalTo("user",req.user),master);
 const byRoom=new Map(states.map(row=>[row.get("room")?.id,row]));
 const counts={};let total=0;
 for(const room of rooms){
  const query=new Parse.Query("ChatMsg").equalTo("chatRoom",room).notEqualTo("owner",req.user);
  const state=byRoom.get(room.id);
  if(state?.get("readAt")){
   query.greaterThanOrEqualTo("createdAt",state.get("readAt"));
   const ids=state.get("readIds")||[];
   if(ids.length)query.notContainedIn("objectId",ids);
  }
  const count=await query.count(options);counts[room.id]=count;total+=count;
 }
 return {total,rooms:counts};
}
async function markRead(req){
 const options=auth(req),params=req.params||{};
 if(typeof params.roomId!=="string" || !/^[A-Za-z0-9_-]{1,128}$/.test(params.roomId)
     || !Array.isArray(params.messageIds) || !params.messageIds.length || params.messageIds.length>100
     || params.messageIds.some(id=>typeof id!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(id)))throw Error("invalid displayed messages");
 const room=await new Parse.Query("ChatRoom").get(params.roomId,options);
 const messages=await new Parse.Query("ChatMsg").equalTo("chatRoom",room)
   .containedIn("objectId",params.messageIds).limit(100).find(options);
 if(!messages.length)throw Error("No readable displayed messages");
 await ensureSchema();
 const key=crypto.createHash("sha256").update(req.user.id+":"+room.id).digest("hex");
 const pending=(writes.get(key)||Promise.resolve()).catch(()=>{}).then(async()=>{
  const existing=await new Parse.Query("ChatReadState").equalTo("objectId",key).first(master);
  const next=cursor(messages,existing?{readAt:existing.get("readAt"),readIds:existing.get("readIds")}:null);
  const row=existing||new Parse.Object("ChatReadState");
  if(!existing)row.set("objectId",key);
  row.set({user:req.user,room,...next});row.setACL(new Parse.ACL());await row.save(null,master);
  return {success:true};
 });
 writes.set(key,pending);
 try{return await pending;}finally{if(writes.get(key)===pending)writes.delete(key);}
}
function install(){Parse.Cloud.define("chatUnreadState",unread);Parse.Cloud.define("markChatRead",markRead);}
module.exports={install,unread,markRead,cursor,auth,ensureSchema};
