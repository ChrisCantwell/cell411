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
let clientConfig;
function createReader(token,config,fetcher=fetch){
 async function request(path,query={}){
  const url=new URL("http://127.0.0.1:14411/parse/classes/"+path);
  for(const [key,value] of Object.entries(query))url.searchParams.set(key,typeof value==="string"?value:JSON.stringify(value));
  const response=await fetcher(url,{headers:{"X-Parse-Application-Id":config.appId,
   "X-Parse-Client-Key":config.clientKey,"X-Parse-Session-Token":token},
   signal:AbortSignal.timeout(10000)});
  const body=await response.json();
  if(!response.ok)throw Error("Unread message access failed (HTTP "+response.status+")");
  return body;
 }
 return {
  async rooms(){
   const rows=[];let after;
   for(;;){
    const page=await request("ChatRoom",{where:after?{objectId:{$gt:after}}:{},order:"objectId",limit:100});
    const batch=page.results||[];rows.push(...batch);
    if(batch.length<100)return rows;
    const next=batch.at(-1).objectId;if(next===after)throw Error("Chat room pagination stalled");after=next;
   }
  },
  async count(where){const body=await request("ChatMsg",{where,count:1,limit:0});if(!Number.isSafeInteger(body.count)||body.count<0)throw Error("Unread count unavailable");return body.count;},
  async room(id){return request("ChatRoom/"+encodeURIComponent(id));},
  async messages(roomId,ids){return (await request("ChatMsg",{where:{chatRoom:{__type:"Pointer",className:"ChatRoom",objectId:roomId},objectId:{$in:ids}},limit:100})).results||[];}
 };
}
function productionReader(token){
 if(!clientConfig){
  const config=JSON.parse(require("node:fs").readFileSync("/etc/cell411-backend/config.json","utf8"));
  clientConfig={appId:config.appId,clientKey:config.clientKey};
 }
 // The Cloud SDK initializes its JavaScript key to "unused" when no JS key is
 // configured. Its non-master queries are rejected by this deployment. Use
 // scoped REST credentials, never relax ACLs or change global SDK auth.
 return createReader(token,clientConfig);
}
function cursor(messages,previous){
 const dated=messages.filter(m=>m.createdAt instanceof Date);
 if(!dated.length)throw Error("No readable displayed messages");
 const latest=Math.max(...dated.map(m=>m.createdAt.getTime()));
 const old=previous?.readAt?.getTime()||0;
 if(latest<old)return previous;
 const ids=dated.filter(m=>m.createdAt.getTime()===latest).map(m=>m.id);
 return {readAt:new Date(latest),readIds:[...new Set([...(latest===old?previous?.readIds||[]:[]),...ids])]};
}
async function unread(req,reader){
 const options=auth(req);reader ||= productionReader(options.sessionToken);await ensureSchema();
 // Session-authenticated reads enforce current ChatRoom/ChatMsg ACLs, not a master query.
 const rooms=await reader.rooms();
 const states=await collect(new Parse.Query("ChatReadState").equalTo("user",req.user),master);
 const byRoom=new Map(states.map(row=>[row.get("room")?.id,row]));
 const counts={};let total=0;
 for(const room of rooms){
  const roomId=room.objectId;
  const where={chatRoom:{__type:"Pointer",className:"ChatRoom",objectId:roomId},owner:{$ne:{__type:"Pointer",className:"_User",objectId:req.user.id}}};
  const state=byRoom.get(roomId);
  if(state?.get("readAt")){
   where.createdAt={$gte:{__type:"Date",iso:state.get("readAt").toISOString()}};
   const ids=state.get("readIds")||[];
   if(ids.length)where.objectId={$nin:ids};
  }
  const count=await reader.count(where);counts[roomId]=count;total+=count;
 }
 return {total,rooms:counts};
}
async function markRead(req,reader){
 const options=auth(req),params=req.params||{};
 if(typeof params.roomId!=="string" || !/^[A-Za-z0-9_-]{1,128}$/.test(params.roomId)
     || !Array.isArray(params.messageIds) || !params.messageIds.length || params.messageIds.length>100
     || params.messageIds.some(id=>typeof id!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(id)))throw Error("invalid displayed messages");
 reader ||= productionReader(options.sessionToken);
 await reader.room(params.roomId);
 const room=Parse.Object.createWithoutData("ChatRoom",params.roomId);
 const messages=(await reader.messages(params.roomId,params.messageIds)).map(message=>({id:message.objectId,createdAt:new Date(message.createdAt)}));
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
function install(){Parse.Cloud.define("chatUnreadState",req=>unread(req));Parse.Cloud.define("markChatRead",req=>markRead(req));}
module.exports={install,unread,markRead,cursor,auth,ensureSchema,createReader};
