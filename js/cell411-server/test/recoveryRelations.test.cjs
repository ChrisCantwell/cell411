"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {loadRelations} = require("../cloud/lib/recoveryRelations.cjs");

const identities = [{id: "a"}, {id: "b"}, {id: "c"}];
const groups = [
 {id: "private-1", owner: "a", kind: "private"},
 {id: "public-1", owner: "b", kind: "public"},
 {id: "orphan", owner: "missing", kind: "public"}
];

test("eligible relationships are canonical and activation rules stay outside this loader", () => {
 const loaded = loadRelations({
  identities, groups,
  friends: [["b", "a"], ["a", "b"], ["a", "a"], ["a", "missing"], ["a", "c"]],
  privateMemberships: [["c", "private-1"], ["c", "private-1"], ["missing", "private-1"]],
  publicMemberships: [["a", "public-1"], ["a", "orphan"], ["a", "missing-cell"]],
  spam: [["a", "c"]]
 });
 assert.deepEqual(loaded.friends, [["b", "a"]]);
 assert.deepEqual(loaded.memberships, [["private-1", "c"], ["public-1", "a"]]);
 assert.deepEqual(loaded.counts, {self: 1, unknownIdentity: 2, unknownGroup: 2, duplicate: 2, blocked: 1});
 // A spam decision blocks only the friendship. Current blocks are checked again
 // when a relationship is actually activated, so membership history stays intact.
});

test("an empty reviewed source adds nothing", () => {
 const loaded = loadRelations({identities, groups, friends: [], privateMemberships: [], publicMemberships: []});
 assert.deepEqual(loaded, {friends: [], memberships: [], counts: {self: 0, unknownIdentity: 0, unknownGroup: 0, duplicate: 0, blocked: 0}});
});
