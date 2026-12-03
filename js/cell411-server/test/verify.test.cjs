const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const verifyMail=require("../cloud/lib/verifyMail.cjs");
const verify=require("../cloud/lib/verify.cjs");

test("verification email carries the link and escapes user data",()=>{
  const m=verifyMail.verificationEmail({
    link:"https://mail.getcell411.com/parse/apps/parse-verify-email?token=t&email=a@b.c",
    appName:"Cell411",
    user:{email:'a"&<b>@x.com'},
  });
  assert.match(m.subject,/Confirm/);
  assert.match(m.text,/token=t/);
  assert.match(m.html,/parse-verify-email\?token=t/);
  assert.match(m.html,/a&quot;&amp;&lt;b&gt;@x\.com/);
  assert.doesNotMatch(m.html,/a"&<b>/);
});

test("parse-style user objects are read for the footer address",()=>{
  const user={get:k=>k==="email"?"x@y.z":null};
  assert.match(verifyMail.verificationEmail({link:"L",user}).html,/x@y\.z/);
});

test("password reset email exists and carries the link",()=>{
  const m=verifyMail.passwordResetEmail({link:"https://mail.getcell411.com/parse/apps/reset-password?token=r"});
  assert.match(m.subject,/Reset/);
  assert.match(m.text,/token=r/);
  assert.match(m.html,/token=r/);
});

test("resend limiter allows a first attempt, then throttles, then allows after the gap",()=>{
  verify.resetForTest();
  const t0=1700000000000;
  assert.equal(verify.canSend("a@b.co",t0),true);
  verify.record("a@b.co",t0);
  assert.equal(verify.canSend("a@b.co",t0+60000),false);
  assert.equal(verify.canSend("a@b.co",t0+5*60000+1),true);
});

test("resend limiter caps a day and ignores malformed addresses",()=>{
  verify.resetForTest();
  const t0=1700000000000;
  for(let i=0;i<10;i++){
    assert.equal(verify.canSend("cap@b.co",t0+i*6*60000),true);
    verify.record("cap@b.co",t0+i*6*60000);
  }
  assert.equal(verify.canSend("cap@b.co",t0+10*6*60000),false);
  assert.equal(verify.canSend("cap@b.co",t0+24*60*60*1000+1),true);
  assert.equal(verify.canSend("",t0),false);
  assert.equal(verify.canSend("not-an-email",t0),false);
});

test("resendVerification always answers generically and hides existence",async()=>{
  verify.resetForTest();
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"cell411-verify-"));
  const cfgPath=path.join(tmp,"config.json");
  fs.writeFileSync(cfgPath,JSON.stringify({appId:"app-under-test",clientKey:"client-under-test"}));
  process.env.CELL411_BACKEND_CONFIG=cfgPath;
  let handler=null;
  const fakeParse={Cloud:{define:(name,fn)=>{if(name==="resendVerification")handler=fn;}}};
  verify.install(fakeParse);
  assert.ok(handler,"cloud function must be defined");
  const originalFetch=global.fetch;
  const calls=[];
  global.fetch=async(url,options)=>{
    calls.push({url,options});
    return {ok:false,status:404,json:async()=>({error:"nothing here"})};
  };
  try{
    const first=await handler({params:{email:"someone@example.invalid"}});
    assert.deepEqual(first,{success:true,message:verify.GENERIC_MESSAGE});
    assert.equal(calls.length,1);
    assert.match(calls[0].url,/verificationEmailRequest/);
    assert.equal(calls[0].options.method,"POST");
    assert.equal(calls[0].options.headers["X-Parse-Application-Id"],"app-under-test");
    assert.equal(calls[0].options.headers["X-Parse-Client-Key"],"client-under-test");
    assert.deepEqual(JSON.parse(calls[0].options.body),{email:"someone@example.invalid"});
    // The same address again inside the gap: same generic answer, no resend.
    const again=await handler({params:{email:"someone@example.invalid"}});
    assert.deepEqual(again,{success:true,message:verify.GENERIC_MESSAGE});
    assert.equal(calls.length,1);
    // A different address has its own bucket (still generic, never enumerable).
    const other=await handler({params:{email:"other@example.invalid"}});
    assert.deepEqual(other,{success:true,message:verify.GENERIC_MESSAGE});
    assert.equal(calls.length,2);
    const bad=await handler({params:{}});
    assert.deepEqual(bad,{success:true,message:verify.GENERIC_MESSAGE});
    assert.equal(calls.length,2); // malformed input never reaches the backend
  }finally{
    global.fetch=originalFetch;
    delete process.env.CELL411_BACKEND_CONFIG;
    fs.rmSync(tmp,{recursive:true,force:true});
  }
});
