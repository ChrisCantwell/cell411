const {test}=require("node:test");
const assert=require("node:assert/strict");

// Loads a fresh signUp cloud function over stubbed globals. FakeUser.logIn
// always throws the live confirm-before-login gate error ("User email is not
// verified."), so any code path that depends on logging in fails the test.
function freshSignUp({signUpError, sessionToken="sess-token", captchaOk=true}={}){
  const captchaId=require.resolve("../cloud/lib/captcha.cjs");
  const signUpId=require.resolve("../cloud/signUp.cjs");
  delete require.cache[captchaId];
  delete require.cache[signUpId];
  const calls={logins:0, saves:[], users:[], signUpArgs:null};
  class FakeUser {
    constructor(){ this.data={username:"new@example.com", email:"new@example.com"}; calls.users.push(this); }
    set(k,v){ this.data[k]=v; }
    get(k){ return this.data[k]; }
    async signUp(attrs,options){
      calls.signUpArgs={attrs,options};
      if(signUpError) throw signUpError;
      this.id="u-new";
      this._session=sessionToken;
      return this;
    }
    async logIn(){
      calls.logins++;
      const gate=new Error("User email is not verified.");
      gate.code=205;
      throw gate;
    }
    getSessionToken(){ return this._session; }
  }
  class FakeCell {
    constructor(){ this.data={}; }
    set(k,v){ this.data[k]=v; }
    async save(){ calls.saves.push(this.data); }
  }
  const defined={};
  global.Parse={User:FakeUser, Cloud:{define:(name,fn)=>{defined[name]=fn;}}};
  global.PrivateCell=FakeCell;
  process.env.CELL411_RECAPTCHA_SECRET="secret-for-test";
  const originalFetch=global.fetch;
  global.fetch=async()=>({ok:true, json:async()=>({success:captchaOk})});
  require(signUpId);
  return {
    fn: defined.signUp,
    calls,
    restore(){ global.fetch=originalFetch; }
  };
}

function params(over){
  return {
    captchaToken:"good",
    username:"new@example.com",
    email:"new@example.com",
    password:"pw",
    firstName:"Ann",
    lastName:"Owner",
    mobileNumber:"+13135550199",
    ...over
  };
}

test("signup completes without logging in while confirm-before-login is enforced", async () => {
  // Regression for the live defect: the function used to call user.logIn()
  // after creating the user, and the email-verification gate rejects that
  // login, so every real signup failed after its user row was created and no
  // default cells were ever made.
  const {fn,calls,restore}=freshSignUp();
  try {
    const result=await fn({params:params()});
    assert.equal(result.success,true);
    assert.equal(calls.logins,0,"signUp must never call user.logIn()");
    assert.equal(calls.saves.length,5,"the five default private cells must be created");
    const names=calls.saves.map(s=>s.name).sort();
    assert.deepEqual(names,["Coworkers","Family","Friends","Neighborhood Watch","School Friends"]);
    for(const save of calls.saves){
      assert.equal(save.owner.id,"u-new");
    }
  } finally { restore(); }
});

test("the result carries the signup session in the shape the web client requires", async () => {
  const {fn,restore}=freshSignUp();
  try {
    const result=await fn({params:params()});
    assert.equal(result.user.objectId,"u-new");
    assert.equal(result.user.username,"new@example.com");
    assert.equal(result.user.sessionToken,"sess-token");
  } finally { restore(); }
});

test("signup succeeds and keeps the result shape when no session token exists", async () => {
  // parse-server never mints session tokens for Cloud Code requests
  // (RestWrite.createSessionToken skips installationId "cloud"), so the live
  // function returns sessionToken null. The key must stay present and signup
  // must not depend on it: the product flow is verify-by-email-link, then log
  // in. Regression for the web "Sign-up failed (server)" defect.
  const {fn,restore}=freshSignUp({sessionToken:null});
  try {
    const result=await fn({params:params()});
    assert.equal(result.success,true);
    assert.equal(result.user.objectId,"u-new");
    assert.ok("sessionToken" in result.user,"sessionToken key must stay present");
    assert.equal(result.user.sessionToken,null);
  } finally { restore(); }
});

test("a duplicate email returns an actionable message instead of a raw failure", async () => {
  const dup=new Error("Account already exists for this email address.");
  dup.code=202;
  const {fn,calls,restore}=freshSignUp({signUpError:dup});
  try {
    const result=await fn({params:params()});
    assert.equal(result.success,false);
    assert.match(result.message,/already exists/i);
    assert.match(result.message,/Forgot Password/i);
    assert.equal(calls.saves.length,0,"no default cells for a rejected signup");
  } finally { restore(); }
});

test("an existing unconfirmed account gets confirmation guidance", async () => {
  const gate=new Error("User email is not verified.");
  gate.code=205;
  const {fn,restore}=freshSignUp({signUpError:gate});
  try {
    const result=await fn({params:params()});
    assert.equal(result.success,false);
    assert.match(result.message,/not confirmed/i);
    assert.match(result.message,/confirmation link/i);
  } finally { restore(); }
});

test("captcha failures fail closed with the generic message", async () => {
  const {fn,calls,restore}=freshSignUp({captchaOk:false});
  try {
    const result=await fn({params:params()});
    assert.deepEqual(result,{success:false, message:"captcha verification failed"});
    assert.equal(calls.saves.length,0);
  } finally { restore(); }
});

test("the create carries the unforgeable signup stamp and keeps tokens off the user", async () => {
  // The _User beforeSave gate only admits the signUp function's per-process
  // context stamp (set after the captcha parameter passes) or the master key.
  const {fn,calls,restore}=freshSignUp();
  try {
    const captcha=require(require.resolve("../cloud/lib/captcha.cjs"));
    const result=await fn({params:params()});
    assert.equal(result.success,true);
    const {options}=calls.signUpArgs;
    assert.equal(options.useMasterKey,true);
    assert.equal(options.context.signupCaptchaVerified,captcha.signupStamp(),
      "the save must carry the per-process signup stamp the _User gate checks");
    assert.notEqual(options.context.signupCaptchaVerified,true,
      "a plain true would be forgeable via X-Parse-Cloud-Context");
    assert.equal(calls.users[0].data.captchaToken,undefined,
      "the captcha token must never land on the user record");
  } finally { restore(); }
});
