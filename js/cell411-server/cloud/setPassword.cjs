async function setPassword(req) {
  if (req.master !== true) {
    throw new Error("setPassword requires the master key");
  }
  const params = req.params;
  const username=params.username;
  const password=params.password;
  const query = new Parse.Query('_User');
  query.equalTo('username',username);
  const user = await query.first();
  if(!user) {
    throw new Parse.Error("no user with username: "+username);
  };
  user.set("password",password);
  await user.save(null,{useMasterKey: true});
  return true;
}
Parse.Cloud.define("setPassword", setPassword);
