import {
  DEFAULTS, signUp, deleteAccount, createPublicCell, updatePublicCell, deletePublicCell,
  searchPublicCells, joinPublicCell, leavePublicCell, cancelPublicCellJoin, loadGraph, publicCellsFromGraph,
  cellRequestsFromGraph, cellMembersFromGraph, respondToRequest, changeCellMembers, sendAlert, listAlerts,
} from "./cell411-client.mjs";

const config = DEFAULTS;
const password = crypto.randomUUID();
const stamp = crypto.randomUUID().slice(0, 8);
const name = `ProofCell${stamp}`;
const owner = await signUp(config, { email: `public-owner-${stamp}@example.com`, password });
const member = await signUp(config, { email: `public-member-${stamp}@example.com`, password });
const stranger = await signUp(config, { email: `public-stranger-${stamp}@example.com`, password });
const point = { latitude: 42.3314, longitude: -83.0458 };
let cellId = null;
try {
  const created = await createPublicCell(config, owner, {
    name, description: "Neighborhood proof", category: "Community_Safety", ...point,
  });
  if (!created.objectId) throw new Error("create returned no id");
  cellId = created.objectId;
  let rejected = false;
  try {
    await createPublicCell(config, owner, { name, description: "x", category: "None", ...point });
  } catch (error) {
    rejected = /category/i.test(error.message);
  }
  if (!rejected) throw new Error("unknown category was accepted");
  await updatePublicCell(config, owner, created.objectId, {
    name, description: "Updated proof", category: "Community_Safety", ...point,
  });
  let editError = "";
  try {
    await updatePublicCell(config, member, created.objectId, {
      name: "Taken", description: "Updated proof", category: "Activism", ...point,
    });
  } catch (error) {
    editError = error.message;
  }
  const unchanged = (await searchPublicCells(config, member, { text: name })).find((cell) => cell.objectId === created.objectId);
  if (!editError || !unchanged || unchanged.name !== name) {
    throw new Error(`a non-owner edited the cell (${editError || "no error"})`);
  }

  const ownerSearch = await searchPublicCells(config, owner, { text: name });
  if (ownerSearch.some((cell) => cell.objectId === created.objectId)) throw new Error("search showed the owner their own cell");
  const found = (await searchPublicCells(config, member, { text: name, ...point, miles: 100 }))
    .find((cell) => cell.objectId === created.objectId);
  if (!found || found.description !== "Updated proof") throw new Error("nearby search missed the cell");
  const distant = await searchPublicCells(config, member, { text: name, latitude: 0, longitude: 0, miles: 1 });
  if (distant.some((cell) => cell.objectId === created.objectId)) throw new Error("distant cell stayed in the nearby search");
  const browsed = await searchPublicCells(config, member, { text: "", ...point, miles: 100 });
  if (!browsed.some((cell) => cell.objectId === created.objectId)) throw new Error("nearby browse missed the cell");
  const browsedFar = await searchPublicCells(config, member, { latitude: 0, longitude: 0, miles: 1 });
  if (browsedFar.some((cell) => cell.objectId === created.objectId)) throw new Error("nearby browse kept a distant cell");

  let ownJoin = false;
  try { await joinPublicCell(config, owner, created.objectId); } catch (error) {
    ownJoin = /own this cell/.test(error.message);
  }
  if (!ownJoin) throw new Error("owner join was accepted");
  await joinPublicCell(config, member, created.objectId);
  let duplicate = false;
  try { await joinPublicCell(config, member, created.objectId); } catch (error) {
    duplicate = /pending/.test(error.message);
  }
  if (!duplicate) throw new Error("duplicate join request was accepted");
  const memberGraph = await loadGraph(config, member);
  const outgoing = cellRequestsFromGraph(memberGraph, member)
    .find((request) => request.cellId === created.objectId && request.ownerId === member.objectId);
  if (!outgoing) throw new Error("member cannot see their own join request");
  if (memberGraph.objs?.[created.objectId]?.name !== name) throw new Error("pending cell name is missing");
  let strangerCancel = false;
  try { await cancelPublicCellJoin(config, stranger, outgoing.objectId); } catch (error) {
    strangerCancel = /person who sent/.test(error.message);
  }
  if (!strangerCancel) throw new Error("a stranger canceled the join request");
  await cancelPublicCellJoin(config, member, outgoing.objectId);
  if (cellRequestsFromGraph(await loadGraph(config, member), member).some((request) => request.cellId === created.objectId)) {
    throw new Error("canceled request still shows as pending");
  }
  await joinPublicCell(config, member, created.objectId);
  const ownerGraph = await loadGraph(config, owner);
  const incoming = cellRequestsFromGraph(ownerGraph, owner)
    .find((request) => request.cellId === created.objectId && request.ownerId === member.objectId);
  if (!incoming) throw new Error("owner cannot see the join request");
  await respondToRequest(config, owner, { type: "CellJoinApprove", objectId: incoming.objectId });
  const memberCells = publicCellsFromGraph(await loadGraph(config, member), member);
  const joined = memberCells.find((cell) => cell.objectId === created.objectId);
  if (!joined?.joined) throw new Error("approved member is not on the cell");
  const members = cellMembersFromGraph(await loadGraph(config, owner), created.objectId, "PublicCell")
    .map((user) => user.objectId);
  if (!members.includes(member.objectId)) throw new Error("member relation was not saved");

  const sent = await sendAlert(config, owner, {
    problemType: "General", note: "public cell proof", audience: [created.objectId], ...point,
  });
  const seen = await listAlerts(config, member);
  if (!seen.some((alert) => alert.objectId === sent.alertId)) throw new Error("member did not receive the public-cell alert");

  await leavePublicCell(config, member, created.objectId);
  const afterLeave = publicCellsFromGraph(await loadGraph(config, member), member);
  if (afterLeave.some((cell) => cell.objectId === created.objectId)) throw new Error("leave left the membership");
  let notMember = false;
  try { await leavePublicCell(config, member, created.objectId); } catch (error) {
    notMember = /not a member/.test(error.message);
  }
  if (!notMember) throw new Error("second leave was accepted");

  await joinPublicCell(config, member, created.objectId);
  const again = cellRequestsFromGraph(await loadGraph(config, owner), owner)
    .find((request) => request.cellId === created.objectId && request.ownerId === member.objectId);
  await respondToRequest(config, owner, { type: "CellJoinApprove", objectId: again.objectId });
  await changeCellMembers(config, owner, created.objectId, { remove: [member.objectId], className: "PublicCell" });
  const removed = cellMembersFromGraph(await loadGraph(config, owner), created.objectId, "PublicCell")
    .some((user) => user.objectId === member.objectId);
  if (removed) throw new Error("owner remove left the member in place");

  let strangerDelete = false;
  try { await deletePublicCell(config, stranger, created.objectId); } catch (error) {
    strangerDelete = true;
  }
  if (!strangerDelete) throw new Error("a stranger deleted the cell");
  await deletePublicCell(config, owner, created.objectId);
  const gone = await searchPublicCells(config, member, { text: name });
  if (gone.some((cell) => cell.objectId === created.objectId)) throw new Error("deleted cell is still searchable");
  console.log(JSON.stringify({
    cellId: created.objectId, alertId: sent.alertId, categoryRejected: true,
    ownerHiddenFromOwnSearch: true, joinOnce: true, approved: true, alertReceived: true,
    left: true, ownerRemoved: true, strangerDeleteBlocked: true, deleted: true,
  }));
} finally {
  if (cellId) {
    try { await deletePublicCell(config, owner, cellId); } catch {}
  }
  for (const session of [owner, member, stranger]) {
    try { await deleteAccount(config, session); } catch {}
  }
}
