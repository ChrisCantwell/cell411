import "./push-storage.js";
const store=globalThis.Cell411PushStorage;
const DEVICE_KEY="cell411-web-push-device";
export function browserPushSupported(){
  return globalThis.isSecureContext && "serviceWorker" in navigator && "PushManager" in globalThis && "Notification" in globalThis;
}
function deviceId(){
  let value=localStorage.getItem(DEVICE_KEY);
  if(!value){value=crypto.randomUUID();localStorage.setItem(DEVICE_KEY,value);}
  return value;
}
async function cloud(config,session,name,params={}){
  const response=await fetch(new URL("functions/"+name,config.serverURL),{method:"POST",
    headers:{"Content-Type":"application/json","X-Parse-Application-Id":config.appId,
      "X-Parse-Client-Key":config.clientKey,"X-Parse-Session-Token":session.sessionToken},
    body:JSON.stringify(params),signal:AbortSignal.timeout(15000)});
  const body=await response.json();
  if(!response.ok)throw Error(body.error||"Browser notification setup failed");
  return body.result;
}
function stillSignedIn(session){
  try {const current=JSON.parse(localStorage.getItem("cell411-web-session"));return current?.objectId===session.objectId && current?.sessionToken===session.sessionToken;}catch{return false;}
}
function keyBytes(value){
  const binary=atob(value.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-value.length%4)%4));
  return Uint8Array.from(binary,c=>c.charCodeAt(0));
}
export async function enableBrowserPush(config,session,{requestPermission=true}={}){
  if(!browserPushSupported())throw Error("Browser notifications require HTTPS and a supported browser. On iPhone/iPad, add this app to the Home Screen first.");
  if(requestPermission && Notification.permission==="default")await Notification.requestPermission();
  if(Notification.permission!=="granted")throw Error("Notifications are blocked or not allowed. Change this site's notification permission in browser settings.");
  const generation=await store.begin(session.objectId);
  const settings=await cloud(config,session,"webPushConfig");
  if(!settings.enabled)throw Error("Browser notifications are not configured on this server.");
  const registration=await navigator.serviceWorker.register("./chat-notifications-sw.js",{scope:"./",updateViaCache:"none"});
  // ready can hang for unsupported/failed worker activation: bound setup time.
  await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error("Notification worker did not start")),15000))]);
  let subscription=await registration.pushManager.getSubscription();
  if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(settings.publicKey)});
  if(!stillSignedIn(session))throw Error("Account changed during notification setup");
  // Bind before registering so a concurrent incoming push cannot use a previous account.
  if(!await store.set({userId:session.objectId,sessionToken:session.sessionToken,
    serverURL:config.serverURL,appId:config.appId,clientKey:config.clientKey},generation))throw Error("A newer notification setup replaced this attempt");
  try{await cloud(config,session,"registerWebPush",{deviceId:deviceId(),origin:location.origin,subscription:subscription.toJSON(),generation});}
  catch(error){await store.clearGeneration(generation);throw error;}
  if(!stillSignedIn(session) || !await store.isCurrent(generation)){
    await store.clearGeneration(generation);
    throw Error("Account changed during notification setup");
  }
  localStorage.setItem("cell411-web-push-enabled","true");
}
export async function disableBrowserPush(config,session){
  // Clear authenticated worker state first, even when offline or server logout fails.
  const existing=await store.get();
  if(existing && existing.sessionToken!==session?.sessionToken)return;
  const generation=await store.clear(session?.objectId);
  if(generation===null)return;
  localStorage.removeItem("cell411-web-push-enabled");
  let error;
  try{await cloud(config,session,"unregisterWebPush",{deviceId:deviceId(),generation});}catch(e){error=e;}
  const registration=await navigator.serviceWorker.getRegistration("./");
  const subscription=await registration?.pushManager.getSubscription();
  if(subscription && await store.isCurrent(generation))await subscription.unsubscribe();
  if(error)throw Error("Notifications are disabled in this browser, but server cleanup could not be confirmed. Signing in and disabling again retries cleanup.");
}
export async function repairBrowserPush(config,session){
  if(!browserPushSupported() || localStorage.getItem("cell411-web-push-enabled")!=="true")return false;
  if(Notification.permission!=="granted"){await store.clear(session.objectId);return false;}
  await enableBrowserPush(config,session,{requestPermission:false});return true;
}
export async function clearBrowserPushBinding(expectedUserId){
  if("indexedDB" in globalThis)await store.clear(expectedUserId);
}
