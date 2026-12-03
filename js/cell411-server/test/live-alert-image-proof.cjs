// Explicit operational canary, not part of the unit-test glob. Creates only synthetic accounts.
// Run on the backend host with its private config path; never prints tokens or credentials.
const fs=require('node:fs'), assert=require('node:assert/strict'), crypto=require('node:crypto');
async function main(){
  if(process.env.ALLOW_LIVE_CANARY!=='1') throw new Error('Set ALLOW_LIVE_CANARY=1 for the synthetic live proof');
  const c=JSON.parse(fs.readFileSync(process.env.CELL411_CONFIG));
  const root=process.env.CELL411_URL || 'http://127.0.0.1:14411/parse/';
  const ids=[], sessions=[];
  const pointer=id=>({__type:'Pointer',className:'_User',objectId:id});
  async function raw(path,{method='GET',body,token,master=false}={}){
    const headers={'X-Parse-Application-Id':c.appId,'Content-Type':'application/json'};
    if(c.clientKey)headers['X-Parse-Client-Key']=c.clientKey;
    if(token)headers['X-Parse-Session-Token']=token;
    if(master)headers['X-Parse-Master-Key']=c.masterKey;
    const response=await fetch(root+path,{method,headers,body:body?JSON.stringify(body):undefined});
    return {status:response.status,data:await response.json().catch(()=>({}))};
  }
  async function call(path,options){const r=await raw(path,options);if(r.status>=400)throw new Error(`Canary ${path.split('?')[0]} failed (${r.status}): ${r.data.error||'unknown'}`);return r.data;}
  try{
    const stamp=crypto.randomUUID().slice(0,8);
    for(const name of ['owner','recipient','stranger']){
      const email=`alert-image-${name}-${stamp}@example.com`;
      const result=(await call('functions/signUp',{method:'POST',body:{username:email,email,password:crypto.randomUUID()}})).result;
      assert(result.success && result.user.sessionToken);sessions.push(result.user);ids.push(result.user.objectId);
    }
    const [owner,recipient,stranger]=sessions;
    for(const [from,to] of [[owner,recipient],[recipient,owner]])
      assert.notEqual((await call('functions/sendRequest',{method:'POST',token:from.sessionToken,body:{type:'FriendRequest',objectId:to.objectId}})).result.success,false);
    const imageData=fs.readFileSync(process.env.CELL411_TEST_JPEG).toString('base64');
    const alertId=crypto.randomUUID();
    const payload={alert:{alertId,problemType:'General',note:'synthetic private image canary',location:{__type:'GeoPoint',latitude:42,longitude:-83},imageData},audience:['allFriends']};
    const first=(await call('functions/sendAlert',{method:'POST',token:owner.sessionToken,body:payload})).result;
    assert.equal(first.count,2);assert.equal(first.alertId,alertId);
    const alert=await call('classes/Alert/'+alertId,{token:recipient.sessionToken});
    assert.equal(alert.owner.objectId,owner.objectId);assert.equal(alert.imageExpired,false);
    const bytes=Buffer.from(alert.imageData,'base64');assert.equal(bytes[0],255);assert.equal(bytes[1],216);assert(bytes.length<=500*1024);
    assert(alert.imageExpiresAt.iso);assert(!alert.photo);assert(!alert.image);
    assert(!alert.ACL['*']);assert(alert.ACL[recipient.objectId].read);assert(!alert.ACL[recipient.objectId].write);
    for(const token of [stranger.sessionToken,undefined])assert((await raw('classes/Alert/'+alertId,{token})).status>=400,'stranger/anonymous read denied');
    assert((await raw('classes/Alert/'+alertId,{method:'PUT',token:owner.sessionToken,body:{ACL:{'*':{read:true},[owner.objectId]:{read:true,write:true}}}})).status>=400,'owner cannot publicize image ACL');
    assert((await raw('classes/Alert/'+alertId,{method:'PUT',token:owner.sessionToken,body:{imageData}})).status>=400,'owner cannot replace image outside sendAlert');
    const retry=(await call('functions/sendAlert',{method:'POST',token:owner.sessionToken,body:payload})).result;
    assert.equal(retry.alertId,first.alertId);
    const list=await call('classes/Alert?where='+encodeURIComponent(JSON.stringify({objectId:alertId})),{token:owner.sessionToken});assert.equal(list.results.length,1);
    const bad=await raw('functions/sendAlert',{method:'POST',token:owner.sessionToken,body:{...payload,alert:{...payload.alert,alertId:crypto.randomUUID(),imageData:'bm90IGFuIGltYWdl'}}});assert(bad.status>=400);
    console.log(JSON.stringify({privatePhoto:true,recipientRead:true,strangerDenied:true,anonymousDenied:true,publicAclDenied:true,directImageEditDenied:true,retryDeduplicated:true,invalidImageDenied:true,storedBytes:bytes.length}));
  }finally{
    // Delete only rows belonging to the generated test-account IDs, using host-held credentials.
    let failures=0;
    for(const name of ['ChatMsg','ChatRoom','Request','Alert','PrivateCell','_Session']){
      const field=name==='_Session'?'user':'owner';
      const where={ [field]:{$in:ids.map(pointer)} };
      const rows=(await call('classes/'+name+'?limit=1000&where='+encodeURIComponent(JSON.stringify(where)),{master:true})).results||[];
      for(const row of rows){try{await call('classes/'+name+'/'+row.objectId,{method:'DELETE',master:true});}catch{failures++;}}
    }
    for(const id of ids){try{await call('users/'+id,{method:'DELETE',master:true});}catch{failures++;}}
    if(failures)throw new Error(`Canary cleanup incomplete: ${failures} rows; inspect synthetic accounts only`);
    console.log('Synthetic accounts and owned records cleaned up.');
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
