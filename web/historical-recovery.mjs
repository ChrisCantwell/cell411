// Opt-in UI controller; not imported by the production client. Keep proof tokens
// in memory, never URL query strings, storage, logs or analytics.
export function recoveryClient({cloud,signup}) {
 return {
  begin: (email,password)=>cloud("beginHistoricalClaim",{email,password}),
  fresh: fields=>signup(fields), // never forwards or invents a historical ID
  confirm: token=>cloud("confirmHistoricalClaim",{token})
 };
}
export function mountRecovery(form,client) {
 const status=form.querySelector('[role="status"]');
 form.addEventListener("submit",async event=>{
  event.preventDefault();
  const fields=new FormData(form);
  const password=String(fields.get("password")||"");
  form.elements.password.value="";
  try {
   await client.begin(String(fields.get("email")||""),password);
   status.textContent="If your details match, check your email. Create and confirm your new account before using the recovery proof.";
  }catch(_){status.textContent="Please try again later.";}
 });
}
