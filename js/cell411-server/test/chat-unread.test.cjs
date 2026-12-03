const {test}=require("node:test"),assert=require("node:assert/strict");
const unread=require("../cloud/lib/chat-unread.cjs");
test("unread endpoints require an authenticated caller, never a client-selected user",async()=>{
 assert.throws(()=>unread.auth({}),/login/);
 assert.throws(()=>unread.auth({user:{id:"u"}}),/session/);
 assert.deepEqual(unread.auth({user:{id:"u",getSessionToken:()=>"fixture"}}),{sessionToken:"fixture"});
 await assert.rejects(unread.markRead({user:{id:"u",getSessionToken:()=>"fixture"},params:{roomId:"x",messageIds:[]}}),/displayed/);
});
test("cursor handles equal timestamps and delayed older views without reading future arrivals",()=>{
 const msg=(id,time)=>({id,createdAt:new Date(time)});
 const first=unread.cursor([msg("a",100),msg("b",200)],null);
 assert.equal(first.readAt.getTime(),200);assert.deepEqual(first.readIds,["b"]);
 const tied=unread.cursor([msg("c",200)],first);assert.deepEqual(tied.readIds,["b","c"]);
 assert.equal(unread.cursor([msg("old",150)],tied),tied);
});
test("production scoped reads use valid client credentials and the session, never the Cloud SDK unused JS key",async()=>{
 const calls=[];
 const reader=unread.createReader("session-fixture",{appId:"app-fixture",clientKey:"client-fixture"},async(url,options)=>{
  calls.push({url,options});
  return {ok:true,json:async()=>url.searchParams.has("count")?{count:125}:{results:[]}};
 });
 await reader.rooms();assert.equal(await reader.count({owner:{$ne:"me"}}),125);
 await reader.room("room");await reader.messages("room",["msg"]);
 for(const {url,options} of calls){
  assert.equal(url.origin,"http://127.0.0.1:14411");
  assert.equal(options.headers["X-Parse-Client-Key"],"client-fixture");
  assert.equal(options.headers["X-Parse-Session-Token"],"session-fixture");
  assert(!JSON.stringify(options).includes("unused"));
  assert(!Object.keys(options.headers).some(k=>/master|javascript/i.test(k)));
 }
 const denied=unread.createReader("invalid",{appId:"a",clientKey:"c"},async()=>({ok:false,status:401,json:async()=>({})}));
 await assert.rejects(denied.rooms(),/HTTP 401/);
});
test("counts exclude outgoing messages, preserve ACL reader scope, and exceed the 100-message display limit",async()=>{
 const prior=global.Parse,user={id:"me",getSessionToken:()=>"fixture"};
 class Schema{async get(){return {fields:{user:1,room:1,readAt:1,readIds:1}};}setCLP(){}async update(){}}
 class Query{constructor(type){assert.equal(type,"ChatReadState");}equalTo(){return this;}async each(callback,options){assert.deepEqual(options,{useMasterKey:true});}}
 try{
  global.Parse={Schema,Query};
  const reader={rooms:async()=>[{objectId:"room"}],count:async where=>{
   assert.equal(where.chatRoom.objectId,"room");assert.equal(where.owner.$ne.objectId,"me");return 125;
  }};
  assert.deepEqual(await unread.unread({user},reader),{total:125,rooms:{room:125}});
 }finally{global.Parse=prior;}
});
test("read acknowledgement derives timestamps from authenticated message reads and rejects unauthorized rooms",async()=>{
 const prior=global.Parse,user={id:"me",getSessionToken:()=>"fixture"};let denied=false,saved;
 class Query{equalTo(){return this;}async first(){return undefined;}}
 class Obj{
  constructor(type){assert(["ChatRoom","ChatReadState"].includes(type));this.className=type;this.fields={};}
  set(key,value){if(typeof key==="string")this.fields[key]=value;else Object.assign(this.fields,key);}
  setACL(){}async save(){saved=this.fields;}
 }
 const reader={room:async()=>{if(denied)throw Error("ACL denied");return {objectId:"room"};},
  messages:async()=>[{objectId:"displayed",createdAt:new Date(100).toISOString()}]};
 try{
  global.Parse={Query,Object:Obj,ACL:class{}};
  const req={user,params:{roomId:"room",messageIds:["displayed"],readAt:new Date(999999),userId:"victim"}};
  await unread.markRead(req,reader);assert.equal(saved.user,user);assert.equal(saved.readAt.getTime(),100);
  assert.equal(saved.room.className,"ChatRoom");assert.equal(saved.room.id,"room");
  denied=true;saved=null;await assert.rejects(unread.markRead(req,reader),/ACL/);assert.equal(saved,null);
 }finally{global.Parse=prior;}
});
