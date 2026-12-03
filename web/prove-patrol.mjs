import { DEFAULTS, signUp, saveUser, sendAlert, listAlerts, subscribeAlerts } from "./cell411-client.mjs";

const point = { latitude: 42.3314, longitude: -83.0458 };
async function account(label) {
  const session = await signUp(DEFAULTS, {
    email: `patrol-${label}-${crypto.randomUUID().slice(0, 8)}@example.com`,
    password: crypto.randomUUID(),
  });
  const user = await saveUser(DEFAULTS, session, { patrolMode: true, ...point });
  if (!user.patrolMode || user.location?.latitude !== point.latitude) throw new Error(`${label} patrol save failed`);
  return session;
}

const sender = await account("a");
const receiver = await account("b");
let subscription;
const seen = new Promise((resolve, reject) => {
  const timer = setTimeout(() => {
    subscription?.close();
    reject(new Error("receiver LiveQuery timed out"));
  }, 12000);
  subscription = subscribeAlerts(DEFAULTS, receiver, (message) => {
    if (message.object?.note === "global patrol proof") {
      clearTimeout(timer);
      subscription.close();
      resolve(message.object.objectId);
    }
  });
  subscription.ready.catch((error) => {
    clearTimeout(timer);
    subscription.close();
    reject(error);
  });
});
await subscription.ready;
const sent = await sendAlert(DEFAULTS, sender, {
  problemType: "General",
  note: "global patrol proof",
  audience: ["global"],
  ...point,
});
if (sent.count < 2) throw new Error(`expected both patrol users, count=${sent.count}`);
const liveId = await seen;
const alerts = await listAlerts(DEFAULTS, receiver);
if (!alerts.some((alert) => alert.objectId === sent.alertId)) throw new Error("receiver query missed the global alert");
if (liveId !== sent.alertId) throw new Error("LiveQuery id mismatch");
console.log(JSON.stringify({ alertId: sent.alertId, recipients: sent.count, liveQuery: true }));
