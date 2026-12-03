import { DEFAULTS, signUp, listCells, createPrivateCell, deletePrivateCell, deleteAccount, privateCellDeletable } from "./cell411-client.mjs";

const email = `cells-${crypto.randomUUID().slice(0, 10)}@example.com`;
const password = `proof-${crypto.randomUUID()}`;
const session = await signUp(DEFAULTS, { email, password });
try {
  let cells = await listCells(DEFAULTS, session);
  const family = cells.find((cell) => cell.name === "Family");
  if (!family || family.type !== 1) throw new Error("missing Family");
  if (privateCellDeletable(family)) throw new Error("Family should not be deletable");
  let blocked = false;
  try {
    await createPrivateCell(DEFAULTS, session, "Family", cells);
  } catch (error) {
    blocked = error.message.includes("already created");
  }
  if (!blocked) throw new Error("duplicate Family was allowed");
  const created = await createPrivateCell(DEFAULTS, session, "Proof Cell", cells);
  if (!created.objectId) throw new Error("create returned no id");
  cells = await listCells(DEFAULTS, session);
  const proof = cells.find((cell) => cell.objectId === created.objectId);
  if (!proof || proof.name !== "Proof Cell") throw new Error("created cell missing from list");
  if (!privateCellDeletable(proof)) throw new Error("custom cell should be deletable");
  await deletePrivateCell(DEFAULTS, session, proof);
  cells = await listCells(DEFAULTS, session);
  if (cells.some((cell) => cell.objectId === proof.objectId)) throw new Error("cell still listed");
  console.log(JSON.stringify({ created: true, blockedDefaultName: true, deleted: true, remaining: cells.length }));
} finally {
  await deleteAccount(DEFAULTS, session);
}
