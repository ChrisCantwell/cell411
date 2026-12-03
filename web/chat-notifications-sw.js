importScripts("./push-storage.js");
const store = self.Cell411PushStorage;
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
const validId = value => typeof value==="string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
self.addEventListener("push",event=>event.waitUntil((async()=>{
  let data;
  try {data=event.data?.json();} catch {return;}
  if(data?.className!=="ChatMsg" || !validId(data.objectId) || !validId(data.userId))return;
  const binding=await store.get();
  if(!binding || binding.userId!==data.userId)return;
  let response;
  try {
    response=await fetch(new URL("classes/ChatMsg/"+encodeURIComponent(data.objectId),binding.serverURL),{
      headers:{"X-Parse-Application-Id":binding.appId,"X-Parse-Client-Key":binding.clientKey,
        "X-Parse-Session-Token":binding.sessionToken},cache:"no-store",
      signal:AbortSignal.timeout(10000)
    });
    if(!response.ok)return;
    const message=await response.json();
    if(message.objectId!==data.objectId || message.owner?.objectId===binding.userId || !message.chatRoom?.objectId)return;
  }catch{return;}
  const current=await store.get();
  if(!current || current.userId!==binding.userId || current.sessionToken!==binding.sessionToken
      || current.serverURL!==binding.serverURL)return;
  if(!await store.claim(binding.userId+":"+data.objectId))return;
  await self.registration.showNotification("Cell411",{
    body:"New chat message",tag:"chat:"+data.objectId,
    data:{messageId:data.objectId,userId:binding.userId,serverURL:binding.serverURL}
  });
})()));
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const data=event.notification.data,binding=await store.get();
    if(!data || !validId(data.messageId) || !binding || data.userId!==binding.userId
        || data.serverURL!==binding.serverURL)return;
    const url=new URL("./",self.registration.scope);
    url.searchParams.set("chatMessage",data.messageId);url.searchParams.set("chatUser",data.userId);
    const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    for(const client of windows){
      const address=new URL(client.url);
      if(address.origin===url.origin && address.pathname===url.pathname){
        try {await client.focus();client.postMessage({type:"open-chat-notification",...data});return;}
        catch { /* The tab may have closed while focus was pending. */ }
      }
    }
    await self.clients.openWindow(url.href);
  })());
});
