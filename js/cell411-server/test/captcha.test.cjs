const {test}=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
function freshCaptcha(envSecret){
  const id=require.resolve("../cloud/lib/captcha.cjs");
  delete require.cache[id];
  if(envSecret===null) delete process.env.CELL411_RECAPTCHA_SECRET;
  else process.env.CELL411_RECAPTCHA_SECRET=envSecret;
  return require(id);
}
function userStub(fields){
  const data={...fields};
  return {get:key=>data[key],unset:key=>{delete data[key];},_data:data};
}
test("malformed or missing captcha tokens are rejected without a network call",async()=>{
  const captcha=freshCaptcha("secret-for-test");
  let calls=0;
  const originalFetch=global.fetch;
  global.fetch=async()=>{calls++;return {ok:true,json:async()=>({success:true})};};
  try{
    assert.equal(await captcha.verifyCaptcha(undefined),false);
    assert.equal(await captcha.verifyCaptcha(""),false);
    assert.equal(await captcha.verifyCaptcha(123),false);
    assert.equal(await captcha.verifyCaptcha("x".repeat(5000)),false);
    assert.equal(calls,0);
  }finally{global.fetch=originalFetch;}
});
test("an unconfigured server refuses new accounts instead of trusting them",async()=>{
  const captcha=freshCaptcha(null);
  assert.equal(await captcha.verifyCaptcha("token"),false);
});
test("only Google-accepted tokens pass, and provider errors fail closed",async()=>{
  const captcha=freshCaptcha("secret-for-test");
  const originalFetch=global.fetch;
  let reply={ok:true,json:async()=>({success:true})};
  const bodies=[];
  global.fetch=async(url,options)=>{
    bodies.push({url,options});
    if(reply instanceof Error) throw reply;
    return reply;
  };
  try{
    assert.equal(await captcha.verifyCaptcha("good-token","203.0.113.9"),true);
    const sent=new URLSearchParams(bodies[0].options.body);
    assert.equal(sent.get("response"),"good-token");
    assert.equal(sent.get("remoteip"),"203.0.113.9");
    assert.equal(sent.get("secret"),"secret-for-test");
    assert.match(bodies[0].url,/siteverify/);
    reply={ok:true,json:async()=>({success:false,"error-codes":["invalid-input-response"]})};
    assert.equal(await captcha.verifyCaptcha("bad-token"),false);
    reply=new Error("network down");
    assert.equal(await captcha.verifyCaptcha("any-token"),false);
  }finally{global.fetch=originalFetch;}
});
test("direct signups require a passing token and never persist it",async()=>{
  const captcha=freshCaptcha("secret-for-test");
  const originalFetch=global.fetch;
  global.fetch=async(url,options)=>{
    const token=new URLSearchParams(options.body).get("response");
    return {ok:true,json:async()=>({success:token==="good-token"})};
  };
  try{
    await assert.rejects(captcha.requireSignup({object:userStub({})}),/captcha/);
    await assert.rejects(captcha.requireSignup({object:userStub({captchaToken:"bad-token"})}),/captcha/);
    const req={object:userStub({captchaToken:"good-token",username:"a@b.example"})};
    await captcha.requireSignup(req);
    captcha.strip(req);
    assert.equal(req.object._data.captchaToken,undefined);
    assert.equal(req.object._data.username,"a@b.example");
  }finally{global.fetch=originalFetch;}
});
test("the signUp cloud function parameter is verified before any user exists",async()=>{
  const captcha=freshCaptcha("secret-for-test");
  const originalFetch=global.fetch;
  global.fetch=async()=>({ok:true,json:async()=>({success:false})});
  try{
    await assert.rejects(captcha.requireParam({},undefined),/captcha/);
    await assert.rejects(captcha.requireParam({captchaToken:"bad"},undefined),/captcha/);
  }finally{
    global.fetch=async()=>({ok:true,json:async()=>({success:true})});
    await captcha.requireParam({captchaToken:"good"},undefined);
    global.fetch=originalFetch;
  }
});
