"use strict";
// No SMTP/provider code. Periodic pruning is opt-in from trusted server bootstrap,
// separate from public API calls so idle vaults do not retain expired bearer proofs.
async function sweep(pool,{now=Date.now(),attemptWindowMs=300000}={}){
 if(!Number.isFinite(now)||!Number.isFinite(attemptWindowMs)||attemptWindowMs<1000)throw Error("invalid retention window");
 const c=await pool.connect();
 try{
 await c.query("BEGIN");
 const s=(await c.query("SELECT body FROM recovery_vault.state WHERE id=1 FOR UPDATE")).rows[0].body;
 let proofs=0;for(const [k,p]of Object.entries(s.tokens))if(!Number.isFinite(p.expires)||p.expires<=now){delete s.tokens[k];proofs++;}
 const before=s.outbox.length;
 s.outbox=s.outbox.filter(m=>m.purpose==="historical-claim"&&Number.isFinite(m.expires)&&m.expires>now);
 await c.query("UPDATE recovery_vault.state SET body=$1 WHERE id=1",[s]);
 // Same advisory lock/order as the standalone limiter. No nested pool acquisition.
 await c.query("SELECT pg_advisory_xact_lock(4111204)");
 const attempts=await c.query("DELETE FROM recovery_vault.attempt WHERE at <= $1",[now-attemptWindowMs]);
 await c.query("COMMIT");return {proofs,messages:before-s.outbox.length,attempts:attempts.rowCount};
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
}
function start({pool,enabled=false,intervalMs=60000,onError=()=>{}}={}){
 if(!enabled)return ()=>{};
 if(!pool||intervalMs<1000)throw Error("invalid retention configuration");
 let busy=false,stopped=false,pending=Promise.resolve();
 const run=()=>{if(busy||stopped)return pending;busy=true;pending=(async()=>{try{await sweep(pool);}catch(_){onError("recovery retention failed");}finally{busy=false;}})();return pending;};
 const timer=setInterval(run,intervalMs);timer.unref();void run();
 return async()=>{stopped=true;clearInterval(timer);await pending;};
}
module.exports={sweep,start};
