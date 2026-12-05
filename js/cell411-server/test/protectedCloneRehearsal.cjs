"use strict";
// Explicit non-production runner. NEVER uses deployment config or SSH itself.
// Source snapshot is restored separately; only synthetic identities are exercised.
const assert=require("node:assert/strict"),crypto=require("node:crypto"),fs=require("node:fs/promises"),path=require("node:path");
const {Pool}=require("pg");
const {initialize,createStore,empty}=require("../cloud/lib/recoveryPostgres.cjs");
const {readAccounts}=require("../cloud/lib/recoveryAccounts.cjs");
const {createRecovery}=require("../cloud/lib/historicalRecovery.cjs");
const material=require("../cloud/lib/recoveryMaterialize.cjs");
if(process.env.ALLOW_PROTECTED_CLONE_REHEARSAL!=="synthetic-only"||!process.env.RECOVERY_CLONE_SOCKET||!process.env.RECOVERY_CLONE_PROOF){
 // Explicit-guard standalone runner: absent inputs mean not-executed, not failed.
 console.log("protected clone rehearsal not requested; skipped without execution");
 process.exitCode=0;
 return;
}
(async()=>{

 const out=process.env.RECOVERY_CLONE_PROOF;
 const dir=await fs.stat(path.dirname(out));if((dir.mode&0o077)!==0)throw Error("restricted proof directory required");
 const pool=new Pool({host:process.env.RECOVERY_CLONE_SOCKET,user:"postgres",database:"cell411_clone"});
 try{
 assert.equal((await pool.query("SELECT current_setting('cluster_name') AS name")).rows[0].name,"cell411-protected-clone","refuse non-clone database");
 const q=n=>'"'+n.replace(/"/g,'""')+'"';
 const tables=(await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(r=>r.tablename);
 const secret=crypto.randomBytes(32);
 const digest=async name=>{
 const rows=(await pool.query("SELECT to_jsonb(t)::text AS row FROM public."+q(name)+" t")).rows.map(r=>r.row).sort();
 return {count:rows.length,hash:crypto.createHmac("sha256",secret).update(rows.join("\n")).digest("hex")};
 };
 const before={};for(const name of tables)before[name]=await digest(name);
 await initialize(pool);await material.initialize(pool);
 const batch="clone-synthetic-"+crypto.randomBytes(5).toString("hex");
 const accountA=crypto.randomBytes(12).toString("hex"),accountB=crypto.randomBytes(12).toString("hex");
 const histA=batch+"-a",histB=batch+"-b";
 const group1=batch+"-g1",group2=batch+"-g2",group3=batch+"-g3";
 const state=empty();state.identities=[{id:histA,email:batch+"-a@example.invalid",hash:"synthetic"},{id:histB,email:batch+"-b@example.invalid",hash:"synthetic"}];
 state.groups=[group1,group2,group3].map(id=>({id,owner:histA,kind:"private",name:id}));
 state.friends=[[histA,histB]];state.memberships=[[group1,histB]];
 await pool.query("UPDATE recovery_vault.state SET body=$1",[state]);
 const store=createStore({pool,readAccounts,onCommit:material.materializer(batch)});
 const recovery=createRecovery({store,dummyHash:"dummy",compare:async(p,h)=>p==="synthetic-old"&&h==="synthetic"});
 const tokens=[];
 for(const identity of state.identities){
 await recovery.begin({email:identity.email,password:"synthetic-old",principal:batch+identity.id});
 tokens.push((await pool.query("SELECT body FROM recovery_vault.state")).rows[0].body.outbox.at(-1).token);
 }
 for(const [index,id]of [accountA,accountB].entries()){
 await pool.query('INSERT INTO public."_User"("objectId","createdAt","updatedAt",username,email,"emailVerified","_rperm","_wperm") VALUES($1,now(),now(),$2,$2,true,$3,$3)',[id,state.identities[index].email,[id]]);
 await recovery.confirm({token:tokens[index],accountId:id});
 }
 const ids=state.groups.map(g=>material.idFor("PrivateCell",g.id));
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public."PrivateCell" WHERE "objectId"=ANY($1)',[ids])).rows[0].n,3);
 await pool.query('UPDATE public."PrivateCell" SET name=$2 WHERE "objectId"=$1',[ids[0],"Synthetic subsequent edit"]);
 const room=crypto.randomBytes(12).toString("hex");
 await pool.query('INSERT INTO public."ChatRoom"("objectId","createdAt","updatedAt",name,"entityClass","entityId",owner,"_rperm","_wperm") VALUES($1,now(),now(),$2,$3,$4,$5,$6,$6)',[room,"Synthetic later chat","PrivateCell",ids[1],accountA,[accountA]]);
 const rollback=await material.rollbackGroups(pool,batch);
 assert.deepEqual(rollback.removed,[ids[2]]);
 assert.equal(rollback.retained.length,2);
 // Cleanup only explicit synthetic IDs in this private disposable clone, then
 // prove every original public row is byte-for-byte unchanged using keyed digests.
 await pool.query('DELETE FROM public."ChatRoom" WHERE "objectId"=$1',[room]);
 await pool.query('DELETE FROM public."_Join:members:PrivateCell" WHERE "owningId"=ANY($1)',[ids]);
 await pool.query('DELETE FROM public."_Join:friends:_User" WHERE "owningId"=ANY($1) OR "relatedId"=ANY($1)',[[accountA,accountB]]);
 await pool.query('DELETE FROM public."PrivateCell" WHERE "objectId"=ANY($1)',[ids]);
 await pool.query('DELETE FROM public."_User" WHERE "objectId"=ANY($1)',[[accountA,accountB]]);
 for(const name of tables)assert.deepEqual(await digest(name),before[name],"original clone rows changed in "+name);
 const proof={tables:tables.length,originalRowsPreserved:true,syntheticAccounts:2,materializedGroups:3,rollbackRemoved:1,rollbackRetainedEditedOrDependent:2,functionsOrTriggersRestored:false,outboundDelivery:false,productionWrites:false};
 await fs.writeFile(out,JSON.stringify(proof,null,2)+"\n",{mode:0o600});
 console.log(JSON.stringify(proof));
 }finally{await pool.end();}
})().catch(()=>{console.error("protected clone rehearsal failed; inspect restricted local state, no identity output");process.exitCode=1;});
