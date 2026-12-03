import { DEFAULTS, signUp, saveUser, currentUser, searchUsers, sendFriendRequest, respondToRequest, loadGraph, friendsFromGraph, listCells, changeCellMembers, cellMembersFromGraph, sendAlert, listAlerts, removeFriend } from "./cell411-client.mjs";

const config = DEFAULTS;
const password = crypto.randomUUID();
const stamp = crypto.randomUUID().slice(0, 8);
const owner = await signUp(config, { email: `friend-owner-${stamp}@example.com`, password });
const member = await signUp(config, { email: `friend-member-${stamp}@example.com`, password });
await saveUser(config, owner, { profile: { firstName: "Proof", lastName: `Owner${stamp}` } });
await saveUser(config, member, { profile: { firstName: "Proof", lastName: `Member${stamp}`, allergies: "hidden-from-strangers" } });

const self = await currentUser(config, owner);
if (!self.email) throw new Error("owner cannot read their own email");
const matches = await searchUsers(config, owner, `Proof Member${stamp}`);
const found = matches.find((user) => user.objectId === member.objectId);
if (!found) throw new Error("name search missed the member");
for (const field of ["email", "username", "allergies", "mobileNumber", "location"]) {
  if (field in found) throw new Error(`search exposed ${field}`);
}

await sendFriendRequest(config, owner, member.objectId);
const incoming = (await loadGraph(config, member));
const request = (incoming.rels?.[`_User:sentToOf:Request:objectId:${member.objectId}`] || [])
  .map((id) => incoming.objs?.[id])
  .find((item) => item?.owner?.objectId === owner.objectId && item.status === "PENDING");
if (!request) throw new Error("recipient cannot see the request");
await respondToRequest(config, member, { type: "FriendApprove", objectId: request.objectId });
const ownerFriends = friendsFromGraph(await loadGraph(config, owner), owner).map((user) => user.objectId);
const memberFriends = friendsFromGraph(await loadGraph(config, member), member).map((user) => user.objectId);
if (!ownerFriends.includes(member.objectId) || !memberFriends.includes(owner.objectId)) {
  throw new Error("friendship was not mutual");
}

const friendsCell = (await listCells(config, owner)).find((cell) => cell.name === "Friends");
if (!friendsCell) throw new Error("owner has no Friends cell");
await changeCellMembers(config, owner, friendsCell.objectId, { add: [member.objectId] });
const members = cellMembersFromGraph(await loadGraph(config, owner), friendsCell.objectId).map((user) => user.objectId);
if (!members.includes(member.objectId)) throw new Error("cell member was not saved");
const sent = await sendAlert(config, owner, {
  problemType: "General",
  note: "cell membership proof",
  audience: [friendsCell.objectId],
  latitude: 42.3314,
  longitude: -83.0458,
});
const seen = await listAlerts(config, member);
if (!seen.some((alert) => alert.objectId === sent.alertId)) throw new Error("member did not receive the cell alert");
let blocked = false;
try {
  await sendFriendRequest(config, owner, member.objectId);
} catch (error) {
  blocked = error.message === "You are already friends";
}
if (!blocked) throw new Error("a second request was accepted");
await removeFriend(config, owner, member.objectId);
const ownerAfter = friendsFromGraph(await loadGraph(config, owner), owner).map((user) => user.objectId);
const memberAfter = friendsFromGraph(await loadGraph(config, member), member).map((user) => user.objectId);
if (ownerAfter.includes(member.objectId) || memberAfter.includes(owner.objectId)) {
  throw new Error("removal left one side of the friendship");
}
let addRejected = false;
try {
  await changeCellMembers(config, owner, friendsCell.objectId, { add: [member.objectId] });
} catch (error) {
  addRejected = error.message.includes("only a current friend");
}
if (!addRejected) throw new Error("a removed friend was added to a private cell");
const stranger = await signUp(config, { email: `friend-stranger-${stamp}@example.com`, password });
let strangerRejected = false;
try {
  await changeCellMembers(config, owner, friendsCell.objectId, { add: [stranger.objectId] });
} catch (error) {
  strangerRejected = error.message.includes("only a current friend");
}
if (!strangerRejected) throw new Error("a stranger was added to a private cell");
console.log(JSON.stringify({ requestId: request.objectId, alertId: sent.alertId, search: true, mutual: true, cell: true, secondRequest: false, removedBothSides: true, cellAddRequiresFriend: true }));
