const {  createFriendship, blockCheck, markFriendRequests, prepareCellJoin, leavePublicCell }   = require('./lib/modelUtils.cjs');

async function checkForPendingRequests(user,friend){
  const query = new Parse.Query("Request");
  query.equalTo("owner",user);
  query.equalTo("sentTo",friend);
  query.equalTo("status","PENDING");
  return findFully(query);
}
async function sendRequest(req){
  var user = req.user;
  if(user!=null) {
    console.log("using current user: "+user.id);
  } else if(!req.master) {
    throw new Error("Must be logged in to call sendRequest");
  } else {
    user = req.params['user'];
    if(typeof(user)==='string'){
      console.log("user is string");
      var query = new Parse.Query("_User");
      user=await query.get(user);
      console.log({user});
    };
    console.log({user});
    if(!user)
      throw new Error("user not set");
  };
  const objectId = req.params['objectId'];
  if(objectId==null)
    throw new Error("Expected objectId");
  const type = req.params['type'];
  console.log({user,objectId,type});
  var title, message, users, data;
  data={};

  if(type == "FriendRequest") {
    const query = new Parse.Query(Parse.User);
    if(user.id == objectId)
      return {
        success: false,
        message: "Cannot send a friend request to yourself"
      };
    const friend = await query.get(objectId,{useMasterKey:true});
    const already = user.relation("friends").query();
    already.equalTo("objectId", friend.id);
    if(await already.count({useMasterKey:true})) {
      return {
        success: false,
        message: "You are already friends"
      };
    };
    var pending = await checkForPendingRequests(user,friend);
    if(pending.length) {
      for(var i=0;i<pending.length;i++){
        pending[i].set("updatedAt",pending[i].get("updatedAt"));
        pending[i].save(null,{useMasterKey: true});
      };
      return {
        success: false,
        message: `There is already a friend request from `
                 +`${user.getName()} to ${friend.getName()} pending`
      };
    };
    pending=await checkForPendingRequests(friend,user);
    if(pending.length) {
      await createFriendship(pending[0]);
      return {
        success: true,
        message: "created friendship, target user had requested user",
        request: pending[0]
      };
    } else {
      request = new Request();
      if(req.params.reverse) {
        request.set("sentTo",user);
        request.set("owner",friend);
      } else {
        request.set("owner", user);
        request.set("sentTo", friend);
      };
      request.set("status", 'PENDING');
      const acl = new Parse.ACL();
      acl.setReadAccess(user.id, true);
      acl.setReadAccess(friend.id, true);
      request.setACL(acl);
      await request.save(null,{useMasterKey: true});
      //console.log(JSON.stringify({type: type, request: request},null,2));
      return {
        success: true,
        message: "request sent",
        request
      };
    };
  } else if(type == "FriendResend") {
    const query = new Parse.Query(Request);
    query.include("owner");
    query.include("sentTo");
    const request = await query.get(objectId,{useMasterKey:true});
    const owner = request.get("owner");
    if(owner==null || user.id != owner.id)
      return {
        success: false,
        message: `Friend requests can only be resent by their owner`
      };
    const friend = request.get("sentTo"); 
    if(friend==null)
      return {
        success: false,
        message: `Friend request missing destination`
      };
    await blockCheck(user,friend);
    // FIXME:  this is not really resending it, except that
    // it will draw the attention of the app if it is running,
    // and update the last update field.
    request.set("status","RESENT");
    await request.save(null,{useMasterKey: true});
    request.set("status","PENDING");
    await request.save(null,{useMasterKey: true});
    //console.log(JSON.stringify({type: type, request: request},null,2));
    return {
      success: true,
      message: "Request resent",
      request
    };
  } else if ( type == "FriendCancel" ) {
    const query = new Parse.Query(Request);
    const request = await query.get(objectId,{useMasterKey:true});
    if(request.get("owner").id!=user.id)
      return {
        success: false,
        message: `Friend requests can only be canceled by their owner`
      };
    var count = await markFriendRequests(user, request.get("sentTo"),"CANCELED",true);    
    //console.log(JSON.stringify({type: type, request: request, count: count},null,2));
    return {
      success: true,
      message: "Request Canceled",
      request
    };
  } else if (type == "CellJoinRequest") {
    const cellQuery = new Parse.Query("PublicCell");
    const cell = await cellQuery.get(objectId,{useMasterKey:true});
    const decision = await prepareCellJoin(user, cell);
    if (!decision.success) return decision;
    const owner = decision.owner;
    request = new Request();
    request.set("owner", user);
    request.set("sentTo", owner);
    request.set("cell", cell);
    request.set("status", 'PENDING');
    const acl = new Parse.ACL();
    acl.setReadAccess(user.id, true);
    acl.setReadAccess(owner.id, true);
    request.setACL(acl);
    await request.save(null,{useMasterKey: true});
    //console.log(JSON.stringify({type: type, request: request},null,2));
    return {
      success: true,
      message: "Request sent",
      request
    };
  } else if (type == "CellJoinCancel" || type == "CellJoinResend") {
    const query = new Parse.Query("Request");
    const request = await query.get(objectId,{useMasterKey:true});
    if(request.get("owner")?.id != user.id)
      return {
        success: false,
        message: "Cell requests can only be changed by the person who sent them"
      };
    if(request.get("cell")==null)
      return {
        success: false,
        message: "That is not a cell request"
      };
    const status = request.get("status");
    if(status !== "PENDING" && status !== "RESENT")
      return {
        success: false,
        message: "That request is no longer pending"
      };
    if(type == "CellJoinCancel") {
      request.set("status", "CANCELED");
      await request.save(null,{useMasterKey: true});
      return { success: true, message: "Request canceled" };
    }
    request.set("status", "RESENT");
    await request.save(null,{useMasterKey: true});
    request.set("status", "PENDING");
    await request.save(null,{useMasterKey: true});
    return { success: true, message: "Request resent" };
  } else if (type == "CellLeave") {
    const cellQuery = new Parse.Query("PublicCell");
    const cell = await cellQuery.get(objectId,{useMasterKey:true});
    return await leavePublicCell(user, cell);
  } else {
    return {
      success: false,
      message: "Unexpected request type"
    }
  };
  throw new Error("Fell off the end of the function without sending a request");
};
Parse.Cloud.define("sendRequest",sendRequest);
