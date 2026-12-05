"use strict";
const {createHash}=require("node:crypto");
const {project}=require("./historicalRecovery.cjs");
const idFor=(kind,id)=>createHash("sha256").update(kind+":"+id).digest("hex").slice(0,24);
async function initialize(pool){
 await pool.query(`CREATE TABLE IF NOT EXISTS recovery_vault.live_ledger(
 kind text NOT NULL,id text NOT NULL,batch text NOT NULL,inserted jsonb NOT NULL,
 PRIMARY KEY(kind,id)); REVOKE ALL ON recovery_vault.live_ledger FROM PUBLIC;`);
}
// Invoked inside the proof transaction, using pre-created/reviewed Parse schemas.
// No SDK saves or event replay; atomic inserts suppress hooks/push/default creation.
// PublicCell publication is deliberately unsupported: retained in the vault.
function materializer(batch){
 if(!batch)throw Error("batch required");
 return async(s,c)=>{
 const blocked=await require("./recoveryAccounts.cjs").blockReader(c);
 const p=project(s);s.groupMap=s.groupMap||{};
 const groupId=g=>s.groupMap[g.historicalId]||idFor("PrivateCell",g.historicalId);
 await c.query('LOCK TABLE public."PrivateCell",public."_Join:friends:_User",public."_Join:members:PrivateCell" IN SHARE ROW EXCLUSIVE MODE');
 for(const g of p.groups.filter(g=>g.kind==="private")){
 const id=groupId(g);
 const old=await c.query("SELECT inserted FROM recovery_vault.live_ledger WHERE kind IN ('PrivateCell','PrivateCellAlias') AND id=$1",[id]);
 if(old.rows.length)continue; // do not overwrite subsequent activity on retries
 const conflict=await c.query('SELECT 1 FROM public."PrivateCell" WHERE "objectId"=$1 OR (owner=$2 AND name=$3)',[id,g.owner,g.name]);
 if(conflict.rows.length){
 // Reuse an exact typed default rather than duplicate/overwrite current groups.
 const defaults={1:"Family",2:"Coworkers",3:"School Friends",4:"Neighborhood Watch",5:"Friends"};
 if(defaults[g.type]!==g.name)throw Error("historical group conflict requires review");
 const aliases=await c.query('SELECT "objectId",to_jsonb(t) AS body FROM public."PrivateCell" t WHERE owner=$1 AND name=$2 AND type=$3',[g.owner,g.name,g.type]);
 if(aliases.rows.length!==1)throw Error("ambiguous default group requires review");
 const alias=aliases.rows[0];
 const allowed=new Set(["objectId","createdAt","updatedAt","owner","name","type","_rperm","_wperm"]);
 if(alias.body.createdAt!==alias.body.updatedAt||Object.entries(alias.body).some(([k,v])=>!allowed.has(k)&&v!==null))
 throw Error("active current default requires review");
 if((await c.query('SELECT 1 FROM public."_Join:members:PrivateCell" WHERE "owningId"=$1 LIMIT 1',[alias.objectId])).rows.length)
 throw Error("current default members require review");
 s.groupMap[g.historicalId]=alias.objectId;
 await c.query("INSERT INTO recovery_vault.live_ledger VALUES('PrivateCellAlias',$1,$2,$3) ON CONFLICT DO NOTHING",[alias.objectId,batch,alias.body]);
 continue;
 }
 const members=[];for(const [hist,a] of p.memberships)if(hist===g.historicalId&&!await blocked(g.owner,a))members.push(a);
 const readers=[...new Set([g.owner,...members])];
 await c.query('INSERT INTO public."PrivateCell"("objectId","createdAt","updatedAt",owner,name,type,"_rperm","_wperm") VALUES($1,now(),now(),$2,$3,$6,$4,$5)',[id,g.owner,g.name,readers,[g.owner],g.type]);
 const row=(await c.query('SELECT to_jsonb(t) AS body FROM public."PrivateCell" t WHERE "objectId"=$1',[id])).rows[0].body;
 await c.query("INSERT INTO recovery_vault.live_ledger VALUES('PrivateCell',$1,$2,$3)",[id,batch,row]);
 }
 // Ledger each edge so later user removals are never resurrected by retries.
 async function edge(kind,owner,other,run,isBlocked=false){
 const id=JSON.stringify([owner,other]);
 const found=await c.query("SELECT 1 FROM recovery_vault.live_ledger WHERE kind=$1 AND id=$2",[kind,id]);
 if(found.rows.length)return;
 if(!isBlocked)await run();
 await c.query("INSERT INTO recovery_vault.live_ledger VALUES($1,$2,$3,$4)",[kind,id,batch,JSON.stringify({owner,other,suppressed:isBlocked})]);
 }
 for(const [a,b] of p.friends)for(const [owner,other] of [[a,b],[b,a]])
 await edge("friend",owner,other,()=>c.query('INSERT INTO public."_Join:friends:_User"("owningId","relatedId") VALUES($1,$2) ON CONFLICT DO NOTHING',[owner,other]),await blocked(owner,other));
 for(const [group,member] of p.memberships){
 const g=p.groups.find(x=>x.historicalId===group&&x.kind==="private");if(!g)continue;
 const id=groupId(g);
 await edge("member",id,member,async()=>{
 const intact=await c.query('SELECT to_jsonb(t)=l.inserted AS intact FROM public."PrivateCell" t JOIN recovery_vault.live_ledger l ON l.kind IN (\'PrivateCell\',\'PrivateCellAlias\') AND l.id=t."objectId" WHERE t."objectId"=$1',[id]);
 if(!intact.rows[0]?.intact)throw Error("changed group requires membership review");
 await c.query('INSERT INTO public."_Join:members:PrivateCell"("owningId","relatedId") VALUES($1,$2) ON CONFLICT DO NOTHING',[id,member]);
 await c.query('UPDATE public."PrivateCell" SET "_rperm"=array_append("_rperm",$2) WHERE "objectId"=$1 AND NOT ($2=ANY("_rperm"))',[id,member]);
 await c.query('UPDATE recovery_vault.live_ledger l SET inserted=to_jsonb(t) FROM public."PrivateCell" t WHERE l.kind IN (\'PrivateCell\',\'PrivateCellAlias\') AND l.id=$1 AND t."objectId"=l.id',[id]);
 },await blocked(g.owner,member));
 }
 // A published public group may gain only subsequently reclaimed members.
 for(const [group,member] of p.memberships){
 const g=p.groups.find(x=>x.historicalId===group&&x.kind==="public");if(!g)continue;
 const id=idFor("PublicCell",group);
 if(!(await c.query("SELECT 1 FROM recovery_vault.live_ledger WHERE kind='PublicCell' AND id=$1",[id])).rows.length)continue;
 await c.query('LOCK TABLE public."PublicCell",public."_Join:members:PublicCell" IN SHARE ROW EXCLUSIVE MODE');
 await edge("public-member",id,member,async()=>{
 const current=await c.query('SELECT t.owner,to_jsonb(t)=l.inserted AS intact FROM public."PublicCell" t JOIN recovery_vault.live_ledger l ON l.kind=\'PublicCell\' AND l.id=t."objectId" WHERE t."objectId"=$1',[id]);
 if(current.rows[0]?.owner!==g.owner||!current.rows[0]?.intact)throw Error("changed public group requires membership review");
 await c.query('INSERT INTO public."_Join:members:PublicCell"("owningId","relatedId") VALUES($1,$2) ON CONFLICT DO NOTHING',[id,member]);
 },await blocked(g.owner,member));
 }

 };
}
module.exports={initialize,materializer,idFor};

// Conservative group-only rollback. Claims and friendship edges are retained:
// their later remove/re-add activity cannot be inferred from identical join rows.
// Callers must review those explicitly, never delete by batch ID alone.
async function rollbackGroups(pool,batch){
 const c=await pool.connect();const removed=[],retained=[];
 const q=n=>'"'+n.replace(/"/g,'""')+'"';
 try{
 await c.query('BEGIN');
 await c.query('LOCK TABLE public."_User",public."PrivateCell" IN SHARE ROW EXCLUSIVE MODE');
 const ledgers=(await c.query("SELECT id,inserted FROM recovery_vault.live_ledger WHERE batch=$1 AND kind='PrivateCell' FOR UPDATE",[batch])).rows;
 const schemas=(await c.query('SELECT "className",schema FROM public."_SCHEMA"')).rows;
 // Freeze all reviewed Parse classes during dependency analysis, not only
 // the target row; otherwise a concurrent chat/pointer insert could race deletion.
 for(const {className} of [...schemas].sort((a,b)=>a.className.localeCompare(b.className)))
 await c.query('LOCK TABLE public.'+q(className)+' IN SHARE ROW EXCLUSIVE MODE');
 const joins=(await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE '_Join:%'")).rows;
 // Exclude concurrent relation changes while checking dependencies/deleting.
 for(const {tablename} of joins)await c.query('LOCK TABLE public.'+q(tablename)+' IN SHARE ROW EXCLUSIVE MODE');
 for(const row of ledgers){
 const current=await c.query('SELECT to_jsonb(t)=$2::jsonb AS intact FROM public."PrivateCell" t WHERE "objectId"=$1 FOR UPDATE',[row.id,JSON.stringify(row.inserted)]);
 if(!current.rows[0]?.intact){retained.push(row.id);continue;}
 let blocked=false;
 for(const {className,schema} of schemas){
 for(const [field,spec] of Object.entries(schema.fields||{})){
 if(spec.type!=='Pointer'||spec.targetClass!=='PrivateCell')continue;
 const found=await c.query('SELECT 1 FROM public.'+q(className)+' WHERE '+q(field)+'=$1 LIMIT 1',[row.id]);
 if(found.rows.length)blocked=true;
 }
 }
 // ChatRoom's generic entityId is not represented as a Parse Pointer.
 if(schemas.some(x=>x.className==='ChatRoom'&&x.schema.fields?.entityId)){
 if((await c.query('SELECT 1 FROM public."ChatRoom" WHERE "entityId"=$1 LIMIT 1',[row.id])).rows.length)blocked=true;
 }
 for(const {tablename} of joins){
 const refs=(await c.query('SELECT "owningId","relatedId" FROM public.'+q(tablename)+' WHERE "owningId"=$1 OR "relatedId"=$1',[row.id])).rows;
 for(const ref of refs){
 if(tablename!=='_Join:members:PrivateCell'||ref.owningId!==row.id){blocked=true;continue;}
 const own=await c.query("SELECT 1 FROM recovery_vault.live_ledger WHERE batch=$1 AND kind='member' AND id=$2",[batch,JSON.stringify([ref.owningId,ref.relatedId])]);
 if(!own.rows.length)blocked=true;
 }
 }
 if(blocked){retained.push(row.id);continue;}
 await c.query('DELETE FROM public."_Join:members:PrivateCell" WHERE "owningId"=$1',[row.id]);
 await c.query('DELETE FROM public."PrivateCell" WHERE "objectId"=$1',[row.id]);
 // Keep ledger tombstone: rollback must not cause subsequent retry resurrection.
 removed.push(row.id);
 }
 await c.query('COMMIT');return {removed,retained,friendshipsRetained:true};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
module.exports.rollbackGroups=rollbackGroups;
