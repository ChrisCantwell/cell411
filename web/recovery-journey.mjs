import {signUp,logIn,PUBLIC_CELL_CATEGORIES} from "./cell411-client.mjs";
import {mountRecovery,recoveryClient} from "./historical-recovery.mjs";
// Explicit trusted bootstrap only; no query-string config, persistent proof or
// default live endpoint. CAPTCHA acquisition is supplied by the existing UI.
export function mountJourney(root,config,{captchaToken=()=>""}={}) {
 if(!config?.recoveryEnabled){root.textContent="Historical recovery is not enabled.";return;}
 let session=null;
 async function cloud(name,body) {
 const response=await fetch(new URL("functions/"+name,config.serverURL),{
 method:"POST",headers:{"Content-Type":"application/json","X-Parse-Application-Id":config.appId,
 ...(config.clientKey?{"X-Parse-Client-Key":config.clientKey}:{}),
 ...(session?{"X-Parse-Session-Token":session.sessionToken}:{})},body:JSON.stringify(body)});
 const result=await response.json();
 if(!response.ok)throw Error("Recovery could not be completed.");
 return result.result;
 }
 const client=recoveryClient({cloud,signup:fields=>signUp(config,fields)});
 root.innerHTML=`<h1>Recover historical Cell411 data</h1>
 <p>Old password plus fresh email confirmation is required. A fresh account alone never restores historical access.</p>
 <form method="post" id="claim-begin"><label>Email <input name="email" type="email" required autocomplete="email"></label>
 <label>Old password <input name="password" type="password" required autocomplete="current-password"></label>
 <button>Request recovery proof</button><p role="status"></p></form>
 <form method="post" id="claim-fresh"><h2>Create a separate account</h2>
 <label>Email <input name="email" type="email" required autocomplete="email"></label>
 <label>New password <input name="password" type="password" required autocomplete="new-password"></label>
 <button>Create new account</button><p role="status"></p></form>
 <form method="post" id="claim-confirm"><h2>After confirming your new email</h2>
 <label>Email <input name="email" type="email" required autocomplete="email"></label>
 <label>New password <input name="password" type="password" required autocomplete="current-password"></label>
 <label>Recovery proof <input name="token" required autocomplete="off"></label>
 <button>Log in and reclaim</button><p role="status"></p></form>
 <form method="post" id="claim-public-load"><h2>Publish a recovered public group</h2>
 <p>Groups stay undiscoverable until you explicitly publish with fresh details.</p>
 <label>Email <input name="email" type="email" required autocomplete="email"></label>
 <label>New password <input name="password" type="password" required autocomplete="current-password"></label>
 <button>Load my unpublished groups</button><p role="status"></p></form>
 <form method="post" id="claim-public-publish">
 <label>Email <input name="email" type="email" required autocomplete="email"></label>
 <label>New password <input name="password" type="password" required autocomplete="current-password"></label>
 <label>Recovered group <select name="historicalId" required><option value="">Load your groups first</option></select></label>
 <label>Fresh public name <input name="name" maxlength="200" required></label>
 <label>Fresh description <textarea name="description" maxlength="4000" required></textarea></label>
 <label>Category <select name="category" required></select></label>
 <label>Current latitude <input name="latitude" type="number" min="-90" max="90" step="any" required></label>
 <label>Current longitude <input name="longitude" type="number" min="-180" max="180" step="any" required></label>
 <label><input name="consent" type="checkbox" required> I explicitly publish these fresh details for public discovery.</label>
 <button>Publish publicly</button><p role="status"></p></form>`;
 const category=root.querySelector('#claim-public-publish select[name="category"]');
 for(const [value,label]of PUBLIC_CELL_CATEGORIES){const option=document.createElement("option");option.value=value;option.textContent=label;category.append(option);}
 mountRecovery(root.querySelector("#claim-begin"),client);
 for(const [id,action] of [
 ["claim-fresh",async fields=>{await client.fresh({...fields,captchaToken:captchaToken()});return "Confirm the new account email before claiming. No historical data has been linked."; }],
 ["claim-confirm",async fields=>{session=await logIn(config,fields);await client.confirm(fields.token);return "Historical account reclaimed."; }],
 ["claim-public-load",async fields=>{
 session=await logIn(config,fields);const groups=await cloud("listHistoricalPublicGroups",{});
 const select=root.querySelector('#claim-public-publish select[name="historicalId"]');select.replaceChildren();
 for(const group of groups){const option=document.createElement("option");option.value=group.historicalId;option.textContent=group.name;select.append(option);}
 return groups.length?"Choose a group and enter fresh public details.":"No recovered public groups are available.";
 }],
 ["claim-public-publish",async fields=>{
 if(fields.consent!=="on")throw Error("publication consent required");
 session=await logIn(config,fields);
 await cloud("publishHistoricalGroup",{historicalId:fields.historicalId,name:fields.name,description:fields.description,category:fields.category,latitude:Number(fields.latitude),longitude:Number(fields.longitude)});
 return "Group explicitly published for public discovery.";
 }]

 ]) {
 const form=root.querySelector("#"+id);
 form.addEventListener("submit",async event=>{
 event.preventDefault();const fields=Object.fromEntries(new FormData(form));
 form.elements.password.value="";if(form.elements.token)form.elements.token.value="";
 try{form.querySelector('[role="status"]').textContent=await action(fields);}
 catch(_){form.querySelector('[role="status"]').textContent="Unable to continue. Confirm your email and check your details.";}
 finally{session=null;form.dispatchEvent(new Event("recovery-settled"));}
 });
 }
}
