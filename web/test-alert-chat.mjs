import assert from "node:assert/strict";
import fs from "node:fs/promises";
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||"playwright");
const base=process.env.BASE_URL||"https://app.cell411.test/";
const browser=await chromium.launch({executablePath:"/usr/bin/google-chrome",headless:true,args:["--no-sandbox"]});
const note="Detailed note ".repeat(100),alerts=[
 {objectId:"alert-a",headline:"<Bridge blocked>",problemType:"BrokenCar",note,owner:{objectId:"friend",firstName:"Fixture",lastName:"Sender"},createdAt:"2026-12-03T10:00:00Z",status:"ACTIVE"},
 {objectId:"legacy",problemType:"BrokenCar",note:"Legacy details",owner:{objectId:"friend",firstName:"Legacy",lastName:"Sender"},createdAt:"2026-12-03T10:01:00Z",status:"ACTIVE"}
];
let opens=0,denied=false,realWrites=0,issued;
try{
 const context=await browser.newContext();
 await context.addInitScript(()=>{
  localStorage.setItem("cell411-web-session",JSON.stringify({objectId:"me",email:"me@example.invalid",sessionToken:"fixture"}));
  window.WebSocket=class extends EventTarget{send(){}close(){}};
 });
 await context.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname.startsWith("/parse/")){
   const path=url.pathname.slice(7);
   if(path==="users/me")return route.fulfill({json:{objectId:"me",firstName:"Fixture",lastName:"Viewer",consented:true}});
   if(path==="functions/relations")return route.fulfill({json:{result:{objs:{},rels:{}}}});
   if(path==="functions/chatUnreadState")return route.fulfill({json:{result:{total:0,rooms:{}}}});
   if(path==="functions/markChatRead")return route.fulfill({json:{result:{success:true}}});
   if(path==="classes/Alert")return route.fulfill({json:{results:alerts}});
   if(path==="functions/ensureChatRoom"){
    const params=req.postDataJSON();assert.equal(params.entityClass,"Alert");assert(["alert-a","legacy"].includes(params.entityId));opens++;
    if(denied)return route.fulfill({status:400,json:{error:"you are not a member of this chat"}});
    return route.fulfill({json:{result:{roomId:"room-"+params.entityId,name:params.entityId==="alert-a"?"<Bridge blocked>":"BrokenCar"}}});
   }
   if(path==="functions/sendAlert"){issued=req.postDataJSON();return route.fulfill({json:{result:{success:true,count:1,alertId:issued.alert.alertId}}});}
   if(path.startsWith("classes/")&&req.method()==="GET")return route.fulfill({json:{results:[]}});
   realWrites++;throw Error("Unexpected API write "+path);
  }
  if(url.hostname==="app.cell411.test"){
   const file=url.pathname==="/"?"index.html":url.pathname.slice(1);
   return route.fulfill({contentType:/\.(mjs|js)$/.test(file)?"text/javascript":file.endsWith(".css")?"text/css":"text/html",body:await fs.readFile(new URL(file,import.meta.url))});
  }
  if(url.href.startsWith(base)&&["document","script","stylesheet"].includes(req.resourceType()))return route.continue();
  return route.abort();
 });
 const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(base);
 await page.waitForFunction(()=>document.querySelector("#sidebar-name").textContent==="Fixture Viewer");
 await page.locator("#alerts .alert-open").filter({hasText:"<Bridge blocked>"}).click();
 assert.equal(await page.locator("#alert-detail h3").textContent(),"<Bridge blocked>");
 assert.equal(await page.locator("#alert-detail h3 bridge").count(),0,"headline is text, not HTML");
 assert((await page.locator("#alert-detail").innerText()).includes(note.trim()));
 await page.getByRole("button",{name:"Open alert chat",exact:true}).click();
 await page.locator("#chat-room").waitFor({state:"visible"});
 assert.equal(await page.locator("#chat-title").textContent(),"<Bridge blocked>");assert.equal(opens,1);
 assert(!(await page.locator("#chats").innerText()).includes(note));
 await page.setViewportSize({width:390,height:844});await page.locator('.tabbar [data-panel="alerts"]').click();
 await page.locator("#alert-detail").getByRole("button",{name:"Close",exact:true}).click();
 await page.locator("#alerts .alert-open").filter({hasText:"Legacy Sender"}).click();
 assert.equal(await page.locator("#alert-detail h3").textContent(),"Car Broken");
 denied=true;await page.getByRole("button",{name:"Open alert chat",exact:true}).click();
 await page.waitForFunction(()=>document.querySelector("#alert-status")?.textContent?.includes("not a member")||document.querySelector("#send-status")?.textContent?.includes("not a member"));
 assert(await page.locator("#chat-room").isHidden(),"denied alert cannot leave stale composer visible");
 assert.equal(realWrites,0);assert.deepEqual(errors,[]);
 assert.equal(await page.locator('#alert input[name="headline"]').getAttribute("maxlength"),"80");
 assert.equal(await page.locator('#alert input[name="headline"]').getAttribute("required"),"");
 console.log("PASS: desktop/mobile alert → chat, headline/category/note separation, legacy fallback, denied access; no alerts/messages sent.");
 await context.close();
}finally{await browser.close();}
