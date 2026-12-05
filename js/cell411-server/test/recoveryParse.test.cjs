"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {Pool}=require("pg"),http=require("node:http"),express=require("express");
// Disable default logger before Parse imports it; keep synthetic logs out of Git.
require("parse-server/lib/defaults").default.logsFolder=null;
const {ParseServer}=require("parse-server");
const {initialize,createStore,empty}=require("../cloud/lib/recoveryPostgres.cjs");
const {readAccounts}=require("../cloud/lib/recoveryAccounts.cjs");
const {createRecovery}=require("../cloud/lib/historicalRecovery.cjs");
const {install}=require("../cloud/lib/recoveryEndpoints.cjs");
test("real Parse HTTP/session/capture recovery journey on synthetic PostgreSQL",async()=>{
 const host=process.env.RECOVERY_TEST_SOCKET;
 if(!host)throw Error("explicit isolated socket required");
 const admin=new Pool({host,user:"postgres",database:"postgres"});
 assert.equal((await admin.query("SELECT current_setting('cluster_name') AS name")).rows[0].name,"cell411-reclamation-synthetic","refuse non-synthetic cluster");
 await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='recovery_parse' AND pid<>pg_backend_pid()");
 await admin.query("DROP DATABASE IF EXISTS recovery_parse");
 await admin.query("CREATE DATABASE recovery_parse");
 const pool=new Pool({host,user:"postgres",database:"recovery_parse"});
 const material=require("../cloud/lib/recoveryMaterialize.cjs");
 const captured=[];
 let server,api,started=false,originalFetch=global.fetch,outboundDenied=0;
 try{
 await initialize(pool);await material.initialize(pool);
 const state=empty();state.identities=[{id:"historical",email:"claim@example.invalid",hash:"synthetic"},{id:"historical-b",email:"b@example.invalid",hash:"synthetic"},{id:"historical-ui",email:"ui@example.invalid",hash:"synthetic"}];
 state.groups=[{id:"old-group",owner:"historical",kind:"private",name:"Recovered private"}];state.groups.push({id:"ui-public",owner:"historical-ui",kind:"public",name:"UI hidden group"},{id:"old-family",owner:"historical",kind:"private",name:"Family",type:1},{id:"public-old",owner:"historical",kind:"public",name:"Hidden public",location:"MUST NOT COPY",media:"MUST NOT COPY"},{id:"edited-group",owner:"historical",kind:"private",name:"Later edited"},{id:"rollback-group",owner:"historical",kind:"private",name:"Rollback only"});state.friends=[["historical","historical-b"],["historical","historical-ui"]];state.memberships=[["old-group","historical-b"],["old-group","historical-ui"],["public-old","historical-b"],["public-old","historical-ui"]];
 await pool.query("UPDATE recovery_vault.state SET body=$1",[state]);
 const store=createStore({pool,readAccounts,onCommit:material.materializer("synthetic-batch")});
 const publication=require("../cloud/lib/recoveryPublication.cjs").createPublication({store});
 const recovery=createRecovery({store,dummyHash:"dummy",compare:async(p,h)=>p==="old-password"&&h==="synthetic"});
 const app=express();server=http.createServer(app);
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const base="http://127.0.0.1:"+server.address().port+"/parse";
 global.fetch=(url,options)=>{
 if(new URL(String(url)).origin!==new URL(base).origin&&!/^http:\/\/127\.0\.0\.1:\d+\/json\/list$/.test(String(url))){outboundDenied++;throw Error("outbound network denied in rehearsal");}
 return originalFetch(url,options);
 };
 api=new ParseServer({appId:"isolated",masterKey:"synthetic-test-only",
 filesAdapter:{createFile:async()=>{throw Error("files disabled");},deleteFile:async()=>{},getFileData:async()=>{throw Error("files disabled");},getFileLocation:()=>{throw Error("files disabled");}},databaseAdapter:new (require("parse-server/lib/Adapters/Storage/Postgres/PostgresStorageAdapter").PostgresStorageAdapter)({uri:"postgres://postgres@localhost/recovery_parse",databaseOptions:{host}}),serverURL:base,publicServerURL:base,appName:"Synthetic",directAccess:false,verifyUserEmails:true,preventLoginWithUnverifiedEmail:true,
 emailAdapter:{sendMail:async()=>{},sendVerificationEmail:async o=>captured.push(o),sendPasswordResetEmail:async o=>captured.push(o)},
 cloud:Parse=>{
  global.Parse=Parse;global.PrivateCell=Parse.Object.extend("PrivateCell");
  const captcha=require("../cloud/lib/captcha.cjs");
  // Synthetic provider only; production verifier remains untouched in its module.
  captcha.requireParam=async params=>{if(params.captchaToken!=="synthetic-pass")throw Error("captcha denied");};
  process.env.CELL411_OFFLINE_REHEARSAL="1";
  if(process.env.RECOVERY_REVIEW_CLOUD){
   const review=require("node:path").resolve(process.env.RECOVERY_REVIEW_CLOUD);
   // Exact captured serving modules, with only test-boundary substitutions:
   // synthetic CAPTCHA, fixed token-strip candidate and disabled startup timers.
   const remoteCaptcha=require(require("node:path").join(review,"cloud/lib/captcha.cjs"));
   remoteCaptcha.requireParam=captcha.requireParam;remoteCaptcha.strip=captcha.strip;
   const interval=global.setInterval,timeout=global.setTimeout;
   try{global.setInterval=global.setTimeout=()=>({unref(){}});require(require("node:path").join(review,"cloud.cjs"));}
   finally{global.setInterval=interval;global.setTimeout=timeout;}
  }else require("../cloud.cjs");
  install(Parse,{enabled:true,recovery,publication});
 },logsFolder:null,logLevel:"error",silent:true});
 await api.start();started=true;app.use("/parse",api.app);
 const call=async(method,path,data,session,context)=>{
 const r=await fetch(base+path,{method,headers:{"X-Parse-Application-Id":"isolated","Content-Type":"application/json",...(context?{"X-Parse-Cloud-Context":JSON.stringify(context)}:{}),...(session==="MASTER"?{"X-Parse-Master-Key":"synthetic-test-only"}:session?{"X-Parse-Session-Token":session}:{})},...(data?{body:JSON.stringify(data)}:{})});
 return {status:r.status,body:await r.json()};
 };
 // Create a non-historical synthetic user to initialize the real _User schema.
 let r=await call("POST","/users",{username:"unrelated@example.invalid",email:"unrelated@example.invalid",password:"new-password"},"MASTER");
 assert.equal(r.status,201);
 for(let i=0;i<100&&!captured.find(o=>o.user.get("email")==="unrelated@example.invalid");i++)await new Promise(r=>setTimeout(r,10));
 await fetch(captured.find(o=>o.user.get("email")==="unrelated@example.invalid").link);
 const unrelated=(await call("GET","/login?username=unrelated%40example.invalid&password=new-password")).body.sessionToken;
 assert.ok(unrelated);
 assert.equal((await call("POST","/schemas/PrivateCell",{className:"PrivateCell",fields:{name:{type:"String"},type:{type:"Number"},chatRoom:{type:"Pointer",targetClass:"ChatRoom"},owner:{type:"Pointer",targetClass:"_User"},members:{type:"Relation",targetClass:"_User"}}},"MASTER")).status,200);
 assert.equal((await call("POST","/schemas/PublicCell",{className:"PublicCell",fields:{name:{type:"String"},description:{type:"String"},category:{type:"String"},location:{type:"GeoPoint"},owner:{type:"Pointer",targetClass:"_User"},members:{type:"Relation",targetClass:"_User"}}},"MASTER")).status,200);
 assert.equal((await call("PUT","/schemas/_User",{fields:{friends:{type:"Relation",targetClass:"_User"},spamUsers:{type:"Relation",targetClass:"_User"}}},"MASTER")).status,200);
 // Precreate current reviewed schemas so the complete production cloud can query
 // graph/chat/request surfaces without class creation or any historical import.
 for(const name of ["Alert","Request","Response","ChatRoom","ChatMsg","AdditionalNote","Update","RelationshipUpdate"]){
 const schemaPath=require("node:path").join(__dirname,"../json-schema/"+name+".json");
 let fields=require("node:fs").existsSync(schemaPath)?JSON.parse(require("node:fs").readFileSync(schemaPath)).fields:{};
 fields=Object.fromEntries(Object.entries(fields).filter(([k])=>!["objectId","createdAt","updatedAt","ACL"].includes(k)));
 if(name==="Alert")fields.audience={type:"Array"};
 assert.equal((await call("POST","/schemas/"+name,{className:name,fields},"MASTER")).status,200);
 }
 assert.equal((await call("POST","/functions/beginHistoricalClaim",{email:"claim@example.invalid",password:"old-password"})).status,200);
 const vault=(await pool.query("SELECT body FROM recovery_vault.state")).rows[0].body;
 assert.equal(vault.outbox.length,1);
 const token=vault.outbox[0].token;
 assert.equal((await call("POST","/users",{username:"bypass@example.invalid",password:"new-password"})).status,400);
 r=await call("POST","/functions/signUp",{username:"claim@example.invalid",email:"claim@example.invalid",password:"new-password",captchaToken:"synthetic-pass"});
 assert.equal(r.status,200);assert.equal(r.body.result.success,true);const user=r.body.result.user;
 assert.equal((await call("POST","/functions/confirmHistoricalClaim",{token})).status,400);
 assert.equal((await call("POST","/functions/confirmHistoricalClaim",{token},user.sessionToken)).status,400);
 assert.equal((await call("GET","/login?username=claim%40example.invalid&password=new-password")).status,400);
 for(let i=0;i<100&&!captured.find(o=>o.user.get("email")==="claim@example.invalid");i++)await new Promise(r=>setTimeout(r,10));
 const mail=captured.filter(o=>o.user.get("email")==="claim@example.invalid").at(-1);
 
 assert.ok(mail&&mail.link);
 
 const verification=await fetch(mail.link,{redirect:"manual"});
 assert.match(await verification.text(),/Email verified!/);assert.ok(verification.status<400);assert.doesNotMatch(verification.headers.get("location")||"",/invalid|error/,"synthetic confirmation redirect must succeed");
 r=await call("GET","/login?username=claim%40example.invalid&password=new-password");
 assert.equal(r.status,200,JSON.stringify(r.body));
 const session=r.body.sessionToken;
 r=await call("POST","/functions/confirmHistoricalClaim",{token,accountId:"attacker"},session);
 assert.equal(r.status,200);assert.equal(r.body.result.accountId,user.objectId);
 assert.equal((await call("POST","/functions/confirmHistoricalClaim",{token},session)).status,400);
 assert.equal((await pool.query("SELECT body->'claims' AS claims FROM recovery_vault.state")).rows[0].claims.historical.accountId,user.objectId);
 assert.equal((await call("GET","/classes/PublicCell",null,unrelated)).body.results.length,0);
 const hidden=await call("POST","/functions/listHistoricalPublicGroups",{},session);
 assert.equal(hidden.body.result.length,1);
 assert.equal((await call("POST","/functions/listHistoricalPublicGroups",{},unrelated)).body.result.length,0);
 assert.equal((await call("POST","/functions/publishHistoricalGroup",{historicalId:"public-old"},session)).status,400);
 const freshPublication={historicalId:"public-old",name:"Explicitly published",description:"Fresh owner description",category:require("../cloud/lib/modelUtils.cjs").PUBLIC_CELL_CATEGORIES[0],latitude:10,longitude:20};
 assert.equal((await call("POST","/functions/publishHistoricalGroup",freshPublication,unrelated)).status,400);
 assert.equal((await call("POST","/functions/publishHistoricalGroup",freshPublication,session)).status,200);
 const visible=await call("GET","/classes/PublicCell",null,unrelated);
 assert.equal(visible.body.results.length,1);assert.equal(visible.body.results[0].location.latitude,10);
 const ownGroups=await call("GET","/classes/PrivateCell",null,session);
 assert.equal(ownGroups.body.results.length,8);
 assert.equal(ownGroups.body.results.filter(g=>g.name==="Family").length,1);
 assert.equal((await call("GET","/classes/PrivateCell",null,unrelated)).body.results.length,0);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public."_Join:friends:_User"')).rows[0].n,0);
 const graph=await call("POST","/functions/relations",{},session);
 assert.equal(graph.status,200);assert.equal(JSON.stringify(graph.body).includes("historical-b"),false);
 assert.equal((await call("POST","/functions/listHistoricalPublicGroups",{},unrelated)).body.result.length,0);

 await call("POST","/functions/beginHistoricalClaim",{email:"b@example.invalid",password:"old-password"});
 const tokenB=(await pool.query("SELECT body FROM recovery_vault.state")).rows[0].body.outbox.at(-1).token;
 const b=await call("POST","/functions/signUp",{username:"b@example.invalid",email:"b@example.invalid",password:"new-password",captchaToken:"synthetic-pass"});
 assert.equal(b.status,200);assert.equal(b.body.result.success,true);
 for(let i=0;i<100&&!captured.find(o=>o.user.get("email")==="b@example.invalid");i++)await new Promise(r=>setTimeout(r,10));
 await fetch(captured.find(o=>o.user.get("email")==="b@example.invalid").link,{redirect:"manual"});
 const bLogin=await call("GET","/login?username=b%40example.invalid&password=new-password");
 assert.equal((await call("POST","/functions/confirmHistoricalClaim",{token:tokenB},bLogin.body.sessionToken)).status,200);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public."_Join:friends:_User"')).rows[0].n,2);
 assert.equal((await call("GET","/classes/PrivateCell",null,bLogin.body.sessionToken)).body.results.length,6);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public."_Join:members:PublicCell"')).rows[0].n,1,"published membership waits for member claim");
 // Exercise actual full-cloud chat ACLs and later user friendship removal.
 const opened=await call("POST","/functions/ensureChatRoom",{entityClass:"PrivateCell",entityId:material.idFor("PrivateCell","old-group")},session);
 assert.equal(opened.status,200);const roomId=opened.body.result.roomId;
 assert.equal((await call("GET","/classes/ChatRoom/"+roomId,null,bLogin.body.sessionToken)).status,200);
 assert.equal((await call("GET","/classes/ChatRoom/"+roomId,null,unrelated)).status,404);
 // Local candidate must ignore a forged privileged context. Captured serving code
 // is exercised with normal context; the discovered context fix is not deployed.
 const removal={friends:{__op:"RemoveRelation",objects:[{__type:"Pointer",className:"_User",objectId:b.body.result.user.objectId}]}};
 const removedFriend=await call("PUT","/users/"+user.objectId,removal,session,process.env.RECOVERY_REVIEW_CLOUD?{}:{friendMirror:true});assert.equal(removedFriend.status,200,JSON.stringify(removedFriend.body));
 assert.equal((await call("GET","/classes/ChatRoom/"+roomId,null,bLogin.body.sessionToken)).status,404);
 await createStore({pool,readAccounts,onCommit:material.materializer("synthetic-batch")}).transaction(async()=>{});
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public."_Join:friends:_User"')).rows[0].n,0);
 // Real headless Chrome exercises the opt-in DOM forms and actual client module.
 app.use("/web",express.static(require("node:path").resolve(__dirname,"../../../web")));
 app.get("/synthetic-capture",async(req,res)=>{
 const body=(await pool.query("SELECT body FROM recovery_vault.state")).rows[0].body;
 const proof=body.outbox.find(o=>o.email==="ui@example.invalid")?.token;
 const link=captured.find(o=>o.user.get("email")==="ui@example.invalid")?.link;
 if(proof&&link){
 const account=(await pool.query('SELECT "objectId" AS id FROM public."_User" WHERE email=$1',["ui@example.invalid"])).rows[0];
 if(account)await pool.query('INSERT INTO public."_Join:spamUsers:_User"("owningId","relatedId") VALUES($1,$2) ON CONFLICT DO NOTHING',[body.claims.historical.accountId,account.id]);
 }
 res.json({proof,link});
 });
 app.get("/synthetic-ui",(req,res)=>res.type("html").send(`<!doctype html><main id="root"></main><script type="module">
 import {mountJourney} from "/web/recovery-journey.mjs";
 mountJourney(document.querySelector("main"),{recoveryEnabled:true,serverURL:${JSON.stringify(base+"/")},appId:"isolated"},{captchaToken:()=>"synthetic-pass"});
 const wait=async fn=>{for(let i=0;i<1000;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error("UI timeout");};
 const fill=(id,values)=>{const f=document.getElementById(id);for(const [k,v]of Object.entries(values))f.elements[k].value=v;return f;};
 try{
 let f=fill("claim-begin",{email:"ui@example.invalid",password:"old-password"});f.requestSubmit();
 await wait(()=>f.querySelector('[role="status"]').textContent.includes("check your email"));
 f=fill("claim-fresh",{email:"ui@example.invalid",password:"new-password"});
 let settled=new Promise(r=>f.addEventListener("recovery-settled",r,{once:true}));f.requestSubmit();await settled;
 if(!f.querySelector('[role="status"]').textContent.includes("Confirm the new"))throw Error("signup UI failed");
 let cap;for(let i=0;i<1000;i++){cap=await(await fetch("/synthetic-capture")).json();if(cap.proof&&cap.link)break;await new Promise(r=>setTimeout(r,10));}
 await fetch(cap.link);
 f=fill("claim-confirm",{email:"ui@example.invalid",password:"new-password",token:cap.proof});
 settled=new Promise(r=>f.addEventListener("recovery-settled",r,{once:true}));f.requestSubmit();await settled;
 if(!f.querySelector('[role="status"]').textContent.includes("reclaimed"))throw Error("claim UI failed");
 if(f.elements.password.value||f.elements.token.value)throw Error("credentials retained");
 f=fill("claim-public-load",{email:"ui@example.invalid",password:"new-password"});
 settled=new Promise(r=>f.addEventListener("recovery-settled",r,{once:true}));f.requestSubmit();await settled;
 if(!f.querySelector('[role="status"]').textContent.includes("Choose a group"))throw Error("publication list UI failed");
 f=fill("claim-public-publish",{email:"ui@example.invalid",password:"new-password",historicalId:"ui-public",name:"Fresh UI public name",description:"Fresh UI description",category:"Activism",latitude:"11",longitude:"21"});
 f.elements.consent.checked=true;settled=new Promise(r=>f.addEventListener("recovery-settled",r,{once:true}));f.requestSubmit();await settled;
 if(!f.querySelector('[role="status"]').textContent.includes("explicitly published"))throw Error("publication UI failed");
 if(f.elements.password.value)throw Error("publication password retained");
 document.body.dataset.result="PASS";
 }catch(e){document.body.dataset.result="FAIL";document.body.dataset.reason=e.message;}
 </script>`));
 const browser=await require("./recoveryBrowser.cjs")(base.replace("/parse","/synthetic-ui"));
 assert.equal(browser.result,"PASS",JSON.stringify(browser));
 assert.equal((await pool.query("SELECT body->'claims'->'historical-ui' IS NOT NULL AS ok FROM recovery_vault.state")).rows[0].ok,true);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public."_Join:friends:_User"')).rows[0].n,0,"current block prevents historical friendship resurrection");
 // Real SQL lock excludes concurrent signup writes until the claim snapshot ends.
 const c=await pool.connect();await c.query("BEGIN");await readAccounts(c);
 const writer=await pool.connect();await writer.query("SET lock_timeout='100ms'");
 await assert.rejects(writer.query('UPDATE public."_User" SET "updatedAt"=now() WHERE "objectId"=$1',[user.objectId]),/lock timeout/);
 writer.release();await c.query("ROLLBACK");c.release();
 assert.equal((await call("POST","/schemas/SyntheticReference",{className:"SyntheticReference",fields:{group:{type:"Pointer",targetClass:"PrivateCell"}}},"MASTER")).status,200);
 await call("POST","/classes/SyntheticReference",{group:{__type:"Pointer",className:"PrivateCell",objectId:material.idFor("PrivateCell","old-group")}},"MASTER");
 await pool.query('UPDATE public."PrivateCell" SET name=\'User later edit\' WHERE "objectId"=$1',[material.idFor("PrivateCell","edited-group")]);
 const rolled=await material.rollbackGroups(pool,"synthetic-batch");
 assert.deepEqual(rolled.removed,[material.idFor("PrivateCell","rollback-group")]);
 assert.equal(rolled.retained.length,2);
 assert.equal(rolled.friendshipsRetained,true);
 assert.equal(outboundDenied,0,"no provider delivery attempted by full hooks");
 const queues=(await pool.query("SELECT to_regclass('public.\"PushDelivery\"') AS name")).rows[0].name;
 if(queues)assert.equal((await pool.query('SELECT count(*)::int AS n FROM public."PushDelivery"')).rows[0].n,0,"claim emitted no push jobs");
 await createStore({pool,readAccounts,onCommit:material.materializer("synthetic-batch")}).transaction(async()=>{});
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public."PrivateCell" WHERE "objectId"=$1',[material.idFor("PrivateCell","rollback-group")])).rows[0].n,0);
 }catch(e){console.error("synthetic journey failed",e.message);throw e;}finally{
 if(server)server.closeAllConnections();
 if(started){api.server=server;await api.handleShutdown();}
 if(server && !started)await new Promise(r=>server.close(r));
 global.fetch=originalFetch;
 delete process.env.CELL411_OFFLINE_REHEARSAL;
 await pool.end();await admin.end();
 }
});
