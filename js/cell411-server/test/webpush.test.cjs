const {test}=require("node:test"),assert=require("node:assert/strict");
const push=require("../cloud/lib/webpush.cjs");
const subscription={endpoint:"https://fcm.googleapis.com/fcm/send/fixture",keys:{
  p256dh:Buffer.concat([Buffer.from([4]),Buffer.alloc(64,1)]).toString("base64url"),
  auth:Buffer.alloc(16,1).toString("base64url")}};
test("web subscriptions accept only HTTPS known push providers and valid key sizes",()=>{
  assert.deepEqual(push.validateSubscription(subscription),subscription);
  for(const endpoint of ["http://fcm.googleapis.com/a","https://127.0.0.1/a","https://fcm.googleapis.com.evil.invalid/a",
      "https://user:pass@fcm.googleapis.com/a","https://fcm.googleapis.com:444/a","https://example.invalid/a"]){
    assert.throws(()=>push.validateSubscription({...subscription,endpoint}),/endpoint/);
  }
  assert.throws(()=>push.validateSubscription({...subscription,keys:{...subscription.keys,auth:"short"}}),/keys/);
});
test("browser registration, removal, and public-key config require authentication",async()=>{
  await assert.rejects(push.register({params:{}}),/login/);
  await assert.rejects(push.unregister({params:{}}),/login/);
  await assert.rejects(push.config({params:{}}),/login/);
  await assert.rejects(push.register({user:{id:"u"},params:{deviceId:"bad"}}),/device/);
  await assert.rejects(push.register({user:{id:"u"},params:{deviceId:"12345678-1234-4234-8234-123456789abc",origin:"https://evil.invalid"}}),/origin/);
});
test("browser device capabilities are hashed, never stored raw",()=>{
  const id="12345678-1234-4234-8234-123456789abc";
  assert.equal(push.deviceKey({deviceId:id}).length,64);
  assert.notEqual(push.deviceKey({deviceId:id}),id);
});
test("non-chat events do not trigger browser notifications",async()=>{
  assert.equal(await push.deliver({id:"u"},{className:"Alert"},"Alert:a"),false);
});
test("public config never returns private VAPID material",async()=>{
  const fs=require("node:fs"),read=fs.readFileSync,exists=fs.existsSync;
  try{
    fs.existsSync=()=>true;fs.readFileSync=()=>JSON.stringify({publicKey:"public",privateKey:"PRIVATE"});
    assert.deepEqual(await push.config({user:{id:"u"}}),{enabled:true,publicKey:"public"});
  }finally{fs.existsSync=exists;fs.readFileSync=read;}
});
test("registration generations reject delayed requests and preserve newer account or revocation state",()=>{
  const row=(generation,user)=>({get:key=>({generation,user:{id:user}})[key]});
  assert.throws(()=>push.assertNewer(100,[row(200,"B")],"A"),/stale/);
  assert.throws(()=>push.assertNewer(200,[row(200,"B")],"A"),/stale/);
  assert.doesNotThrow(()=>push.assertNewer(201,[row(200,"B")],"A"));
  assert.throws(()=>push.generationOf({generation:1.1}),/generation/);
  assert.throws(()=>push.generationOf({generation:-1}),/generation/);
});

test("server mutation ordering keeps a newer account and a revocation tombstone authoritative",async()=>{
  const fs=require("node:fs"),oldExists=fs.existsSync,oldRead=fs.readFileSync,oldParse=global.Parse;
  const rows=[];
  class Obj{
    constructor(){this.fields={};}get(key){return this.fields[key];}
    set(fields){Object.assign(this.fields,fields);}unset(key){delete this.fields[key];}
    setACL(){} async save(){if(!this.id){this.id="browser-"+rows.length;rows.push(this);}return this;}
    async destroy(){rows.splice(rows.indexOf(this),1);}
  }
  class Query{
    constructor(){this.filters=[];}equalTo(key,value){this.filters.push([key,value]);return this;}
    async find(){return rows.filter(row=>this.filters.every(([k,v])=>row.get(k)===v));}
    async first(){return (await this.find())[0];}
  }
  class Schema{
    async get(){return {fields:{user:1,deviceKey:1,endpointHash:1,origin:1,subscription:1,generation:1,revoked:1}};}
    setCLP(){}async update(){}
  }
  try{
    fs.existsSync=()=>true;fs.readFileSync=()=>JSON.stringify({publicKey:"pub",privateKey:"private"});
    global.Parse={Query,Schema,Object:Obj,ACL:class{}};
    const params={deviceId:"12345678-1234-4234-8234-123456789abc",origin:"https://app.cell411.org",subscription};
    const A={id:"A"},B={id:"B"};
    await push.register({user:A,params:{...params,generation:100}});
    await push.register({user:B,params:{...params,generation:200}});
    await assert.rejects(push.register({user:A,params:{...params,generation:100}}),/stale/);
    assert.equal(rows[0].get("user"),B);
    await push.unregister({user:A,params:{...params,generation:300}});
    assert.equal(rows[0].get("user"),B,"old account cannot remove the current account");
    await push.unregister({user:B,params:{...params,generation:400}});
    assert.equal(rows[0].get("revoked"),true);assert.equal(rows[0].get("subscription"),undefined);
    await assert.rejects(push.register({user:B,params:{...params,generation:350}}),/stale/);
  }finally{fs.existsSync=oldExists;fs.readFileSync=oldRead;global.Parse=oldParse;}
});

test("browser queue drains without Android Firebase credentials",async()=>{
  const fs=require("node:fs"),oldExists=fs.existsSync,oldParse=global.Parse,oldDeliver=push.deliver;
  const transport=require("../cloud/lib/push.cjs");let deliveries=0;
  const fields={user:{id:"u"},targetClass:"ChatMsg",objectIdValue:"msg",eventId:"ChatMsg:msg",expiresAt:new Date(Date.now()+60000),attempts:0,done:false};
  const row={get:key=>fields[key],set:value=>Object.assign(fields,value),save:async()=>{}};
  class Schema{
    async get(){return {fields:{}};}addPointer(){}addString(){}addDate(){}addNumber(){}addBoolean(){}
    setCLP(){}async update(){}
  }
  class Query{
    constructor(type){this.type=type;}equalTo(){return this;}lessThanOrEqualTo(){return this;}limit(){return this;}
    lessThan(){this.cleanup=true;return this;}
    async find(){if(this.type==="PushDevice")throw Error("Android transport must be skipped without credentials");return this.cleanup?[]:[row];}
    async get(){return {className:"ChatMsg",id:"msg",getACL:()=>({getReadAccess:()=>true})};}
  }
  try{
    fs.existsSync=()=>false;global.Parse={Schema,Query};push.deliver=async()=>{deliveries++;return false;};
    await transport.drain();assert.equal(deliveries,1);assert.equal(fields.done,true);
  }finally{fs.existsSync=oldExists;global.Parse=oldParse;push.deliver=oldDeliver;}
});
