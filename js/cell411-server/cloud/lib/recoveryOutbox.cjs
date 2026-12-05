"use strict";
const {randomBytes,createHash}=require("node:crypto");
const {historicalClaimEmail}=require("./verifyMail.cjs");
// Disabled unless trusted bootstrap explicitly supplies enablement and the existing
// mail adapter. No SMTP implementation, credentials, URLs or timer are created here.
// Leases give at-least-once delivery; uncertain provider acceptance can duplicate a
// message, never the single-use claim. Stable Message-ID is advisory, not exactly-once.
async function drain({pool,adapter,enabled=false,now=Date.now,maxBatch=10,maxAttempts=5}={}){
 if(!enabled)return {disabled:true};
 if(!pool||typeof adapter?.sendMail!=="function"||!Number.isInteger(maxBatch)||maxBatch<1||maxBatch>100||!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>10)throw Error("invalid outbox dependencies");
 let sent=0,failed=0;
 async function mutate(fn){
 const c=await pool.connect();try{await c.query("BEGIN");const s=(await c.query("SELECT body FROM recovery_vault.state WHERE id=1 FOR UPDATE")).rows[0].body;
 const value=await fn(s);await c.query("UPDATE recovery_vault.state SET body=$1 WHERE id=1",[s]);await c.query("COMMIT");return value;
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
 }
 for(let n=0;n<maxBatch;n++){
 const job=await mutate(s=>{
 const time=now();s.outbox=s.outbox.filter(m=>Number.isFinite(m.expires)&&m.expires>time);
 const m=s.outbox.find(m=>m.token&&s.tokens[createHash("sha256").update(m.token).digest("hex")]?.email===m.email&&m.purpose==="historical-claim"&&m.token&&!m.deliveredAt&&!m.deadLetter&&(m.attempts||0)<maxAttempts&&(m.nextAttempt||0)<=time&&(m.leaseUntil||0)<=time);
 if(!m)return null;
 m.id=m.id||createHash("sha256").update(m.token).digest("hex");
 m.lease=randomBytes(16).toString("hex");m.leaseUntil=time+60000;m.attempts=(m.attempts||0)+1;
 m.nextAttempt=time+Math.min(60000,1000*2**(m.attempts-1));
 return {...m};
 });
 if(!job)break;
 let ok=false;
 try{
 if(job.captureOnly&&adapter.captureOnly!==true)throw Error("capture custody cannot use outbound transport");
 if(job.expires<=now())throw Error("expired");
 const message=historicalClaimEmail({token:job.token,expiresMinutes:Math.max(1,Math.ceil((job.expires-now())/60000))});
 await adapter.sendMail({to:job.email,...message,messageId:"<"+job.id+"@cell411.invalid>"});ok=true;sent++;
 }catch(_){failed++;}
 await mutate(s=>{
 const m=s.outbox.find(m=>m.id===job.id&&m.lease===job.lease);if(!m)return;
 delete m.lease;delete m.leaseUntil;
 if(ok){m.deliveredAt=now();delete m.token;delete m.message;}
 else if(m.attempts>=maxAttempts){m.deadLetter=true;delete m.token;delete m.message;}
 // Never retain exception/provider bodies: they may contain recipients or tokens.
 });
 }
 return {sent,failed};
}
module.exports={drain};
