async function blocks(user1,user2){
  const query=new Parse.Query(Parse.User);
  query.equalTo("objectId", user1)
  query.equalTo("spamUsers", user2);
  const count = await query.count({useMasterKey:true});
  return count!=0;
};
async function getFriendRequest(user,friend){
  var reqQuery;
  reqQuery = new Parse.Query(Request);
  reqQuery.equalTo("owner",user);
  reqQuery.equalTo("sentTo",friend);
  reqQuery.equalTo("status","PENDING");
  return await reqQuery.find({useMasterKey:true});
};
async function markFriendRequests(user,friend,status,oneWay) {
  var res = 0;
  var req1 = await getFriendRequest(user,friend);
  for(var i=0;i<req1.length;i++){
    req1[i].set("status",status);
    await req1[i].save(null,{useMasterKey: true});
    res++;
  };
  if(!oneWay) {
    var req2 = await getFriendRequest(friend,user);
    for(var i=0;i<req2.length;i++){
      req2[i].set("status",status);
      await req2[i].save(null,{useMasterKey: true});
      res++;
    };
  };
  return res;
};
async function destroyFriendship(user,friend){
  user.relation("friends").remove(friend);
  await user.save(null,{useMasterKey: true});

  friend.relation("friends").remove(user);
  await friend.save(null,{useMasterKey: true});
};
global.destroyFriendship=destroyFriendship;
async function createFriendshipObj(user,friend){
  if(!user || !user.id || !friend || !friend.id)
    throw new Error("friendship requires two users");
  const owner = await new Parse.Query(Parse.User).get(user.id,{useMasterKey:true});
  const other = await new Parse.Query(Parse.User).get(friend.id,{useMasterKey:true});
  owner.relation("friends").add(other);
  await owner.save(null,{useMasterKey:true});
  other.relation("friends").add(owner);
  await other.save(null,{useMasterKey:true});
};
async function createFriendship(request){
  const owner=request.get("owner");
  const sentTo=request.get("sentTo");
 
  await createFriendshipObj(owner,sentTo);
  const ownerPtr=Parse.User.createWithoutData(owner.id);
  const sentPtr=Parse.User.createWithoutData(sentTo.id);
  const query=new Parse.Query("Request");
  query.containedIn("owner",[ownerPtr,sentPtr]);
  query.containedIn("sentTo",[ownerPtr,sentPtr]);
  query.equalTo("status","PENDING");
  const requests=await findFully(query);
  for(var i=0;i<requests.length;i++){
    const req=requests[i];
    req.set("status","APPROVED");
    await req.save(null,{useMasterKey:true});
  };
  return true;
};
global.createFriendship=createFriendship;
async function blockCheck(user1, user2) {
  if(await blocks(user1,user2))
    throw new Error(user1.getName()+" blocks "+user2.getName());
  
  if(await blocks(user2,user1))
    throw new Error(user2.getName()+" blocks "+user1.getName());
  
  return false;
}
async function storeUpdates(req,owningId,owningClass,fieldName){
  const object=JSON.parse(JSON.stringify(req.object));
  const field=object && object[fieldName];
  if(!field || !field.__op || !owningId) {
    return;
  };
  const relationObjects=op=>{
    const raw=op && op.objects;
    if(Array.isArray(raw)) return raw;
    if(raw && typeof raw==="object" && Number.isInteger(raw.length) && raw.length>=0){
      return Array.from({length:raw.length},(_,index)=>raw[index]);
    }
    return [];
  };
  const visit=async op=>{
    if(!op || !op.__op) return;
    if(op.__op==="Batch"){
      for(const child of Array.isArray(op.ops) ? op.ops : []) await visit(child);
      return;
    }
    if(op.__op!=="AddRelation" && op.__op!=="RemoveRelation") return;
    const objects=relationObjects(op);
    const relatedClass=objects.find(item=>item && typeof item.className==="string")?.className;
    for(const related of objects){
      const relatedId=related && related.objectId;
      if(typeof relatedId!=="string" || !relatedId) continue;
      const info = new Parse.Object("Update",{
        op:op.__op,owningClass,owningField:fieldName,owningId,
        relatedClass:related.className || relatedClass || null,
        relatedField:"objectId",relatedId
      });
      await info.save();
    }
  };
  await visit(field);
};
global.storeUpdates=storeUpdates;
function relationIds(field, opName) {
  const ids = [];
  const visit = (op) => {
    if (!op || !op.__op) return;
    if (op.__op === "Batch") {
      for (const child of op.ops || []) visit(child);
      return;
    }
    if (op.__op !== opName || !Array.isArray(op.objects)) return;
    for (const obj of op.objects) {
      if (obj && obj.className === "_User" && typeof obj.objectId === "string") ids.push(obj.objectId);
    }
  };
  visit(field);
  return ids;
}
function changedRelationIds(object, field, direction) {
  const op = typeof object.op === "function" ? object.op(field) : null;
  const key = direction === "add" ? "relationsToAdd" : "relationsToRemove";
  if (op && Array.isArray(op[key])) return op[key].filter((id) => typeof id === "string");
  const raw = JSON.parse(JSON.stringify(object))[field];
  return relationIds(raw, direction === "add" ? "AddRelation" : "RemoveRelation");
}
async function listsFriend(ownerId, friendId) {
  const query = Parse.User.createWithoutData(ownerId).relation("friends").query();
  query.equalTo("objectId", friendId);
  return (await query.count({useMasterKey:true})) > 0;
}
async function mirrorFriendRemovals(user) {
  const removed = changedRelationIds(user, "friends", "remove");
  for (const friendId of removed) {
    if (friendId === user.id) continue;
    if (!(await listsFriend(friendId, user.id))) continue;
    const friend = await new Parse.Query(Parse.User).get(friendId, {useMasterKey:true});
    friend.relation("friends").remove(Parse.User.createWithoutData(user.id));
    await friend.save(null, {useMasterKey:true, context:{friendMirror:true, chatFriends:true}});
  }
}
async function privateCellAcl(cell) {
  const owner = cell.get("owner");
  if (!owner || !owner.id) throw new Error("owner is required");
  const ids = new Set([owner.id]);
  if (cell.id) {
    const saved = await new Parse.Query("PrivateCell").get(cell.id, {useMasterKey:true});
    const members = saved.relation("members").query();
    await members.each((member) => { if (member.id) ids.add(member.id); }, {useMasterKey:true});
  }
  for (const id of changedRelationIds(cell, "members", "add")) ids.add(id);
  for (const id of changedRelationIds(cell, "members", "remove")) ids.delete(id);
  ids.add(owner.id);
  const acl = new Parse.ACL();
  acl.setPublicReadAccess(false);
  acl.setPublicWriteAccess(false);
  for (const id of ids) acl.setReadAccess(id, true);
  acl.setWriteAccess(owner.id, true);
  return acl;
}
async function assertMembersAreFriends(req, cell) {
  const added = changedRelationIds(cell, "members", "add");
  if (!added.length) return;
  let owner = cell.get("owner");
  if ((!owner || !owner.id) && cell.id) {
    const existing = await new Parse.Query("PrivateCell").get(cell.id, {useMasterKey:true});
    owner = existing.get("owner");
  }
  if (!owner || !owner.id) throw new Error("private cell has no owner");
  if (!req.master && (!req.user || req.user.id !== owner.id))
    throw new Error("only the cell owner can add members");
  for (const memberId of added) {
    if (memberId === owner.id) throw new Error("the owner is already on the cell");
    if (!(await listsFriend(owner.id, memberId)) || !(await listsFriend(memberId, owner.id)))
      throw new Error("only a current friend can be added to a private cell");
  }
}
const PUBLIC_CELL_CATEGORIES = [
  "Activism", "Commercial", "Community_Safety", "Education",
  "Government", "Journalism", "Personal_Safety",
];
function validGeoPoint(location) {
  const latitude = location && location.latitude;
  const longitude = location && location.longitude;
  return Number.isFinite(latitude) && Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
}
function publicCellAcl(ownerId) {
  const acl = new Parse.ACL();
  acl.setPublicReadAccess(true);
  acl.setPublicWriteAccess(false);
  acl.setReadAccess(ownerId, true);
  acl.setWriteAccess(ownerId, true);
  return acl;
}
async function guardPublicCell(req) {
  const obj = req.object;
  let owner = obj.get("owner");
  if ((!owner || !owner.id) && obj.id) {
    const existing = await new Parse.Query("PublicCell").get(obj.id, {useMasterKey:true});
    owner = existing.get("owner");
    if (owner && !obj.get("owner")) obj.set("owner", owner);
  }
  if (obj.existed() && req.original && req.original.get("owner") && req.original.get("owner").id) {
    const previous = req.original.get("owner");
    if (!req.master && (!owner || owner.id !== previous.id)) throw new Error("owner is immutable");
    if (!req.master) owner = previous;
  }
  if (!owner || !owner.id) throw new Error("owner is required");
  if (!req.master && (!req.user || owner.id !== req.user.id))
    throw new Error("only the owner may edit a public cell");
  const dirty = (key) => typeof obj.dirty === "function" && obj.dirty(key);
  if (!obj.existed()) {
    const name = String(obj.get("name") || "").trim();
    const description = String(obj.get("description") || "").trim();
    if (!name) throw new Error("Enter a cell name");
    if (!description) throw new Error("Enter a cell description");
    if (!PUBLIC_CELL_CATEGORIES.includes(obj.get("category")))
      throw new Error("Please select a category");
    if (!validGeoPoint(obj.get("location")))
      throw new Error("A current location is required");
    obj.set("name", name);
    obj.set("description", description);
    obj.set("verificationStatus", 0);
    obj.set("isVerified", false);
  } else if (!req.master) {
    if (dirty("owner")) throw new Error("owner is immutable");
    if (dirty("verificationStatus") && req.original)
      obj.set("verificationStatus", req.original.get("verificationStatus"));
    if (dirty("isVerified") && req.original)
      obj.set("isVerified", req.original.get("isVerified"));
    if (dirty("name") && !String(obj.get("name") || "").trim())
      throw new Error("Enter a cell name");
    if (dirty("description") && !String(obj.get("description") || "").trim())
      throw new Error("Enter a cell description");
    if (dirty("category") && !PUBLIC_CELL_CATEGORIES.includes(obj.get("category")))
      throw new Error("Please select a category");
    if (dirty("location") && !validGeoPoint(obj.get("location")))
      throw new Error("A current location is required");
  }
  obj.setACL(publicCellAcl(owner.id));
}
async function guardPublicCellDelete(req) {
  if (req.master) return;
  const owner = req.object.get("owner");
  if (!req.user || !owner || owner.id !== req.user.id)
    throw new Error("only the owner may delete a public cell");
}
async function prepareCellJoin(user, cell) {
  const owner = cell.get("owner");
  if (!owner || !owner.id) throw new Error("public cell has no owner");
  if (typeof owner.fetch === "function") await owner.fetch({useMasterKey:true});
  if (owner.id === user.id)
    return { success: false, message: "You already own this cell" };
  const members = cell.relation("members").query();
  members.equalTo("objectId", user.id);
  if (await members.count({useMasterKey:true}))
    return { success: false, message: "You are already a member of this cell" };
  const pending = new Parse.Query("Request");
  pending.equalTo("owner", user);
  pending.equalTo("cell", cell);
  pending.equalTo("status", "PENDING");
  if (await pending.count({useMasterKey:true}))
    return { success: false, message: "There is already a join request pending" };
  return { success: true, owner };
}
async function leavePublicCell(user, cell) {
  const owner = cell.get("owner");
  if (owner && owner.id === user.id)
    return { success: false, message: "Delete the cell instead of leaving it" };
  const members = cell.relation("members");
  const query = members.query();
  query.equalTo("objectId", user.id);
  if (!(await query.count({useMasterKey:true})))
    return { success: false, message: "You are not a member of this cell" };
  members.remove(user);
  await cell.save(null, {useMasterKey:true});
  return { success: true, message: "Left cell" };
}
module.exports.storeUpdates=storeUpdates;
module.exports.blocks=blocks;
module.exports.validGeoPoint=validGeoPoint;
module.exports.blockCheck=blockCheck;
module.exports.markFriendRequests=markFriendRequests;
module.exports.createFriendship=createFriendship;
module.exports.destroyFriendship=destroyFriendship;
module.exports.mirrorFriendRemovals=mirrorFriendRemovals;
module.exports.privateCellAcl=privateCellAcl;
module.exports.assertMembersAreFriends=assertMembersAreFriends;
module.exports.PUBLIC_CELL_CATEGORIES=PUBLIC_CELL_CATEGORIES;
module.exports.guardPublicCell=guardPublicCell;
module.exports.guardPublicCellDelete=guardPublicCellDelete;
module.exports.prepareCellJoin=prepareCellJoin;
module.exports.leavePublicCell=leavePublicCell;

