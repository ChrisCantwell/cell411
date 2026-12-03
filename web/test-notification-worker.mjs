import {test} from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs/promises";
const source=await fs.readFile(new URL("./chat-notifications-sw.js",import.meta.url),"utf8");
function fixture(){
 let binding={userId:"me",serverURL:"https://app.cell411.org/parse/",sessionToken:"fixture-only",appId:"fixture",clientKey:"fixture"};
 const handlers={},notifications=[],opened=[],posted=[],seen=new Set();let fetches=0,allowed=true,change=false;
 const store={get:async()=>binding,claim:async key=>{if(seen.has(key))return false;seen.add(key);return true;}};
 const client={url:"https://app.cell411.org/",focus:async()=>{},postMessage:data=>posted.push(data)};
 const self={Cell411PushStorage:store,addEventListener:(name,fn)=>handlers[name]=fn,
  registration:{scope:"https://app.cell411.org/",showNotification:async(title,options)=>notifications.push({title,...options})},
  clients:{claim:async()=>{},matchAll:async()=>[client],openWindow:async url=>opened.push(url)},skipWaiting:async()=>{}};
 vm.runInNewContext(source,{self,importScripts:()=>{},URL,AbortSignal,fetch:async()=>{
  fetches++;if(change)binding={...binding,userId:"other"};
  return {ok:allowed,json:async()=>({objectId:"msg",owner:{objectId:"friend"},chatRoom:{objectId:"room"}})};
 }});
 return {notifications,opened,posted,get fetches(){return fetches;},
  revoke(){allowed=false;},changeSession(){change=true;},logout(){binding=null;},
  async push(data={className:"ChatMsg",objectId:"msg",userId:"me"}){let done;handlers.push({data:{json:()=>data},waitUntil:p=>done=p});await done;},
  async click(data={messageId:"msg",userId:"me",serverURL:"https://app.cell411.org/parse/"}){let done;handlers.notificationclick({notification:{data,close:()=>{}},waitUntil:p=>done=p});await done;}
 };
}
test("authenticated incoming push shows only generic content and deduplicates object identity",async()=>{
 const f=fixture();await f.push();await f.push();assert.equal(f.notifications.length,1);
 assert.equal(f.notifications[0].body,"New chat message");
 assert(!JSON.stringify(f.notifications).includes("fixture-only"));
 assert.equal(f.fetches,2);
});
test("wrong user, revoked ACL, logout and concurrent account changes stay silent",async()=>{
 const wrong=fixture();await wrong.push({className:"ChatMsg",objectId:"msg",userId:"other"});assert.equal(wrong.fetches,0);
 const revoked=fixture();revoked.revoke();await revoked.push();assert.equal(revoked.notifications.length,0);
 const changed=fixture();changed.changeSession();await changed.push();assert.equal(changed.notifications.length,0);
 const out=fixture();out.logout();await out.push();assert.equal(out.notifications.length,0);
});
test("notification click focuses a same-origin app and routes identity only; logout ignores old clicks",async()=>{
 const f=fixture();await f.click();assert.equal(f.posted.length,1);assert.equal(f.posted[0].type,"open-chat-notification");
 assert.equal(f.posted[0].messageId,"msg");f.logout();await f.click();assert.equal(f.posted.length,1);
});
test("malformed push never fetches or notifies",async()=>{
 const f=fixture();await f.push({className:"ChatMsg",objectId:"../secret",userId:"me"});assert.equal(f.fetches,0);
});
