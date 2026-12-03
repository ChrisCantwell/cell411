import { DEFAULTS, signUp, listCells, listAlerts, sendAlert, subscribeAlerts } from "./cell411-client.mjs";

const email = `webproof-${crypto.randomUUID().slice(0, 10)}@example.com`;
const password = `proof-${crypto.randomUUID()}`;
const session = await signUp(DEFAULTS, { email, password });
if (!session.objectId || !session.sessionToken) throw new Error("signup missing session");
const cells = await listCells(DEFAULTS, session);
const names = cells.map((cell) => cell.name).sort();
const expected = ["Coworkers", "Family", "Friends", "Neighborhood Watch", "School Friends"];
if (JSON.stringify(names) !== JSON.stringify(expected)) {
  throw new Error(`unexpected cells: ${names.join(", ")}`);
}
const friends = cells.find((cell) => cell.name === "Friends");
let subscription;
const seen = new Promise((resolve, reject) => {
  const timer = setTimeout(() => {
    subscription?.close();
    reject(new Error("LiveQuery timed out"));
  }, 12000);
  subscription = subscribeAlerts(DEFAULTS, session, (message) => {
    if (message.object?.note === "web client proof") {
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
const sent = await sendAlert(DEFAULTS, session, {
  problemType: "General",
  note: "web client proof",
  audience: [friends.objectId],
  latitude: 42.33,
  longitude: -83.05,
});
const liveId = await seen;
const alerts = await listAlerts(DEFAULTS, session);
if (!alerts.some((alert) => alert.objectId === sent.alertId && alert.note === "web client proof")) {
  throw new Error("sent alert missing from query");
}
if (liveId !== sent.alertId) throw new Error("LiveQuery id did not match sendAlert");
console.log(JSON.stringify({
  email,
  cells: cells.length,
  alertId: sent.alertId,
  recipients: sent.count,
  liveQuery: true,
}));
