"use strict";
const {idFor}=require("./recoveryMaterialize.cjs");
function createPublication({store}){
 return {
 async list(accountId){return store.transaction(async s=>s.groups
 .filter(g=>g.kind==="public"&&s.claims[g.owner]?.accountId===accountId)
 .map(g=>({historicalId:g.id,name:g.name})));},
 async publish(accountId,input){
 if(!accountId||typeof input.name!=="string"||!input.name.trim()||input.name.length>200||
 typeof input.description!=="string"||!input.description.trim()||input.description.length>4000||
 !require("./modelUtils.cjs").PUBLIC_CELL_CATEGORIES.includes(input.category)||
 !Number.isFinite(input.latitude)||Math.abs(input.latitude)>90||
 !Number.isFinite(input.longitude)||Math.abs(input.longitude)>180)throw Error("fresh publication details required");
 return store.transaction(async(s,c)=>{
 const g=s.groups.find(g=>g.id===input.historicalId&&g.kind==="public"&&s.claims[g.owner]?.accountId===accountId);
 if(!g||!s.accounts.some(a=>a.id===accountId&&a.emailVerified))throw Error("invalid publication");
 const blocked=await require("./recoveryAccounts.cjs").blockReader(c);
 const id=idFor("PublicCell",g.id);
 await c.query('LOCK TABLE public."PublicCell",public."_Join:members:PublicCell" IN SHARE ROW EXCLUSIVE MODE');
 const ledger=await c.query("SELECT 1 FROM recovery_vault.live_ledger WHERE kind='PublicCell' AND id=$1",[id]);
 if(ledger.rows.length){
 const current=await c.query('SELECT owner FROM public."PublicCell" WHERE "objectId"=$1',[id]);
 if(current.rows[0]?.owner!==accountId)throw Error("publication ownership changed");
 return {objectId:id};
 }
 if((await c.query('SELECT 1 FROM public."PublicCell" WHERE "objectId"=$1',[id])).rows.length)throw Error("publication conflict");
 // Only freshly supplied location/description/category. No historical media or
 // coordinates are read or republished. Explicit current-owner action opens ACL.
 await c.query('INSERT INTO public."PublicCell"("objectId","createdAt","updatedAt",owner,name,description,category,location,"_rperm","_wperm") VALUES($1,now(),now(),$2,$3,$4,$5,point($6,$7),$8,$9)',
 [id,accountId,input.name.trim(),input.description.trim(),input.category,input.longitude,input.latitude,["*"],[accountId]]);
 for(const [group,member] of s.memberships){
 const claimed=s.claims[member]?.accountId;if(group!==g.id||!claimed||await blocked(accountId,claimed))continue;
 await c.query('INSERT INTO public."_Join:members:PublicCell"("owningId","relatedId") VALUES($1,$2) ON CONFLICT DO NOTHING',[id,claimed]);
 await c.query("INSERT INTO recovery_vault.live_ledger VALUES('public-member',$1,'explicit-publication',$2) ON CONFLICT DO NOTHING",[JSON.stringify([id,claimed]),JSON.stringify({owner:id,other:claimed})]);
 }
 const row=(await c.query('SELECT to_jsonb(t) AS body FROM public."PublicCell" t WHERE "objectId"=$1',[id])).rows[0].body;
 await c.query("INSERT INTO recovery_vault.live_ledger VALUES('PublicCell',$1,'explicit-publication',$2)",[id,row]);
 return {objectId:id};
 });
 }
 };
}
module.exports={createPublication};
