import cell411 from 'cell411-mjs';
const mkey={useMasterKey: true};
async function main() {
  await cell411.initializeParse();
  const query = new Parse.Query("Request");
  const reqs = await findFully(query);
  global.i=0;
  setInterval(()=>{
    reqs[i++].destroy();
  }, 2000);
//  const query = new Parse.Query("_User");
//  query.endsWith("username","copblock.app");
//  const users = await findFully(query);
//  for(var i=0;i<users.length;i++){
//    const patrolMode = users[i].get("patrolMode");
//    users[i].set("patrolMode",!patrolMode);
//    users[i].save(null,mkey);
//  }
}
main()
