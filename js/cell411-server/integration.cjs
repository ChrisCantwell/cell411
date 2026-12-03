const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {WebSocket}=require('ws');
const c=JSON.parse(fs.readFileSync('/etc/cell411-backend/config.json'));
const base='https://mail.getcell411.com/parse';
let ids=[],cellIds=[],alertId;
async function api(method,path,data,{master=false,session}={}) {
 const headers={'Content-Type':'application/json','X-Parse-Application-Id':c.appId,'X-Parse-Client-Key':c.clientKey};
 if(master)headers['X-Parse-Master-Key']=c.masterKey;
 if(session)headers['X-Parse-Session-Token']=session;
 const url=(master?'http://127.0.0.1:14411/parse':base)+path;
 const r=await fetch(url,{method,headers,...(data?{body:JSON.stringify(data)}:{})});
 const b=await r.json();if(!r.ok)throw new Error(path+': '+r.status+' '+b.error);return b;
}
(async()=>{
 const health=await fetch(base+'/health');assert.equal((await health.json()).status,'ok');console.log('PASS public HTTPS health');
 // Signup gate negatives first (they must pass even if later steps fail):
 // plain REST creates and forged signup context are refused, and the
 // master-key grandfather/import path still creates (then cleans up).
 for(const [label,extraHeaders] of [['plain REST create',{}],['forged signup context',{'X-Parse-Cloud-Context':JSON.stringify({signupCaptchaVerified:true})}]]){
  const name='gate-check-'+crypto.randomBytes(6).toString('hex')+'@example.invalid';
  const res=await fetch(base+'/users',{method:'POST',headers:{'Content-Type':'application/json','X-Parse-Application-Id':c.appId,'X-Parse-Client-Key':c.clientKey,...extraHeaders},body:JSON.stringify({username:name,password:crypto.randomBytes(24).toString('hex')})});
  assert.ok(!res.ok,label+' must not create an account');
 }
 const imported=await api('POST','/users',{username:'import-check-'+crypto.randomBytes(6).toString('hex')+'@example.invalid',password:crypto.randomBytes(24).toString('hex')},{master:true});
 assert.ok(imported.objectId);
 await api('DELETE','/users/'+imported.objectId,null,{master:true});
 console.log('PASS raw REST signup refused, forged signup context refused, master-key import works');
 const sessions=[];
 for(let n=0;n<2;n++){
  const username='deploy-check-'+crypto.randomBytes(6).toString('hex')+'@example.invalid',password=crypto.randomBytes(24).toString('hex');
  const signup=await api('POST','/functions/signUp',{username,password,email:username,firstName:'Deployment verification'});
  assert.equal(signup.result.success,true);ids.push(signup.result.user.objectId);
  const login=await api('GET','/login?'+new URLSearchParams({username,password}));assert.ok(login.sessionToken);sessions.push(login.sessionToken);
  assert.equal((await api('POST','/functions/checkLogin',{}, {session:login.sessionToken})).result,true);
  const where=JSON.stringify({owner:{__type:'Pointer',className:'_User',objectId:login.objectId}});
  const cells=await api('GET','/classes/PrivateCell?'+new URLSearchParams({where}),null,{session:login.sessionToken});
  assert.equal(cells.results.length,5);assert.equal(new Set(cells.results.map(x=>x.type)).size,5);cellIds.push(...cells.results.map(x=>x.objectId));
  const rel=await api('POST','/functions/relations',{}, {session:login.sessionToken});assert.ok(rel.result.rels);
 }
 console.log('PASS two fresh cloud registrations, REST logins, checkLogin, five private groups each, relations');
 const forbidden=await fetch(base+'/functions/setPassword',{method:'POST',headers:{'Content-Type':'application/json','X-Parse-Application-Id':c.appId,'X-Parse-Client-Key':c.clientKey},body:JSON.stringify({username:'nobody@example.invalid',password:'blocked'})});assert.ok(!forbidden.ok);
 const anonymous=await fetch(base+'/classes/PrivateCell',{headers:{'X-Parse-Application-Id':c.appId}});assert.ok(!anonymous.ok);
 const other=await api('GET','/classes/PrivateCell',null,{session:sessions[1]});assert.equal(other.results.length,5);
 console.log('PASS anonymous password reset denied, anonymous private-cell access denied, cross-account private cells hidden');
 const ws=new WebSocket('wss://mail.getcell411.com/parse/');
 const messages=[];
 const received=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('LiveQuery timeout')),15000);
  ws.on('open',()=>ws.send(JSON.stringify({op:'connect',applicationId:c.appId,clientKey:c.clientKey,sessionToken:sessions[0]})));
  ws.on('message',raw=>{
   const msg=JSON.parse(raw);messages.push(msg.op);
   if(msg.op==='connected')ws.send(JSON.stringify({op:'subscribe',requestId:1,query:{className:'Alert',where:{}},sessionToken:sessions[0]}));
   if(msg.op==='subscribed')resolve({timer});
   if(msg.op==='error')reject(new Error('LiveQuery error '+JSON.stringify(msg)));
  });ws.on('error',reject);
 });
 const {timer}=await received;
 const event=new Promise((resolve,reject)=>{ws.on('message',raw=>{const msg=JSON.parse(raw);if(msg.op==='create')resolve(msg.object);});setTimeout(()=>reject(new Error('no alert create event')),12000).unref();});
 const uuid=crypto.randomUUID();
 const payload={alert:{alertId:uuid,problemType:'General',location:{__type:'GeoPoint',latitude:0,longitude:0},note:'Deployment self-only verification; no push or external delivery'},audience:['allFriends']};
 const sent=await api('POST','/functions/sendAlert',payload,{session:sessions[0]});assert.equal(sent.result.success,true);alertId=sent.result.alertId;
 assert.equal((await event).objectId,alertId);clearTimeout(timer);ws.close();
 const again=await api('POST','/functions/sendAlert',payload,{session:sessions[0]});assert.equal(again.result.alertId,alertId);
 const invisible=await api('GET','/classes/Alert?'+new URLSearchParams({where:JSON.stringify({objectId:alertId})}),null,{session:sessions[1]});assert.equal(invisible.results.length,0);
 console.log('PASS public WSS LiveQuery alert create, self-only sendAlert, idempotent retry, unauthorized recipient cannot read alert');
 const nodemailer=require('nodemailer');
 const transport=nodemailer.createTransport({host:'127.0.0.1',port:587,secure:false,requireTLS:true,tls:{servername:'mail.getcell411.com'},auth:{user:c.smtpUser,pass:c.smtpPassword}});
 assert.equal(await transport.verify(),true);console.log('PASS authenticated TLS SMTP readiness; NO message sent');
 fs.writeFileSync('/root/cell411/backend-integration.json',JSON.stringify({verifiedAt:new Date().toISOString(),userIds:ids,cellIds,alertId,checks:12,externalEmailsSent:0},null,2));
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(async()=>{
 if(alertId)await api('DELETE','/classes/Alert/'+alertId,null,{master:true});
 for(const id of cellIds)await api('DELETE','/classes/PrivateCell/'+id,null,{master:true});
 for(const id of ids)await api('DELETE','/users/'+id,null,{master:true});
 console.log('Verification fixtures deleted; no recovery or historical data imported');
});
