const {test}=require("node:test");
const assert=require("node:assert/strict");

// The signup gate shared by both _User beforeSave hooks (cloud.cjs and the
// legacy cloud/main.cjs loader's beforeSave_User.cjs, which must carry the same
// gate because Parse Server keeps only the last registration). Request context
// is client-controlled (X-Parse-Cloud-Context header and body _context both
// reach req.context), so the gate must refuse everything that is neither a
// master-key request nor stamped by the signUp cloud function.
function freshGate(){
  const captchaId=require.resolve("../cloud/lib/captcha.cjs");
  const hookId=require.resolve("../cloud/beforeSave_User.cjs");
  delete require.cache[captchaId];
  delete require.cache[hookId];
  const calls={triggers:[],stored:[]};
  global.Parse={Cloud:{beforeSave:(name,fn)=>{calls.triggers.push({name,fn});}}};
  global.storeUpdates=(req,id,cls,field)=>{calls.stored.push({id,cls,field});};
  require(hookId);
  const captcha=require(captchaId);
  const reg=calls.triggers.find(t=>t.name==="_User");
  return {captcha,hook:reg.fn,calls};
}
function userStub(fields,{existed=false}={}){
  const data={...fields};
  return {
    id: existed ? "u-old" : undefined,
    get:key=>data[key],
    unset:key=>{delete data[key];},
    existed:()=>existed,
    _data:data,
  };
}

test("a raw REST create is refused outright and never keeps a captcha token",async()=>{
  const {hook,calls}=freshGate();
  const req={object:userStub({username:"new@example.invalid",captchaToken:"stolen-or-forged"})};
  await assert.rejects(hook(req),/signUp function/);
  assert.equal(req.object._data.captchaToken,undefined,"captchaToken must be stripped, never persisted");
  assert.equal(calls.stored.length,0);
});

test("a forged context flag cannot open the gate",async()=>{
  const {hook}=freshGate();
  for(const context of [
    {signupCaptchaVerified:true},
    {signupCaptchaVerified:"true"},
    {signupCaptchaVerified:1},
    {},
  ]){
    const req={object:userStub({username:"new@example.invalid"}),context};
    await assert.rejects(hook(req),/signUp function/);
  }
});

test("the signUp function's stamp creates the account",async()=>{
  const {captcha,hook,calls}=freshGate();
  const stamp=captcha.signupStamp();
  assert.equal(typeof stamp,"string");
  assert.ok(stamp.length>=32,"the stamp must be an unguessable secret");
  assert.notEqual(stamp,true,"a plain true would be forgeable via X-Parse-Cloud-Context");
  const req={object:userStub({username:"new@example.invalid"}),context:{signupCaptchaVerified:stamp}};
  await hook(req);
  assert.equal(calls.stored.length,2);
});

test("master-key creates stay exempt for the grandfather and import paths",async()=>{
  const {hook}=freshGate();
  const req={object:userStub({username:"imported@example.invalid"}),master:true};
  await hook(req);
});

test("existing users can still save updates without the signup stamp",async()=>{
  const {hook,calls}=freshGate();
  const req={object:userStub({firstName:"Ann"},{existed:true})};
  await hook(req);
  assert.deepEqual(calls.stored.map(s=>s.field),["friends","spamUsers"]);
});

test("the stamp is a per-process secret, not a shared boolean",async()=>{
  const a=freshGate().captcha.signupStamp();
  const b=freshGate().captcha.signupStamp();
  assert.notEqual(a,b,"a fresh process must mint its own stamp");
});
