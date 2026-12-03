const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const counts = { pending: 0 };
class Query {
  constructor(name) { this.name = name; }
  equalTo() { return this; }
  async count() { return this.name === "Request" ? counts.pending : 0; }
}
class ACL {
  setPublicReadAccess(value) { this.publicRead = value; }
  setPublicWriteAccess(value) { this.publicWrite = value; }
  setReadAccess(id, value) { this.read = value ? id : null; }
  setWriteAccess(id, value) { this.write = value ? id : null; }
}
global.Parse = { Query, ACL, User: class User {} };
const {
  PUBLIC_CELL_CATEGORIES, guardPublicCell, guardPublicCellDelete, prepareCellJoin, leavePublicCell,
} = require("../cloud/lib/modelUtils.cjs");

function cell(values, { existed = true, dirtyKeys = [], memberCount = 0 } = {}) {
  const data = { ...values };
  return {
    id: data.objectId || null,
    data,
    get(key) { return data[key]; },
    set(key, value) { data[key] = value; },
    existed() { return existed; },
    dirty(key) { return dirtyKeys.includes(key); },
    setACL(acl) { data.acl = acl; },
    relation() {
      return {
        query() {
          return { equalTo() { return this; }, count: async () => memberCount };
        },
        remove(user) { data.removed = user.id; },
      };
    },
    async save() { data.saved = true; },
  };
}

const owner = { id: "owner", async fetch() {} };
const member = { id: "member", async fetch() {} };
const location = { latitude: 42.33, longitude: -83.04 };

test("public cell categories match the Android names used by the web client", () => {
  const source = fs.readFileSync(path.join(__dirname, "../../../web/cell411-client.mjs"), "utf8");
  assert.deepEqual(PUBLIC_CELL_CATEGORIES, [
    "Activism", "Commercial", "Community_Safety", "Education",
    "Government", "Journalism", "Personal_Safety",
  ]);
  for (const category of PUBLIC_CELL_CATEGORIES) assert.match(source, new RegExp(`"${category}"`));
});

test("creating a public cell is public-read, owner-write, and unverified", async () => {
  const object = cell({
    name: "  Block watch ", description: " Neighbors ", category: "Community_Safety",
    owner, location, verificationStatus: 9, isVerified: true,
  }, { existed: false });
  await guardPublicCell({ object, user: owner, master: false });
  assert.equal(object.get("name"), "Block watch");
  assert.equal(object.get("verificationStatus"), 0);
  assert.equal(object.get("isVerified"), false);
  assert.equal(object.data.acl.publicRead, true);
  assert.equal(object.data.acl.publicWrite, false);
  assert.equal(object.data.acl.write, "owner");
});

test("public cell create rejects another owner, a blank description, and an unknown category", async () => {
  const wrongOwner = cell({ name: "A", description: "B", category: "Activism", owner, location }, { existed: false });
  await assert.rejects(guardPublicCell({ object: wrongOwner, user: member, master: false }), /only the owner/);
  const blank = cell({ name: "A", description: " ", category: "Activism", owner, location }, { existed: false });
  await assert.rejects(guardPublicCell({ object: blank, user: owner, master: false }), /description/);
  const category = cell({ name: "A", description: "B", category: "None", owner, location }, { existed: false });
  await assert.rejects(guardPublicCell({ object: category, user: owner, master: false }), /category/);
});

test("only the owner can edit or delete, and verification cannot be changed", async () => {
  const edited = cell({
    name: "A", description: "B", category: "Activism", owner, verificationStatus: 0, isVerified: false,
  }, { dirtyKeys: ["verificationStatus", "isVerified"] });
  edited.set("verificationStatus", 1);
  edited.set("isVerified", true);
  await guardPublicCell({
    object: edited, original: cell({ verificationStatus: 0, isVerified: false }), user: owner, master: false,
  });
  assert.equal(edited.get("verificationStatus"), 0);
  assert.equal(edited.get("isVerified"), false);
  const stolen = cell({ owner: member }, { dirtyKeys: ["owner"] });
  await assert.rejects(guardPublicCell({
    object: stolen, original: cell({ owner }), user: owner, master: false,
  }), /immutable/);
  await assert.rejects(guardPublicCell({ object: cell({ owner }), user: member, master: false }), /only the owner/);
  await assert.rejects(guardPublicCellDelete({ object: cell({ owner }), user: member, master: false }), /delete/);
  await guardPublicCellDelete({ object: cell({ owner }), user: owner, master: false });
});

test("join requests are rejected for the owner, a member, and a duplicate", async () => {
  const owned = cell({ owner });
  assert.equal((await prepareCellJoin(owner, owned)).message, "You already own this cell");
  const joined = cell({ owner }, { memberCount: 1 });
  assert.equal((await prepareCellJoin(member, joined)).message, "You are already a member of this cell");
  counts.pending = 1;
  assert.match((await prepareCellJoin(member, cell({ owner }))).message, /pending/);
  counts.pending = 0;
  const decision = await prepareCellJoin(member, cell({ owner }));
  assert.equal(decision.success, true);
  assert.equal(decision.owner, owner);
});

test("leaving removes only a current member", async () => {
  assert.match((await leavePublicCell(owner, cell({ owner }))).message, /Delete the cell/);
  assert.match((await leavePublicCell(member, cell({ owner }))).message, /not a member/);
  const joined = cell({ owner }, { memberCount: 1 });
  assert.equal((await leavePublicCell(member, joined)).success, true);
  assert.equal(joined.data.removed, "member");
  assert.equal(joined.data.saved, true);
});
