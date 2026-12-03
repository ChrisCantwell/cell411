import { DEFAULTS, signUp, saveUser, sendFriendRequest, respondToRequest, loadGraph, listCells, changeCellMembers, ensureChatRoom, sendChatMessage, listChatMessages, subscribeChat, sendAlert, createPublicCell, deletePublicCell, deleteAccount, joinPublicCell, cellRequestsFromGraph, privateCellsFromGraph } from "./cell411-client.mjs";

const config = DEFAULTS;
const password = crypto.randomUUID();
const stamp = crypto.randomUUID().slice(0, 8);
const point = { latitude: 42.3314, longitude: -83.0458 };
const owner = await signUp(config, { email: `chat-owner-${stamp}@example.com`, password });
const member = await signUp(config, { email: `chat-member-${stamp}@example.com`, password });
const stranger = await signUp(config, { email: `chat-stranger-${stamp}@example.com`, password });
let publicCellId = null;

function refused(error) {
  return /not a member/.test(String(error?.message || ""));
}

try {
  await saveUser(config, owner, { profile: { firstName: "Chat", lastName: `Owner${stamp}` } });
  await saveUser(config, member, { profile: { firstName: "Chat", lastName: `Member${stamp}` } });
  await sendFriendRequest(config, owner, member.objectId);
  const incoming = await loadGraph(config, member);
  const request = (incoming.rels?.[`_User:sentToOf:Request:objectId:${member.objectId}`] || [])
    .map((id) => incoming.objs?.[id])
    .find((item) => item?.owner?.objectId === owner.objectId && item.status === "PENDING");
  if (!request) throw new Error("friend request was not delivered");
  await respondToRequest(config, member, { type: "FriendApprove", objectId: request.objectId });

  const friendsCell = (await listCells(config, owner)).find((cell) => cell.name === "Friends");
  if (!friendsCell) throw new Error("owner has no Friends cell");
  await changeCellMembers(config, owner, friendsCell.objectId, { add: [member.objectId] });
  const ownerRoom = await ensureChatRoom(config, owner, "PrivateCell", friendsCell.objectId);
  const memberRoom = await ensureChatRoom(config, member, "PrivateCell", friendsCell.objectId);
  if (ownerRoom.roomId !== memberRoom.roomId) throw new Error("the two members opened different rooms");
  let strangerRoom = false;
  try { await ensureChatRoom(config, stranger, "PrivateCell", friendsCell.objectId); }
  catch (error) { strangerRoom = refused(error); }
  if (!strangerRoom) throw new Error("a stranger opened the private-cell chat");

  let subscription;
  const seen = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      subscription?.close();
      reject(new Error("LiveQuery timed out"));
    }, 12000);
    subscription = subscribeChat(config, member, ownerRoom.roomId, (message) => {
      if (message.object?.text === "live private chat") {
        clearTimeout(timer);
        subscription.close();
        resolve(message.object.objectId);
      }
    });
    subscription.ready.catch((error) => {
      clearTimeout(timer);
      subscription.close();
      reject(error);
    });
  });
  await subscription.ready;
  await sendChatMessage(config, owner, ownerRoom.roomId, "stored private chat");
  await sendChatMessage(config, owner, ownerRoom.roomId, "live private chat");
  const stored = await listChatMessages(config, member, memberRoom.roomId);
  if (!stored.some((message) => message.text === "stored private chat" && message.ownerId === owner.objectId)) {
    throw new Error("member cannot read the stored message");
  }
  const memberCells = privateCellsFromGraph(await loadGraph(config, member), member);
  const shared = memberCells.find((cell) => cell.objectId === friendsCell.objectId);
  if (!shared || shared.owned) throw new Error("member does not see the owner's Friends cell");
  const ownFriends = memberCells.find((cell) => cell.owned && cell.name === "Friends");
  if (!ownFriends || ownFriends.objectId === friendsCell.objectId) {
    throw new Error("the two Friends cells were not kept separate");
  }
  const ownRoom = await ensureChatRoom(config, member, "PrivateCell", ownFriends.objectId);
  const ownMessages = await listChatMessages(config, member, ownRoom.roomId);
  if (ownMessages.some((message) => message.text === "stored private chat")) {
    throw new Error("the message was copied into the member's own Friends cell");
  }
  const visible = await listCells(config, member);
  if (!visible.some((cell) => cell.objectId === friendsCell.objectId)) {
    throw new Error("member cannot read the owner's private cell");
  }
  await seen;

  const sent = await sendAlert(config, owner, {
    problemType: "General",
    note: "chat alert proof",
    audience: [friendsCell.objectId],
    ...point,
  });
  const alertRoom = await ensureChatRoom(config, member, "Alert", sent.alertId);
  await sendChatMessage(config, member, alertRoom.roomId, "alert reply");
  const alertMessages = await listChatMessages(config, owner, alertRoom.roomId);
  if (!alertMessages.some((message) => message.text === "alert reply")) {
    throw new Error("alert sender cannot read the reply");
  }
  let alertRejected = false;
  try { await ensureChatRoom(config, stranger, "Alert", sent.alertId); }
  catch (error) { alertRejected = refused(error); }
  if (!alertRejected) throw new Error("a stranger opened the alert chat");

  const created = await createPublicCell(config, owner, {
    name: `Chat Proof ${stamp}`,
    description: "Temporary public cell for the chat proof.",
    category: "Community_Safety",
    ...point,
  });
  publicCellId = created.objectId;
  await joinPublicCell(config, member, publicCellId);
  const join = cellRequestsFromGraph(await loadGraph(config, owner), owner)
    .find((item) => item.cellId === publicCellId && item.ownerId === member.objectId);
  if (!join) throw new Error("owner cannot see the public-cell join request");
  await respondToRequest(config, owner, { type: "CellJoinApprove", objectId: join.objectId });
  const publicRoom = await ensureChatRoom(config, member, "PublicCell", publicCellId);
  const ownerPublic = await ensureChatRoom(config, owner, "PublicCell", publicCellId);
  if (publicRoom.roomId !== ownerPublic.roomId) throw new Error("public-cell members opened different rooms");
  await sendChatMessage(config, member, publicRoom.roomId, "public cell chat");
  const publicMessages = await listChatMessages(config, owner, ownerPublic.roomId);
  if (!publicMessages.some((message) => message.text === "public cell chat")) {
    throw new Error("public-cell owner cannot read the message");
  }
  let publicRejected = false;
  try { await ensureChatRoom(config, stranger, "PublicCell", publicCellId); }
  catch (error) { publicRejected = refused(error); }
  if (!publicRejected) throw new Error("a stranger opened the public-cell chat");

  console.log(JSON.stringify({
    privateRoom: ownerRoom.roomId,
    alertId: sent.alertId,
    alertRoom: alertRoom.roomId,
    publicCell: publicCellId,
    publicRoom: publicRoom.roomId,
    stored: true,
    live: true,
    strangerBlocked: true,
  }));
} finally {
  if (publicCellId) {
    try { await deletePublicCell(config, owner, publicCellId); } catch {}
  }
  for (const session of [stranger, member, owner]) {
    try { await deleteAccount(config, session); } catch {}
  }
}
