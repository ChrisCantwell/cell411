"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRecovery, project, rollbackCandidates } = require("../cloud/lib/historicalRecovery.cjs");

// Synthetic adapter only; not a persistence implementation. Serialized, atomic
// snapshot commits demonstrate the required transaction contract.
function fixture() {
  let time = 1000, tail = Promise.resolve();
  let state = {
    identities: [{id:"old-a",email:"a@example.invalid",hash:"synthetic-hash"},
      {id:"old-b",email:"b@example.invalid",hash:"synthetic-hash"}],
    accounts: [], claims: {}, tokens: {}, outbox: [], limits: {},
    groups: [{id:"g",owner:"old-a",kind:"private",name:"Private"},
      {id:"p",owner:"old-a",kind:"public",name:"Public",location:"excluded",media:"excluded"}],
    friends: [["old-a","old-b"],["old-a","missing"]],
    memberships: [["g","old-b"],["missing","old-a"]]
  };
  const store = { transaction(fn) {
    const run = tail.then(async () => {
      const s = structuredClone(state);
      s.limit = async (ip, email) => {
        for (const key of ["ip:"+ip,"email:"+email]) {
          s.limits[key] = (s.limits[key] || 0) + 1;
          if(s.limits[key] > 5) throw new Error("rate limited");
        }
      };
      s.deliver = async mail => { s.outbox.push(mail); };
      const result = await fn(s);
      delete s.limit; delete s.deliver; state = s;
      return result;
    });
    tail = run.catch(() => {});
    return run;
  }};
  const recovery = createRecovery({store, dummyHash:"dummy", now:() => time,
    ttlMs:100, compare:async(p,h) => p === "old-password" && h === "synthetic-hash"});
  return { recovery, get s(){return state;}, advance(){time+=100;},
    account(id,email, extra={}) { state.accounts.push({id,email,emailVerified:true,createdAt:time,...extra}); } };
}
const request = (email="a@example.invalid",password="old-password",principal="ip") => ({email,password,principal});
async function begin(f,email) {
  await f.recovery.begin(request(email));
  return f.s.outbox.at(-1).token;
}
test("unknown/wrong/missing-hash/ambiguous identity responses are indistinguishable", async () => {
  const f=fixture();
  assert.deepEqual(await f.recovery.begin(request("unknown@example.invalid")),{accepted:true});
  assert.deepEqual(await f.recovery.begin(request(undefined,"wrong")),{accepted:true});
  f.s.identities[0].hash=null;
  await f.recovery.begin(request());
  f.s.identities.push({...f.s.identities[1]});
  await f.recovery.begin(request("b@example.invalid"));
  assert.equal(f.s.outbox.length,0);
});
test("no preclaim projection or email-only historical access; fresh account remains separate", async () => {
  const f=fixture();
  f.account("fresh","a@example.invalid");
  await f.recovery.begin(request());
  assert.equal(f.s.outbox.length,0);
  await assert.rejects(f.recovery.confirm({token:"x".repeat(43),accountId:"fresh"}));
  assert.deepEqual(project(f.s),{groups:[],friends:[],memberships:[]});
  assert.deepEqual(f.s.claims,{});
});
test("password AND fresh confirmation required; both endpoints gate relationships",async()=>{
  const f=fixture(), token=await begin(f);
  f.account("new-a","a@example.invalid",{emailVerified:false});
  await assert.rejects(f.recovery.confirm({token,accountId:"new-a"}));
  f.s.accounts[0].emailVerified=true;
  await f.recovery.confirm({token,accountId:"new-a"});
  const p=project(f.s);
  assert.equal(p.groups.length,2);
  assert.equal(p.groups[1].discoverable,false);
  assert.equal("location" in p.groups[1],false);
  assert.equal("media" in p.groups[1],false);
  assert.deepEqual(p.friends,[]);
  assert.deepEqual(p.memberships,[]);
  const tb=await begin(f,"b@example.invalid"); f.account("new-b","b@example.invalid");
  await f.recovery.confirm({token:tb,accountId:"new-b"});
  assert.deepEqual(project(f.s).friends,[["new-a","new-b"]]);
  assert.deepEqual(project(f.s).memberships,[["g","new-b"]]);
  assert.deepEqual(project(f.s),project(f.s),"projection retries are idempotent");
});
test("expired proof is denied; failed confirmation does not consume valid proof",async()=>{
  const f=fixture(), token=await begin(f);
  f.account("wrong","other@example.invalid");
  await assert.rejects(f.recovery.confirm({token,accountId:"wrong"}));
  f.account("new","a@example.invalid"); f.advance();
  await assert.rejects(f.recovery.confirm({token,accountId:"new"}));
  assert.deepEqual(f.s.claims,{});
});
test("concurrent confirmations have one winner and sibling tokens cannot replay",async()=>{
  const f=fixture(), token=await begin(f), sibling=await begin(f);
  f.account("new","a@example.invalid");
  const results=await Promise.allSettled([1,2].map(()=>f.recovery.confirm({token,accountId:"new"})));
  assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
  await assert.rejects(f.recovery.confirm({token:sibling,accountId:"new"}));
  assert.equal(Object.keys(f.s.tokens).length,0);
});
test("existing accounts and old accounts cannot be overwritten/linked",async()=>{
  const f=fixture(), token=await begin(f);
  f.account("existing","a@example.invalid",{createdAt:0,roles:["current-role"]});
  const before=structuredClone(f.s.accounts);
  await assert.rejects(f.recovery.confirm({token,accountId:"existing"}));
  assert.deepEqual(f.s.accounts,before);
});
test("enumeration rate limits apply to unknown addresses and shared email principals",async()=>{
  const f=fixture();
  for(let i=0;i<5;i++) await f.recovery.begin(request("unknown@example.invalid","bad","ip"+i));
  await assert.rejects(f.recovery.begin(request("unknown@example.invalid","bad","different")),/rate limited/);
  assert.equal(f.s.outbox.length,0);
});
test("transaction outbox failure cannot leave a usable proof",async()=>{
  let snapshot={};
  const r=createRecovery({dummyHash:"dummy",compare:async()=>true,store:{transaction:async fn=>{
    const s={identities:[{id:"h",email:"a@example.invalid",hash:"fake"}],accounts:[],claims:{},tokens:{},
      limit:async()=>{},deliver:async()=>{throw Error("outbox unavailable");}};
    const result=await fn(s); snapshot=s; return result;
  }}});
  await assert.rejects(r.begin(request()),/outbox unavailable/);
  assert.deepEqual(snapshot,{});
});
test("verified new account retires history; old password cannot restore it",async()=>{
  const f=fixture();
  f.account("fresh","a@example.invalid");
  assert.deepEqual(await f.recovery.retireVerified({accountId:"fresh"}),{retired:true});
  await f.recovery.begin(request());
  assert.equal(f.s.outbox.length,0);
  assert.equal(f.s.identities[0].retired,true);
  assert.equal(f.s.identities[0].hash,null);
  assert.equal(f.s.retired["old-a"].undo.hash,"synthetic-hash");
  assert.deepEqual(project(f.s),{groups:[],friends:[],memberships:[]});
  assert.equal(JSON.stringify(project(f.s)).includes("synthetic-hash"),false);
});
test("an outstanding password proof delays retirement until it expires",async()=>{
  const f=fixture(), token=await begin(f);
  f.account("new-a","a@example.invalid");
  assert.deepEqual(await f.recovery.retireVerified({accountId:"new-a"}),{retired:false,pendingProof:true});
  await f.recovery.confirm({token,accountId:"new-a"});
  assert.equal(project(f.s).groups.length,2);
  const g=fixture();
  await begin(g); g.account("later","a@example.invalid"); g.advance();
  assert.deepEqual(await g.recovery.retireVerified({accountId:"later"}),{retired:true});
  await g.recovery.begin(request());
  assert.equal(g.s.outbox.length,1);
});
test("rollback selection preserves later activity and unrelated batch rows",()=>{
  const rows=[
    {id:"remove",batchId:"b",version:1,insertVersion:1},
    {id:"edited",batchId:"b",version:2,insertVersion:1},
    {id:"dependent",batchId:"b",version:1,insertVersion:1,hasSubsequentDependencies:true},
    {id:"other",batchId:"a",version:1,insertVersion:1}];
  assert.deepEqual(rollbackCandidates(rows,"b").map(x=>x.id),["remove"]);
});
