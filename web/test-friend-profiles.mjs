// Real rendered UI, synthetic sessions and intercepted API only. Never sends a live message.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base=process.env.BASE_URL || 'http://cell411.test/';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
let revoked=false,denied=false,opens=0,writes=0;const errors=[];
const friend={objectId:'friend',firstName:'<Friend>',lastName:'Person',avatar:'https://images.example.invalid/avatar.svg',email:'DO-NOT-SHOW@example.invalid',mobileNumber:'PRIVATE-PHONE',bloodType:'PRIVATE-MEDICAL',location:{latitude:44.123456,longitude:-71.987654}};
const graph=()=>({objs:{friend,dm:{objectId:'dm',name:'Private conversation',entityClass:'_User',entityId:'friend:me',participantIds:['friend','me']}},rels:{'_User:friends:_User:objectId:me':revoked?[]:['friend'],'_User:connectedTo:ChatRoom:objectId:me':['dm']}});
try {
 const context=await browser.newContext({viewport:{width:1365,height:900}});
 await context.addInitScript(()=>{
  window.WebSocket=class extends EventTarget {send(){} close(){}};
  localStorage.setItem('cell411-web-session',JSON.stringify({objectId:'me',email:'me@example.invalid',sessionToken:'synthetic-only'}));
 });
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.hostname==='images.example.invalid')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#2080b0"/></svg>'});
  if(url.pathname.startsWith('/parse/')) {
   const path=url.pathname.slice(7);
      if(path==='functions/chatUnreadState')return route.fulfill({json:{result:{total:0,rooms:{}}}});
      if(path==='functions/markChatRead')return route.fulfill({json:{result:{success:true}}});
   if(path==='users/me')return route.fulfill({json:{objectId:'me',firstName:'Fixture',lastName:'Viewer',consented:true}});
   if(path==='functions/relations')return route.fulfill({json:{result:graph()}});
   if(path==='functions/ensureChatRoom'){
    const body=request.postDataJSON();assert.equal(body.entityClass,'_User');assert.equal(body.entityId,'friend');opens++;
    if(denied||revoked)return route.fulfill({status:400,json:{error:'Only mutual, unblocked friends can message'}});
    return route.fulfill({json:{result:{roomId:'dm',name:'Private conversation'}}});
   }
   if(request.method()!=='GET' && (path.startsWith('classes/')||path.startsWith('files/'))) {
    writes++;throw new Error('Unexpected message/data write in navigation-only proof');
   }
   if(path.startsWith('classes/'))return route.fulfill({json:{results:[]}});
   throw new Error('Unexpected fixture API '+path);
  }
  if(url.hostname==='cell411.test'){
   const file=url.pathname==='/'?'index.html':url.pathname.slice(1);
   return route.fulfill({contentType:/\.(mjs|js)$/.test(file)?'text/javascript':file.endsWith('.css')?'text/css':'text/html',body:await fs.readFile(new URL(file,import.meta.url))});
  }
  if(url.href.startsWith(base)&&['document','script','stylesheet'].includes(request.resourceType()))return route.continue();
  return route.abort();
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.waitForFunction(()=>document.querySelector('#sidebar-name').textContent==='Fixture Viewer');
 const nav=async panel=>{
  if(await page.locator('#open-account').getAttribute('aria-expanded')!=='true')await page.locator('#open-account').click();
  await page.locator(`#sidebar [data-panel="${panel}"]`).click();await page.locator(`#panel-${panel}`).waitFor({state:'visible'});
 };
 await nav('friends');
 const profileLink=()=>page.locator('#friends button').filter({hasText:'View profile'});
 await profileLink().click();const dialog=page.locator('dialog.friend-profile');await dialog.waitFor();
 assert.equal(await dialog.locator('h2').textContent(),'<Friend> Person');
 assert.equal(await dialog.locator('h2 img').count(),0,'name is text, not injected HTML');
 const text=await dialog.innerText();
 for(const secret of ['DO-NOT-SHOW','PRIVATE-PHONE','PRIVATE-MEDICAL','44.123456'])assert(!text.includes(secret));
 assert.equal(await dialog.getByRole('button',{name:'Message',exact:true}).count(),1);
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:`${process.env.SCREENSHOT_DIR}/web-friend-profile-desktop.png`,fullPage:true});
 await dialog.getByRole('button',{name:'Message',exact:true}).click();await dialog.waitFor({state:'detached'});
 await page.locator('#chat-room').waitFor({state:'visible'});
 assert.equal(await page.locator('#chat-title').textContent(),'<Friend> Person');
 await page.locator('#chat-send [name="text"]').fill('Unsent fixture draft');
 assert.equal(writes,0);assert.equal(opens,1);
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:`${process.env.SCREENSHOT_DIR}/web-friend-compose-desktop.png`,fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.waitForFunction(()=>document.querySelector('#open-account').getAttribute('aria-expanded')==='false');await nav('friends');await profileLink().click();await dialog.waitFor();
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:`${process.env.SCREENSHOT_DIR}/web-friend-profile-mobile.png`,fullPage:true});
 await dialog.getByRole('button',{name:'Message',exact:true}).click();await dialog.waitFor({state:'detached'});
 await page.locator('#chat-room').waitFor({state:'visible'});
 if(process.env.SCREENSHOT_DIR)await page.screenshot({path:`${process.env.SCREENSHOT_DIR}/web-friend-compose-mobile.png`,fullPage:true});
 await nav('friends');await profileLink().click();await dialog.waitFor();
 denied=true;await dialog.getByRole('button',{name:'Message',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('dialog.friend-profile [role="status"]').textContent.includes('unblocked'));
 assert(await page.locator('#chat-room').isHidden(),'denied room never exposes a stale composer');
 await dialog.getByRole('button',{name:'Close',exact:true}).click();revoked=true;await nav('friends');await profileLink().click();
 await page.waitForFunction(()=>document.querySelector('#friend-status').textContent.includes('not available'));
 assert.equal(await page.locator('dialog.friend-profile').count(),0,'a stale friend row cannot expose a removed profile');
 assert.equal(writes,0);assert.deepEqual(errors,[]);
 console.log('Friend profile -> existing composer desktop/mobile; safe projection; revoked/blocked paths; zero message/data writes: PASS');
} finally {await browser.close();}
