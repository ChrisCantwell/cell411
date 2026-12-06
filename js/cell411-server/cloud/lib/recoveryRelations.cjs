"use strict";
// Adds reviewed historical friendships and memberships to an existing restricted
// vault. It never creates identities or groups, reads no passwords, and writes no
// live friend, member, or public-cell row. Activation remains the separate
// claim-gated materializer and explicit owner publication.
function loadRelations({identities, groups, friends, privateMemberships, publicMemberships, spam}) {
 if (!Array.isArray(identities) || !Array.isArray(groups)) throw new Error("reviewed vault required");
 const known = new Set(identities.map(identity => identity.id));
 const cells = new Map(groups.map(group => [group.id, group]));
 const blockedFriends = new Set((spam || []).map(([a, b]) => [a, b].sort().join("\0")));
 const seen = new Set();
 const result = {friends: [], memberships: []};
 const counts = {self: 0, unknownIdentity: 0, unknownGroup: 0, duplicate: 0, blocked: 0};
 function addFriend(pair) {
  if (!Array.isArray(pair) || pair.length !== 2 || !pair[0] || !pair[1]) throw new Error("invalid friend edge");
  const [a, b] = pair;
  if (a === b) { counts.self++; return; }
  if (!known.has(a) || !known.has(b)) { counts.unknownIdentity++; return; }
  const key = [a, b].sort().join("\0");
  if (seen.has(key)) { counts.duplicate++; return; }
  seen.add(key);
  if (blockedFriends.has(key)) { counts.blocked++; return; }
  result.friends.push([a, b]);
 }
 function addMembership(groupId, memberId) {
  if (!groupId || !memberId) throw new Error("invalid membership");
  const group = cells.get(groupId);
  if (!group || !known.has(group.owner)) { counts.unknownGroup++; return; }
  if (!known.has(memberId)) { counts.unknownIdentity++; return; }
  const key = groupId + "\0" + memberId;
  if (seen.has(key)) { counts.duplicate++; return; }
  seen.add(key);
  result.memberships.push([groupId, memberId]);
 }
 for (const pair of friends || []) addFriend(pair);
 for (const [memberId, groupId] of privateMemberships || []) addMembership(groupId, memberId);
 for (const [memberId, groupId] of publicMemberships || []) addMembership(groupId, memberId);
 return {...result, counts};
}

async function apply(pool, source, {batch}) {
 if (!batch) throw new Error("batch required");
 const marker = await pool.query("SELECT current_setting('cluster_name') AS name");
 if (marker.rows[0].name !== "cell411-recovery") throw new Error("refuse unmarked cluster");
 const client = await pool.connect();
 try {
  await client.query("BEGIN");
  const row = await client.query("SELECT body FROM recovery_vault.state WHERE id=1 FOR UPDATE");
  const state = row.rows[0].body;
  if (state.friends.length || state.memberships.length) throw new Error("vault relations already loaded");
  const loaded = loadRelations({...source, identities: state.identities, groups: state.groups});
  const before = JSON.stringify(state);
  state.friends = loaded.friends;
  state.memberships = loaded.memberships;
  state.relationLoad = {batch, friends: loaded.friends.length, memberships: loaded.memberships.length, counts: loaded.counts};
  await client.query("UPDATE recovery_vault.state SET body=$1 WHERE id=1", [state]);
  await client.query("COMMIT");
  return {friends: loaded.friends.length, memberships: loaded.memberships.length, counts: loaded.counts, unchanged: before};
 } catch (error) {
  await client.query("ROLLBACK");
  throw error;
 } finally {
  client.release();
 }
}

async function rollback(pool, {batch, before}) {
 const marker = await pool.query("SELECT current_setting('cluster_name') AS name");
 if (marker.rows[0].name !== "cell411-recovery") throw new Error("refuse unmarked cluster");
 const client = await pool.connect();
 try {
  await client.query("BEGIN");
  const row = await client.query("SELECT body FROM recovery_vault.state WHERE id=1 FOR UPDATE");
  const state = row.rows[0].body;
  if (state.relationLoad?.batch !== batch) throw new Error("relation batch changed");
  const current = {...state};
  delete current.relationLoad;
  current.friends = [];
  current.memberships = [];
  if (JSON.stringify(current) !== before) throw new Error("vault changed since relation load");
  await client.query("UPDATE recovery_vault.state SET body=$1 WHERE id=1", [JSON.parse(before)]);
  await client.query("COMMIT");
  return {restored: true};
 } catch (error) {
  await client.query("ROLLBACK");
  throw error;
 } finally {
  client.release();
 }
}
module.exports = {loadRelations, apply, rollback};
