"use strict";
// Same database/transaction as Parse. SHARE locks conflict with INSERT/UPDATE/DELETE
// ROW EXCLUSIVE locks, serializing signup and verification against claim decisions.
// This coarse correctness-first lock needs throughput review before rollout.
async function readAccounts(client) {
 await client.query('LOCK TABLE public."_User" IN SHARE MODE');
 return (await client.query('SELECT "objectId" AS id,email,"emailVerified", EXTRACT(EPOCH FROM "createdAt")::float8 * 1000 AS "createdAt" FROM public."_User"')).rows;
}
module.exports={readAccounts};
// Current blocking decisions override historical relationship restoration.
async function blockReader(client){
 const name='public."_Join:spamUsers:_User"';
 if(!(await client.query('SELECT to_regclass($1) AS present',[name])).rows[0].present)return async()=>false;
 await client.query('LOCK TABLE public."_Join:spamUsers:_User" IN SHARE ROW EXCLUSIVE MODE');
 return async(a,b)=>(await client.query('SELECT 1 FROM public."_Join:spamUsers:_User" WHERE ("owningId"=$1 AND "relatedId"=$2) OR ("owningId"=$2 AND "relatedId"=$1) LIMIT 1',[a,b])).rows.length>0;
}
module.exports.blockReader=blockReader;
