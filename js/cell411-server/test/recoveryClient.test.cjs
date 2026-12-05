"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
test("opt-in client separates fresh signup and authenticated proof; capture email validates proof",async()=>{
 const {recoveryClient}=await import("../../../web/historical-recovery.mjs");
 const calls=[];
 const client=recoveryClient({cloud:async(...a)=>calls.push(a),signup:async a=>calls.push(["signup",a])});
 await client.begin("a@example.invalid","old");
 await client.fresh({email:"a@example.invalid",password:"new"});
 await client.confirm("x".repeat(43));
 assert.deepEqual(calls,[["beginHistoricalClaim",{email:"a@example.invalid",password:"old"}],["signup",{email:"a@example.invalid",password:"new"}],["confirmHistoricalClaim",{token:"x".repeat(43)}]]);
 const {historicalClaimEmail}=require("../cloud/lib/verifyMail.cjs");
 const mail=historicalClaimEmail({token:"x".repeat(43)});
 assert.match(mail.text,/15 minutes/);
 assert.match(mail.text,/Confirm your new/);
 assert.doesNotMatch(mail.html,/https?:|<img|<script/i);
 assert.throws(()=>historicalClaimEmail({token:"<script>"}));
});
