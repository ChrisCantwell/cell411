const {test} = require("node:test");
const assert = require("node:assert/strict");

const saved = [];
global.Parse = {
  Object: class ParseObject {
    constructor(className, data) {
      this.className = className;
      this.data = data;
    }
    async save() {
      saved.push({className: this.className, data: this.data});
    }
  },
};

const {storeUpdates} = require("../cloud/lib/modelUtils.cjs");

function requestWithField(field) {
  return {
    object: {
      toJSON() {
        return {members: field};
      },
    },
  };
}

test.beforeEach(() => {
  saved.length = 0;
});

test("storeUpdates skips missing and malformed relation entries without dereferencing objectId", async () => {
  const objects = {0: {className: "_User", objectId: "user-1"}, length: 3};
  await storeUpdates(requestWithField({__op: "AddRelation", objects}), "cell-1", "PrivateCell", "members");
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0].data, {
    op: "AddRelation",
    owningClass: "PrivateCell",
    owningField: "members",
    owningId: "cell-1",
    relatedClass: "_User",
    relatedField: "objectId",
    relatedId: "user-1",
  });
});

test("storeUpdates handles batched relation changes and ignores unrelated ops", async () => {
  await storeUpdates(requestWithField({
    __op: "Batch",
    ops: [
      {__op: "AddRelation", objects: [{className: "_User", objectId: "user-2"}]},
      {__op: "RemoveRelation", objects: [{className: "_User", objectId: "user-3"}, null, {objectId: 7}]},
      {__op: "Set", objects: [{className: "_User", objectId: "ignored"}]},
    ],
  }), "cell-2", "PrivateCell", "members");
  assert.deepEqual(saved.map(entry => entry.data.relatedId), ["user-2", "user-3"]);
  assert.deepEqual(saved.map(entry => entry.data.op), ["AddRelation", "RemoveRelation"]);
});

test("storeUpdates does not invent update records before the owning object has an id", async () => {
  await storeUpdates(requestWithField({
    __op: "AddRelation",
    objects: [{className: "_User", objectId: "user-4"}],
  }), undefined, "PrivateCell", "members");
  assert.equal(saved.length, 0);
});
