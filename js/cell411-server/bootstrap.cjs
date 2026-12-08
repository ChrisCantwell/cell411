const fs=require('node:fs');
const c=JSON.parse(fs.readFileSync('/etc/cell411-backend/config.json'));
const headers={'Content-Type':'application/json','X-Parse-Application-Id':c.appId,'X-Parse-Master-Key':c.masterKey};
async function api(method,path,body){const r=await fetch('http://127.0.0.1:14411/parse'+path,{method,headers,body:body?JSON.stringify(body):undefined});const b=await r.json();if(!r.ok)throw new Error(path+': '+JSON.stringify(b));return b;}
(async()=>{
 const schemas=await api('GET','/schemas');const existing=new Map(schemas.results.map(s=>[s.className,s]));
 for(const name of ['_User','PrivateCell','PublicCell','Alert','Request','ChatRoom','ChatMsg','Response','AdditionalNote','Update','PrivacyPolicy','RelationshipUpdate','RideRequest','RideResponse','DriverProfile','Review','AdditionalNote4Ride']){
  const path=__dirname+'/json-schema/'+name+'.json';
  let fields=fs.existsSync(path)?JSON.parse(fs.readFileSync(path)).fields:{};
  fields=Object.fromEntries(Object.entries(fields).filter(([k])=>!['objectId','createdAt','updatedAt','ACL','password','username','email','emailVerified','authData'].includes(k)));
  if(name==='Alert')fields.audience={type:'Array'};
  const known=existing.get(name);
  if(known)fields=Object.fromEntries(Object.entries(fields).filter(([k])=>!known.fields[k]));
  const auth={requiresAuthentication:true};
  const clp={find:auth,get:auth,count:auth,create:auth,update:auth,delete:auth,addField:auth};
  if(name==='PrivacyPolicy'){clp.find={'*':true};clp.get={'*':true};clp.count={'*':true};for(const k of ['create','update','delete','addField'])clp[k]={};}
  // Ride domain rows are written only by vetted cloud functions, never directly.
  if(['RideRequest','RideResponse','DriverProfile','Review','AdditionalNote4Ride'].includes(name)){
   for(const k of ['create','update','delete','addField'])clp[k]={};
  }
  if(name==='_User'){
   await api(known?'PUT':'POST','/schemas/'+name,{className:name,fields});
  }else await api(known?'PUT':'POST','/schemas/'+name,{className:name,fields,classLevelPermissions:clp});
  console.log('Schema ready: '+name);
 }
})().catch(e=>{console.error(e.message);process.exit(1)});
