const fs=require('node:fs'),assert=require('node:assert/strict');
const c=JSON.parse(fs.readFileSync('/etc/cell411-backend/config.json'));
const headers={'Content-Type':'application/json','X-Parse-Application-Id':c.appId,'X-Parse-Master-Key':c.masterKey};
async function api(method,path,body){const r=await fetch('http://127.0.0.1:14411/parse'+path,{method,headers,body:body?JSON.stringify(body):undefined});assert.ok(r.ok);return r.json();}
(async()=>{
 const file='/root/cell411/backend-persistence.json';
 if(process.argv[2]==='seed'){const obj=await api('POST','/classes/Update',{marker:'backend-deployment-persistence-proof'});fs.writeFileSync(file,JSON.stringify(obj));console.log('Created deployment persistence canary');}
 else {const obj=JSON.parse(fs.readFileSync(file));assert.equal((await api('GET','/classes/Update/'+obj.objectId)).marker,'backend-deployment-persistence-proof');await api('DELETE','/classes/Update/'+obj.objectId);fs.unlinkSync(file);console.log('PASS database object survived backend restart; canary deleted');}
})().catch(e=>{console.error(e.message);process.exit(1)});
