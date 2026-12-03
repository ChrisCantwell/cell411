const {test}=require("node:test");
const assert=require("node:assert/strict");
const push=require("../cloud/lib/push.cjs");
test("device installation ids are validated and hashed",()=>{
  assert.throws(()=>push.deviceParams({deviceId:"victim"}),/invalid/);
  assert.equal(push.deviceParams({deviceId:"12345678-1234-4234-8234-123456789abc"}).length,64);
});
test("registration and deletion require an authenticated session",async()=>{
  await assert.rejects(push.register({params:{}}),/login/);
  await assert.rejects(push.unregister({params:{}}),/login/);
  await assert.rejects(push.register({user:{id:"u"},params:{deviceId:"12345678-1234-4234-8234-123456789abc",token:"short"}}),/token/);
});
test("recipients are explicit ACL readers excluding author, public and role entries",()=>{
  const object={get:()=>({id:"author"}),getACL:()=>({toJSON:()=>({
    author:{read:true},recipient:{read:true},writer:{write:true},"*":{read:true},"role:admin":{read:true}})})};
  assert.deepEqual(push.recipients(object),["recipient"]);
});
test("updates and unsupported classes cannot enqueue duplicate notifications",async()=>{
  await push.enqueue({object:{className:"Alert"},original:{}});
  await push.enqueue({object:{className:"PublicCell"}});
});
test("FCM uses data-only payload and does not mistake INVALID_ARGUMENT for an expired token",async()=>{
  const fs=require("node:fs"),crypto=require("node:crypto");
  const originalRead=fs.readFileSync, originalSign=crypto.sign, originalFetch=global.fetch;
  const calls=[];
  try{
    fs.readFileSync=()=>JSON.stringify({client_email:"sender@example.invalid",private_key:"dummy",project_id:"test"});
    crypto.sign=()=>Buffer.from("signature");
    let result={ok:true,json:async()=>({name:"projects/test/messages/sent"})};
    global.fetch=async(url,options)=>{
      calls.push({url,options});
      if(url.includes("oauth2"))return {ok:true,json:async()=>({access_token:"not-real",expires_in:3600})};
      return result;
    };
    assert.equal(await push.send("token",{eventId:"Alert:a"}),"sent");
    const body=JSON.parse(calls[1].options.body);
    assert.equal(body.message.notification,undefined);
    assert.equal(body.message.android.priority,"high");
    result={ok:false,status:400,json:async()=>({error:{details:[{errorCode:"INVALID_ARGUMENT"}]}})};
    await assert.rejects(push.send("token",{}),/400/);
    result={ok:false,status:404,json:async()=>({error:{details:[{errorCode:"UNREGISTERED"}]}})};
    assert.equal(await push.send("token",{}),"unregistered");
  }finally{fs.readFileSync=originalRead;crypto.sign=originalSign;global.fetch=originalFetch;}
});
