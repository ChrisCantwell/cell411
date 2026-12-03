import assert from "node:assert/strict";
import fs from "node:fs/promises";
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||"playwright");
const base=process.env.BASE_URL||"https://app.cell411.test/";
const browser=await chromium.launch({executablePath:"/usr/bin/google-chrome",headless:true,args:["--no-sandbox"]});
const messages=[
 {objectId:"one",chatRoom:{objectId:"r1"},owner:{objectId:"f1"},text:"Fixture one",createdAt:"2026-12-03T10:00:00Z"},
 {objectId:"two",chatRoom:{objectId:"r1"},owner:{objectId:"f1"},text:"Fixture two",createdAt:"2026-12-03T10:01:00Z"},
 {objectId:"mine",chatRoom:{objectId:"r1"},owner:{objectId:"me"},text:"Outgoing fixture",createdAt:"2026-12-03T10:01:30Z"},
 {objectId:"three",chatRoom:{objectId:"r2"},owner:{objectId:"f2"},text:"Fixture three",createdAt:"2026-12-03T10:02:00Z"}
];
const read=new Set();let messageWrites=0,markCalls=0,countFails=true,markFails=false;
try{
 const context=await browser.newContext({viewport:{width:1200,height:850}});
 await context.addInitScript(()=>{
  localStorage.setItem("cell411-web-session",JSON.stringify({objectId:"me",email:"fixture@example.invalid",sessionToken:"fixture-only"}));
  Object.defineProperty(window,"Notification",{value:class{static permission="denied";static requestPermission(){throw Error("must not request permission for unread badge");}}});
  window.__sockets=[];window.WebSocket=class extends EventTarget{
   constructor(url){super();window.__sockets.push(this);}send(){}close(){}
  };
 });
 await context.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname.startsWith("/parse/")){
   const path=url.pathname.slice(7);
   if(path==="users/me")return route.fulfill({json:{objectId:"me",firstName:"Fixture",lastName:"Viewer",consented:true}});
   if(path==="functions/relations")return route.fulfill({json:{result:{objs:{
    f1:{objectId:"f1",firstName:"Friend",lastName:"One"},f2:{objectId:"f2",firstName:"Friend",lastName:"Two"},
    r1:{objectId:"r1",entityClass:"_User",entityId:"f1:me",participantIds:["f1","me"]},
    r2:{objectId:"r2",entityClass:"_User",entityId:"f2:me",participantIds:["f2","me"]}
   },rels:{"_User:friends:_User:objectId:me":["f1","f2"],"_User:connectedTo:ChatRoom:objectId:me":["r1","r2"]}}}});
   if(path==="functions/chatUnreadState"){
    if(countFails)return route.fulfill({status:401,json:{error:"unauthorized"}});
    const unread=messages.filter(m=>m.owner.objectId!=="me"&&!read.has(m.objectId));
    return route.fulfill({json:{result:{total:unread.length,rooms:{r1:unread.filter(m=>m.chatRoom.objectId==="r1").length,r2:unread.filter(m=>m.chatRoom.objectId==="r2").length}}}});
   }
   if(path==="functions/markChatRead"){
    markCalls++;
    if(markFails)return route.fulfill({status:400,json:{error:"This is not a valid Pointer"}});
    const body=req.postDataJSON();
    for(const id of body.messageIds){assert(messages.some(m=>m.objectId===id&&m.chatRoom.objectId===body.roomId));read.add(id);}
    return route.fulfill({json:{result:{success:true}}});
   }
   if(path==="functions/ensureChatRoom")return route.fulfill({json:{result:{roomId:req.postDataJSON().entityId==="f1"?"r1":"r2",name:"Private conversation"}}});
   if(path==="classes/ChatMsg"&&req.method()==="GET"){
    const where=JSON.parse(url.searchParams.get("where")||"{}");
    const rows=messages.filter(m=>m.chatRoom.objectId===where.chatRoom?.objectId).slice().reverse();
    return route.fulfill({json:{results:rows}});
   }
   if(path==="logout")return route.fulfill({json:{}});
   if(path.startsWith("classes/")&&req.method()==="GET")return route.fulfill({json:{results:[]}});
   messageWrites++;throw Error("Unexpected API/message write: "+path);
  }
  if(url.hostname==="app.cell411.test"){
   const file=url.pathname==="/"?"index.html":url.pathname.slice(1);
   return route.fulfill({contentType:/\.(mjs|js)$/.test(file)?"text/javascript":file.endsWith(".css")?"text/css":"text/html",body:await fs.readFile(new URL(file,import.meta.url))});
  }
  if(url.href.startsWith(base)&&["document","script","stylesheet"].includes(req.resourceType()))return route.continue();
  return route.abort();
 });
 const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(base);
 const badge=page.locator('.tabbar [data-chat-unread]');
 await page.waitForFunction(()=>document.querySelector('.tabbar [data-chat-unread]').textContent==="!");
 assert.equal(await page.locator("#chat-unread-error").getAttribute("hidden"),null,"count failure is visible, never silently zero");
 countFails=false;await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
 await page.waitForFunction(()=>document.querySelector('.tabbar [data-chat-unread]').textContent==="3");
 assert.equal(await badge.isVisible(),true);assert.equal(markCalls,0,"previews never mark messages read");
 assert.equal(await page.locator('.tabbar [data-panel="chat"]').getAttribute("aria-label"),"Chat, 3 unread messages");
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+"/chat-unread-desktop.png"});
 const chat=page.locator('.tabbar [data-panel="chat"]');await chat.click();
 await page.waitForFunction(()=>document.querySelector('#chats [data-room-unread="r1"]').textContent==="2");
 assert.equal(await page.locator('#chats [data-room-unread="r2"]').innerText(),"1");
 await page.locator('#chats button').filter({hasText:"Friend One"}).click();
 await page.waitForFunction(()=>document.querySelector('.tabbar [data-chat-unread]').textContent==="1");
 await page.locator('.tabbar [data-panel="friends"]').click();
 const before=markCalls;
 messages.push({objectId:"four",chatRoom:{objectId:"r1"},owner:{objectId:"f1"},text:"Incoming while another tab is selected",createdAt:"2026-12-03T10:03:00Z"});
 await page.evaluate(()=>window.__sockets.forEach(s=>s.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({op:"create",object:{objectId:"four"}})}))));
 await page.waitForFunction(()=>document.querySelector('.tabbar [data-chat-unread]').textContent==="2");
 assert.equal(markCalls,before,"hidden conversation must not acknowledge arrivals");
 await page.reload();
 await page.waitForFunction(()=>document.querySelector('.tabbar [data-chat-unread]').textContent==="2");
 await page.setViewportSize({width:390,height:844});
 assert.equal(await badge.isVisible(),true);
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:process.env.SCREENSHOT_DIR+"/chat-unread-mobile.png"});
 markFails=true;
 await chat.click();await page.locator('#chats button').filter({hasText:"Friend One"}).click();
 await page.waitForFunction(()=>!document.querySelector("#chat-read-error").hidden);
 assert((await page.locator("#chat-read-error").innerText()).includes("do not resend"));
 assert(!(await page.locator("#chat-status").innerText()).includes("Pointer"));
 assert.equal(await badge.textContent(),"2","failed acknowledgement must not clear unread state");
 markFails=false;await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
 await page.waitForFunction(()=>document.querySelector('.tabbar [data-chat-unread]').textContent==="1");
 await page.locator("#chat-back").click();
 await page.locator('#chats button').filter({hasText:"Friend Two"}).click();
 await page.waitForFunction(()=>document.querySelector('.tabbar [data-chat-unread]').hidden);
 assert.equal(messageWrites,0);assert.deepEqual(errors,[]);
 console.log("PASS: unread 3→1→2, disabled notifications, hidden-chat arrivals, reload persistence, mobile badge, final zero; no message writes.");
 await context.close();
}finally{await browser.close();}
