"use strict";
const {project}=require("./historicalRecovery.cjs");
// Restricted clone rehearsal only, NOT a Parse materializer. Rows have no live
// hooks, sessions or notification side effects. Preserve later edits/dependencies.
async function initialize(pool) {
 await pool.query(`CREATE TABLE IF NOT EXISTS recovery_vault.projection(
 kind text NOT NULL, id text NOT NULL, batch text NOT NULL,
 body jsonb NOT NULL, inserted jsonb NOT NULL, dependent boolean NOT NULL DEFAULT false,
 PRIMARY KEY(kind,id));
 REVOKE ALL ON recovery_vault.projection FROM PUBLIC;`);
}
async function materialize(pool,batch) {
 if(!batch)throw Error("batch required");
 const c=await pool.connect();
 try {
 await c.query("BEGIN");
 const {body}= (await c.query("SELECT body FROM recovery_vault.state WHERE id=1 FOR UPDATE")).rows[0];
 const p=project(body),rows=[
 ...p.groups.map(g=>["group",g.historicalId,g]),
 ...p.friends.map(e=>["friend",JSON.stringify([...e].sort()),e]),
 ...p.memberships.map(e=>["membership",JSON.stringify(e),e])];
 for(const [kind,id,data] of rows) {
 const found=await c.query("SELECT batch,inserted=$3::jsonb AS same FROM recovery_vault.projection WHERE kind=$1 AND id=$2 FOR UPDATE",[kind,id,JSON.stringify(data)]);
 if(found.rows.length){if(found.rows[0].batch!==batch||!found.rows[0].same)throw Error("projection conflict");continue;}
 await c.query("INSERT INTO recovery_vault.projection(kind,id,batch,body,inserted) VALUES($1,$2,$3,$4,$4)",[kind,id,batch,JSON.stringify(data)]);
 }
 await c.query("COMMIT");return rows.length;
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
}
async function rollback(pool,batch) {
 // Dependency flag must be maintained by the rehearsal's writer. Real Parse
 // dependency analysis is a separate gate; do not use this for production.
 const r=await pool.query("DELETE FROM recovery_vault.projection WHERE batch=$1 AND body=inserted AND NOT dependent RETURNING id",[batch]);
 return r.rowCount;
}
module.exports={initialize,materialize,rollback};
