const {test}=require("node:test"),assert=require("node:assert/strict");
const unread=require("../cloud/lib/chat-unread.cjs");
test("unread endpoints require a real caller session, never a client-selected user",async()=>{
 assert.throws(()=>unread.auth({}),/login/);
 assert.throws(()=>unread.auth({user:{id:"u"}}),/session/);
 assert.deepEqual(unread.auth({user:{id:"u",getSessionToken:()=>"fixture"}}),{sessionToken:"fixture"});
 await assert.rejects(unread.markRead({user:{id:"u",getSessionToken:()=>"fixture"},params:{roomId:"x",messageIds:[]}}),/displayed/);
});
test("read cursor never advances beyond displayed messages and ignores a delayed older view",()=>{
 const msg=(id,time)=>({id,createdAt:new Date(time)});
 const first=unread.cursor([msg("a",100),msg("b",200)],null);
 assert.equal(first.readAt.getTime(),200);assert.deepEqual(first.readIds,["b"]);
 const tied=unread.cursor([msg("c",200)],first);assert.deepEqual(tied.readIds,["b","c"]);
 assert.equal(unread.cursor([msg("old",150)],tied),tied);
 assert(!tied.readIds.includes("not-displayed"));
});
test("count queries use caller ACLs, exclude outgoing messages, and do not cap unread totals at 100",async()=>{
 const previous=global.Parse,options=[];
 const room={id:"room"},user={id:"me",getSessionToken:()=>"session-fixture"};
 class Schema{
  async get(){return {fields:{user:1,room:1,readAt:1,readIds:1}};}setCLP(){}async update(){}
 }
 class Query{
  constructor(type){this.type=type;this.filters={};}
  equalTo(k,v){this.filters[k]=v;return this;}notEqualTo(k,v){this.filters["not:"+k]=v;return this;}
  async each(callback,opt){options.push([this.type,opt]);if(this.type==="ChatRoom")await callback(room);}
  async count(opt){assert.equal(this.filters.chatRoom,room);assert.equal(this.filters["not:owner"],user);assert.deepEqual(opt,{sessionToken:"session-fixture"});return 125;}
 }
 try{
  global.Parse={Schema,Query};
  assert.deepEqual(await unread.unread({user}),{total:125,rooms:{room:125}});
  assert.deepEqual(options.find(([type])=>type==="ChatRoom")[1],{sessionToken:"session-fixture"});
  assert.deepEqual(options.find(([type])=>type==="ChatReadState")[1],{useMasterKey:true});
 }finally{global.Parse=previous;}
});
test("read acknowledgement uses server-fetched timestamps and cannot bypass room authorization",async()=>{
 const prior=global.Parse,user={id:"me",getSessionToken:()=>"fixture"},room={id:"room"};let denied=false,saved;
 class Query{
  constructor(type){this.type=type;}equalTo(){return this;}containedIn(){return this;}limit(){return this;}
  async get(id,options){assert.deepEqual(options,{sessionToken:"fixture"});if(denied)throw Error("ACL denied");return room;}
  async find(options){assert.equal(this.type,"ChatMsg");assert.deepEqual(options,{sessionToken:"fixture"});return [{id:"displayed",createdAt:new Date(100)}];}
  async first(){return undefined;}
 }
 class Obj{
  constructor(type){assert.equal(type,"ChatReadState");this.fields={};}
  set(key,value){if(typeof key==="string")this.fields[key]=value;else Object.assign(this.fields,key);}
  setACL(){}async save(){saved=this.fields;}
 }
 try{
  global.Parse={Query,Object:Obj,ACL:class{}};
  const req={user,params:{roomId:"room",messageIds:["displayed"],readAt:new Date(99999999),userId:"victim"}};
  await unread.markRead(req);assert.equal(saved.user,user);assert.equal(saved.room,room);assert.equal(saved.readAt.getTime(),100);
  denied=true;saved=null;await assert.rejects(unread.markRead(req),/ACL/);assert.equal(saved,null);
 }finally{global.Parse=prior;}
});
