const fs=require('node:fs');
const http=require('node:http');
const express=require('express');
const {ParseServer}=require('parse-server');
const nodemailer=require('nodemailer');
const c=JSON.parse(fs.readFileSync('/etc/cell411-backend/config.json'));
const transport=nodemailer.createTransport({host:'127.0.0.1',port:587,secure:false,requireTLS:true,tls:{servername:'mail.getcell411.com'},auth:{user:c.smtpUser,pass:c.smtpPassword}});
const verifyMail=require('./cloud/lib/verifyMail.cjs');
const captcha=require('./cloud/lib/captcha.cjs');
const betaContact=require('./cloud/lib/betaContact.cjs');
const fromAddr='Cell411 <app@getcell411.com>';
const userAddr=user=>typeof user.get==='function'?String(user.get('email')||''):String((user&&user.email)||'');
const mailAdapter={
 sendMail:async options=>{await transport.sendMail({from:fromAddr,to:options.to,subject:options.subject,text:options.text,html:options.html});},
 sendVerificationEmail:async opts=>{const m=verifyMail.verificationEmail(opts);await transport.sendMail({from:fromAddr,to:userAddr(opts.user),subject:m.subject,text:m.text,html:m.html});},
 sendPasswordResetEmail:async opts=>{const m=verifyMail.passwordResetEmail(opts);await transport.sendMail({from:fromAddr,to:userAddr(opts.user),subject:m.subject,text:m.text,html:m.html});},
};
(async()=>{
 const api=new ParseServer({
 appId:c.appId,clientKey:c.clientKey,masterKey:c.masterKey,appName:'Cell411',
 databaseURI:c.databaseURI,serverURL:'http://127.0.0.1:14411/parse',
 publicServerURL:'https://mail.getcell411.com/parse',cloud:__dirname+'/cloud.cjs',
 liveQuery:{classNames:['Alert','Response','ChatMsg','Request','AdditionalNote','Update','RideRequest','RideResponse','AdditionalNote4Ride']},
 allowClientClassCreation:false,allowCustomObjectId:true,directAccess:false,
 masterKeyIps:['127.0.0.1','::1'],logLevel:'error',silent:true,
 enableAnonymousUsers:false,verifyUserEmails:true,emailVerifyTokenValidityDuration:7*24*60*60,emailVerifyTokenReuseIfValid:true,emailAdapter:mailAdapter,
 filesAdapter:new (require('@parse/fs-files-adapter'))({filesSubDirectory:'/var/lib/cell411-backend/files'}),
 enforcePrivateUsers:false,preventLoginWithUnverifiedEmail:true,
 maxUploadSize:'10mb',
 });
 await api.start();
 const app=express();app.disable('x-powered-by');app.set('trust proxy','loopback');app.use('/parse',api.app);
 app.post('/contact', express.json({limit:'16kb'}), async (req,res)=>{
  if(req.get('origin')!=='https://app.cell411.org'){res.status(403).json({accepted:false,error:'Please use the beta page.'});return;}
  try{
   const result=await betaContact.handle({body:req.body,ip:req.ip,verifyCaptcha:(token,ip)=>captcha.verifyCaptcha(token,ip),sendMail:mail=>transport.sendMail(mail)});
   res.status(result.status).json(result.body);
  }catch(_){console.error('beta-contact-failed');res.status(503).json({accepted:false,error:'Could not send just now. Please try again.'});}
 });
 const server=http.createServer(app);
 ParseServer.createLiveQueryServer(server,{logLevel:'error'});
 server.listen(14411,'127.0.0.1',()=>console.log('Cell411 backend listening on loopback:14411/parse'));
 async function stop(){server.close();await api.handleShutdown();process.exit(0);}
 process.on('SIGTERM',()=>stop().catch(()=>process.exit(1)));
})().catch(e=>{console.error(e.message);process.exit(1)});
