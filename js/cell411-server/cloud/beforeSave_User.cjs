async function beforeSave_User(req) {
  const user = req.object;
  // Same signup gate as cloud.cjs: only the signUp function's stamped context or
  // a master-key request may create accounts; plain REST creates are refused and
  // any transient captchaToken is stripped before it can persist or be logged.
  // Both _User beforeSave registrations carry the gate so it holds no matter
  // which cloud entry loads last.
  require(__dirname+'/lib/captcha.cjs').strip(req);
  if (!user.existed()) require(__dirname+'/lib/captcha.cjs').requireApprovedSignup(req);
  //console.log("calling storeRU");
  await storeUpdates(req,user.id,"_User","friends");
  //console.log("calling storeRU");
  await storeUpdates(req,user.id,"_User","spamUsers");
};
Parse.Cloud.beforeSave("_User",beforeSave_User);
