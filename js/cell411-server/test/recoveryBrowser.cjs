"use strict";
const fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path");
const {spawn}=require("node:child_process");
const {WebSocket}=require("ws");
// Own a fresh browser process group/profile; never attach to an operator browser.
module.exports=async function journey(url){
 const profile=await fs.mkdtemp(path.join(os.tmpdir(),"cell411-recovery-cdp-"));
 const child=spawn("/usr/bin/google-chrome",["--headless","--disable-gpu","--disable-dev-shm-usage","--disable-extensions","--disable-background-networking","--disable-component-update","--disable-sync","--no-first-run","--no-default-browser-check","--remote-debugging-port=0","--remote-debugging-address=127.0.0.1","--user-data-dir="+profile,"about:blank"],{detached:true,stdio:"ignore"});
 let ws;
 try{
 let port;for(let i=0;i<100;i++){try{port=(await fs.readFile(path.join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0];break;}catch(_){await new Promise(r=>setTimeout(r,50));}}
 if(!port)throw Error("isolated Chrome did not expose its debugging endpoint");
 const pages=await(await fetch("http://127.0.0.1:"+port+"/json/list")).json();
 ws=new WebSocket(pages.find(p=>p.type==="page").webSocketDebuggerUrl);
 await new Promise((r,j)=>{ws.once("open",r);ws.once("error",j);});
 let seq=0;const pending=new Map();const history=[];let loaded,loaderId;const loads=new Set();
 ws.on("message",buffer=>{const m=JSON.parse(buffer);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message+" "+JSON.stringify(history))):p.resolve(m.result);}if(m.method==="Page.frameNavigated"){const u=new URL(m.params.frame.url);history.push({path:u.pathname,queryKeys:[...u.searchParams.keys()]});}if(m.method==="Runtime.exceptionThrown")history.push({exception:m.params.exceptionDetails.text});if(m.method==="Page.lifecycleEvent"&&m.params.name==="load"){loads.add(m.params.loaderId);if(m.params.loaderId===loaderId)loaded?.();}});
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 await call("Runtime.enable");await call("Page.enable");await call("Page.setLifecycleEventsEnabled",{enabled:true});
 const load=new Promise((r,j)=>{const t=setTimeout(()=>j(Error("synthetic page load timeout")),10000);loaded=()=>{clearTimeout(t);r();};});
 const nav=await call("Page.navigate",{url});loaderId=nav.loaderId;if(loads.has(loaderId))loaded();await load;
 const result=await call("Runtime.evaluate",{awaitPromise:true,returnByValue:true,expression:`new Promise(resolve=>{const end=()=>resolve({result:document.body.dataset.result||"TIMEOUT",reason:document.body.dataset.reason||"",statuses:[...document.querySelectorAll('[role="status"]')].map(e=>e.textContent)});if(document.body.dataset.result)return end();const o=new MutationObserver(()=>{if(document.body.dataset.result){o.disconnect();end();}});o.observe(document.body,{attributes:true});setTimeout(()=>{o.disconnect();end();},15000);})`});
 return result.result.value;
 }finally{
 ws?.close();
 const exit=new Promise(r=>child.once("exit",r));
 try{process.kill(-child.pid,"SIGTERM");}catch(_){}
 await Promise.race([exit,new Promise(r=>setTimeout(r,1000))]);
 try{process.kill(-child.pid,"SIGKILL");}catch(_){}
 await fs.rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
};
