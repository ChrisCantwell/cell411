"use strict";
const {createHash}=require("node:crypto");
const key=v=>createHash("sha256").update(v).digest("hex");
const empty=()=>({identities:[],accounts:[],claims:{},tokens:{},outbox:[],groups:[],friends:[],memberships:[]});
// Offline restricted store. Single-row locking deliberately favors correctness over
// throughput. Never register this schema in Parse. Use a dedicated database role.
// Accounts are read by trusted server code inside the same SQL transaction.
async function initialize(pool) {
 await pool.query(`CREATE SCHEMA IF NOT EXISTS recovery_vault;
 REVOKE ALL ON SCHEMA recovery_vault FROM PUBLIC;
 CREATE TABLE IF NOT EXISTS recovery_vault.state (
 id integer PRIMARY KEY CHECK(id=1), body jsonb NOT NULL);
 CREATE TABLE IF NOT EXISTS recovery_vault.attempt (
 principal text NOT NULL, at bigint NOT NULL);
 REVOKE ALL ON ALL TABLES IN SCHEMA recovery_vault FROM PUBLIC;`);
 await pool.query("INSERT INTO recovery_vault.state VALUES(1,$1) ON CONFLICT DO NOTHING",[empty()]);
}
function createStore({pool,readAccounts,clock=Date.now,maxAttempts=5,windowMs=300000,onCommit,captureOnly=true}) {
 if(typeof readAccounts!=="function")throw Error("trusted transactional account reader required");
 // Denied attempts commit separately so rollback of a proof cannot erase limits.
 async function rate(ip,email) {
 const c=await pool.connect();
 try {
 await c.query("BEGIN");
 await c.query("SELECT pg_advisory_xact_lock(4111204)");
 const now=clock();
 await c.query("DELETE FROM recovery_vault.attempt WHERE at <= $1",[now-windowMs]);
 const keys=[key("ip:"+ip),key("email:"+email)];
 const counts=await c.query("SELECT principal,count(*)::int AS n FROM recovery_vault.attempt WHERE principal=ANY($1) GROUP BY principal",[keys]);
 const denied=counts.rows.some(r=>r.n>=maxAttempts);
 if(!denied)for(const k of keys)await c.query("INSERT INTO recovery_vault.attempt VALUES($1,$2)",[k,now]);
 await c.query("COMMIT");
 if(denied)throw Error("rate limited");
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
 }
 return {limit:rate,async transaction(fn) {
 const c=await pool.connect();
 try {
 await c.query("BEGIN");
 const row=await c.query("SELECT body FROM recovery_vault.state WHERE id=1 FOR UPDATE");
 const s=row.rows[0].body;
 for(const [k,p] of Object.entries(s.tokens))if(p.expires<=clock())delete s.tokens[k];
 s.outbox=s.outbox.filter(m=>Number.isFinite(m.expires)&&m.expires>clock());
 s.accounts=await readAccounts(c);
 s.limit=async()=>{}; // already charged before this transaction
 s.deliver=async mail=>{s.outbox.push({...mail,message:require("./verifyMail.cjs").historicalClaimEmail(mail),createdAt:clock(),captureOnly});};
 const result=await fn(s,c);
 if(onCommit)await onCommit(s,c);
 delete s.limit;delete s.deliver;
 // Accounts remain authoritative in their own table, never cached in the vault.
 s.accounts=[];
 await c.query("UPDATE recovery_vault.state SET body=$1 WHERE id=1",[s]);
 await c.query("COMMIT");return result;
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
 }};
}
module.exports={initialize,createStore,empty};
