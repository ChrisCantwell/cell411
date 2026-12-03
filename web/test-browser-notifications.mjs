// Rendered opt-in/setup/click/logout proof with synthetic browser/provider APIs.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base=process.env.BASE_URL || "https://app.cell411.test/";
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"/usr/bin/google-chrome",headless:true,args:["--no-sandbox"]});
try{
 for(const denied of [false,true]){
  const context=await browser.newContext();
  const errors=[];let registrations=0,removals=0,messages=0;
  await context.addInitScript(({denied})=>{
    localStorage.setItem("cell411-web-session",JSON.stringify({objectId:"me",email:"me@example.invalid",sessionToken:"synthetic-only"}));
    window.WebSocket=class extends EventTarget{send(){}close(){}};
    let permission=denied?"denied":"default";
    window.__permissionPrompts=0;window.__unsubscribed=false;
    Object.defineProperty(window,"Notification",{value:class {
      static get permission(){return permission;}
      static async requestPermission(){window.__permissionPrompts++;permission="granted";return permission;}
    }});
    Object.defineProperty(window,"PushManager",{value:class{}});
    const registration={pushManager:{getSubscription:async()=>window.__subscription||null,subscribe:async()=>{
      window.__subscription={toJSON:()=>({endpoint:"https://fcm.googleapis.com/fcm/send/synthetic",keys:{auth:"synthetic",p256dh:"synthetic"}}),
        unsubscribe:async()=>{window.__unsubscribed=true;window.__subscription=null;return true;}};
      return window.__subscription;
    }}};
    Object.defineProperty(navigator,"serviceWorker",{value:{
      register:async()=>registration,ready:Promise.resolve(registration),getRegistration:async()=>registration,
      addEventListener:(type,fn)=>{if(type==="message")window.__workerMessage=fn;}
    }});
  },{denied});
  await context.route("**/*",async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.pathname.startsWith("/parse/")){
      const path=url.pathname.slice(7);
      if(path==='functions/chatUnreadState')return route.fulfill({json:{result:{total:0,rooms:{}}}});
      if(path==='functions/markChatRead')return route.fulfill({json:{result:{success:true}}});
      if(path==="users/me")return route.fulfill({json:{objectId:"me",firstName:"Fixture",lastName:"Viewer",consented:true}});
      if(path==="functions/relations")return route.fulfill({json:{result:{objs:{friend:{objectId:"friend",firstName:"Friend"}},rels:{"_User:friends:_User:objectId:me":["friend"]}}}});
      if(path==="functions/webPushConfig")return route.fulfill({json:{result:{enabled:true,publicKey:"BA"}}});
      if(path==="functions/registerWebPush"){registrations++;return route.fulfill({json:{result:{success:true}}});}
      if(path==="functions/unregisterWebPush"){removals++;return route.fulfill({json:{result:{success:true}}});}
      if(path==="classes/ChatMsg/message")return route.fulfill({json:{objectId:"message",owner:{objectId:"friend"},chatRoom:{objectId:"room"}}});
      if(path==="classes/ChatRoom/room")return route.fulfill({json:{objectId:"room",entityClass:"_User",entityId:"friend:me",participantIds:["friend","me"]}});
      if(path==="functions/ensureChatRoom")return route.fulfill({json:{result:{roomId:"room",name:"Private conversation"}}});
      if(path==="logout")return route.fulfill({json:{}});
      if(path.startsWith("classes/") && req.method()==="GET")return route.fulfill({json:{results:[]}});
      messages++;throw Error("Unexpected synthetic API: "+path);
    }
    if(url.hostname==="app.cell411.test"){
      const file=url.pathname==="/"?"index.html":url.pathname.slice(1);
      return route.fulfill({contentType:/\.(mjs|js)$/.test(file)?"text/javascript":file.endsWith(".css")?"text/css":"text/html",body:await fs.readFile(new URL(file,import.meta.url))});
    }
    if(url.href.startsWith(base) && ["document","script","stylesheet"].includes(req.resourceType()))return route.continue();
    return route.abort();
  });
  const page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(()=>document.querySelector("#sidebar-name").textContent==="Fixture Viewer");
  assert.equal(await page.evaluate(()=>window.__permissionPrompts),0,"no unsolicited permission prompt");
  if(await page.locator("#open-account").getAttribute("aria-expanded")!=="true")await page.locator("#open-account").click();
  await page.locator('#sidebar [data-panel="settings"]').click();
  await page.locator("#browser-notifications").click();
  if(denied){
    await page.waitForFunction(()=>document.querySelector("#browser-notification-status").textContent.includes("blocked"));
    assert.equal(registrations,0);
  }else{
    await page.waitForFunction(()=>document.querySelector("#browser-notification-status").textContent.includes("enabled in this browser"));
    assert.equal(registrations,1);assert.equal(await page.evaluate(()=>window.__permissionPrompts),1);
    assert(await page.evaluate(async()=>{
      const store=globalThis.Cell411PushStorage, original=await store.get();
      const a=await store.begin("A");await store.set({...original,userId:"A"},a);
      const b=await store.begin("B");await store.set({...original,userId:"B"},b);
      await store.clearGeneration(a);
      const preserved=(await store.get())?.userId==="B" && !await store.set({...original,userId:"A"},a) && await store.clear("A")===null;
      await store.clear("B");
      const cannotRestore=!await store.set({...original,userId:"B"},b);
      await store.set(original,await store.begin(original.userId));
      return preserved && cannotRestore;
    }),"stale cleanup/binding cannot overwrite a newer account or a logout");
    await page.evaluate(()=>window.__workerMessage({data:{type:"open-chat-notification",messageId:"message",userId:"me",serverURL:location.hostname==="app.cell411.org"?"https://app.cell411.org/parse/":"https://mail.getcell411.com/parse/"}}));
    await page.locator("#chat-room").waitFor({state:"visible"});
    assert.equal(await page.locator("#chat-title").textContent(),"Private conversation");
    const cold = await context.newPage();
    await cold.goto(base + "?chatMessage=message&chatUser=me");
    await cold.locator("#chat-room").waitFor({state:"visible"});
    assert.equal(await cold.locator("#chat-title").textContent(),"Private conversation");
    assert(!cold.url().includes("chatMessage"), "consumed notification identity is removed from the URL");
    await cold.close();
    if(await page.locator("#open-account").getAttribute("aria-expanded")!=="true")await page.locator("#open-account").click();
    await page.locator("#sidebar-logout").click();
    await page.locator("#account").waitFor({state:"visible"}).catch(()=>{});
    await page.waitForFunction(()=>!localStorage.getItem("cell411-web-session"));
    assert.equal(await page.evaluate(()=>globalThis.Cell411PushStorage.get()),undefined);
    assert(await page.evaluate(()=>window.__unsubscribed));
    assert.equal(removals,1);
  }
  assert.equal(messages,0,"zero message writes");assert.deepEqual(errors,[]);await context.close();
 }
 console.log("PASS: opt-in only, permission denial, subscription registration, click-to-chat, logout revocation; zero message writes.");
}finally{await browser.close();}
