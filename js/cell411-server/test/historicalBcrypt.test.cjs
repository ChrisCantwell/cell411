"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
// Exercise the existing Parse password wrapper, not a new hashing implementation.
// Install/runtime dependencies must be resolvable; no network or historical hashes.
test("existing Parse bcrypt wrapper accepts synthetic cost-10 2a/2b and rejects wrong proof",async()=>{
  const password=require("../parse-server/password.js");
  const input="synthetic-reclamation-password";
  const hash=await password.hash(input);
  assert.equal(/^\$2[aby]\$10\$/.test(hash),true,"synthetic bcrypt cost must be 10");
  assert.equal(await password.compare(input,hash),true);
  assert.equal(await password.compare("wrong",hash),false);
  for(const prefix of ["$2a$","$2b$","$2y$"])
    assert.equal(await password.compare(input,prefix+hash.slice(4)),true);
  assert.equal(await password.compare(input,null),false);
});
