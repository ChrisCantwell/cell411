import { DEFAULTS, signUp, logIn, saveUser, changePassword, deleteAccount, currentUser } from "./cell411-client.mjs";

const email = `account-${crypto.randomUUID().slice(0, 8)}@example.com`;
const first = crypto.randomUUID();
const second = crypto.randomUUID();
// Live signups must present a real reCAPTCHA v2 token (single use, ~2 min life).
const captchaToken = process.env.CELL411_CAPTCHA_TOKEN || "";
if (!captchaToken) throw new Error("CELL411_CAPTCHA_TOKEN is required: complete the signup checkbox to mint one");
const session = await signUp(DEFAULTS, { email, password: first, captchaToken });
const saved = await saveUser(DEFAULTS, session, {
  consented: true,
  profile: {
    firstName: "Ada",
    lastName: "Patrol",
    bloodType: "O+",
    mobileNumber: "+13135550100",
    emergencyContactName: "Grace",
    emergencyContactNumber: "+13135550101",
    allergies: "none",
    otherMedicalConditions: "none",
  },
});
if (!saved.consented || saved.firstName !== "Ada" || saved.bloodType !== "O+") {
  throw new Error("profile did not read back");
}
await changePassword(DEFAULTS, session, second);
const again = await logIn(DEFAULTS, { email, password: second });
const me = await currentUser(DEFAULTS, again);
if (me.objectId !== session.objectId) throw new Error("login after password change hit a different user");
await deleteAccount(DEFAULTS, again);
let deleted = false;
try {
  await logIn(DEFAULTS, { email, password: second });
} catch {
  deleted = true;
}
if (!deleted) throw new Error("deleted account still logged in");
console.log(JSON.stringify({ email, profile: true, password: true, deleted: true }));
