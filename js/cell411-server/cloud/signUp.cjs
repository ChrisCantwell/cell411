const captcha = require(__dirname+'/lib/captcha.cjs');
async function signUp(req) {
  try {
    const params = req.params;
    try { await captcha.requireParam(params, req.ip); }
    catch (_) { return { success: false, message: "captcha verification failed" }; }
    const username=params.username;
    if(username==null || !username.length){
      return {
        success: false,
        message: "username must be non-mull"
      };
    } else {
      const parts = username.split("@");
      if(parts.length!=2){
        return {
          success: false,
          message: "username/email must be valid address"
        };
      }
    };
    const password=params.password;
    if(password==null || !password.length){
      return {
        success: false,
        message: "password must be non-mull"
      };
    };
    var user = new Parse.User();
    const keys = Object.keys(params);
    for(var i=0;i<keys.length;i++){
      if(keys[i]==="base64" || keys[i]==="captchaToken")
        continue;
      user.set(keys[i],params[keys[i]]);
    };
    // Create the account. The signup response is the account's only
    // session: confirm-before-login (preventLoginWithUnverifiedEmail)
    // deliberately rejects user.logIn() with "User email is not verified."
    // until the emailed link is clicked, so this function must never depend
    // on logging in. The session token from signup is returned in the
    // response shape the web client requires (user.sessionToken).
    // The context stamp is what marks this create as captcha-verified for the
    // _User beforeSave gate; it is a per-process secret, never logged.
    user=await user.signUp(null,{useMasterKey: true, context:{signupCaptchaVerified: captcha.signupStamp()}});
    const priv1 = new PrivateCell();
    priv1.set("owner", user);
    priv1.set("type",1);
    priv1.set("name","Family");
    await priv1.save(null,{useMasterKey: true});
    const priv2 = new PrivateCell();
    priv2.set("owner", user);
    priv2.set("type",2);
    priv2.set("name","Coworkers");
    await priv2.save(null,{useMasterKey: true});
    const priv3 = new PrivateCell();
    priv3.set("owner", user);
    priv3.set("type",3);
    priv3.set("name","School Friends");
    await priv3.save(null,{useMasterKey: true});
    const priv4 = new PrivateCell();
    priv4.set("owner", user);
    priv4.set("type",4);
    priv4.set("name","Neighborhood Watch");
    await priv4.save(null,{useMasterKey: true});
    const priv5 = new PrivateCell();
    priv5.set("owner", user);
    priv5.set("type",5);
    priv5.set("name","Friends");
    await priv5.save(null,{useMasterKey: true});
    return {
      success: true,
      user: {
        objectId: user.id,
        username: user.get("username"),
        email: user.get("email"),
        sessionToken: user.getSessionToken ? user.getSessionToken() : null
      }
    };
  } catch ( err ) {
    console.log(err);
    // Actionable, non-identifying messages for the common collisions; both
    // clients surface `message` directly to the user.
    const code = err && err.code;
    if (code === 202 || code === 203) {
      return {
        success: false,
        message: "An account with this email already exists. Try signing in, or use Forgot Password."
      };
    }
    if (code === 205) {
      return {
        success: false,
        message: "This account exists, but its email is not confirmed yet. Check your inbox (and spam folder) for the confirmation link."
      };
    }
    throw err;
  };
}
Parse.Cloud.define("signUp", signUp);
