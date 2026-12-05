const {test} = require("node:test");
const assert = require("node:assert/strict");
const {createContactHandler, TO, FROM, SUBJECT} = require("../cloud/lib/betaContact.cjs");

function form(overrides = {}) {
  return {name: "Ada Tester", email: "ada@example.com", message: "The map did not refresh.", captchaToken: "token", ...overrides};
}

function harness(options = {}) {
  const sent = [];
  let captcha = true;
  const handle = createContactHandler({now: options.now || (() => 1_000_000), windowMs: 1000, maxSends: 3});
  return {
    sent,
    rejectCaptcha() { captcha = false; },
    acceptCaptcha() { captcha = true; },
    handle(body, ip = "203.0.113.8") {
      return handle({
        body,
        ip,
        verifyCaptcha: async () => captcha,
        sendMail: async (mail) => sent.push(mail),
      });
    },
  };
}

test("a valid captcha message is mailed to support and can be answered", async () => {
  const box = harness();
  const result = await box.handle(form());
  assert.deepEqual(result, {status: 200, body: {accepted: true}});
  assert.equal(box.sent.length, 1);
  assert.equal(box.sent[0].to, TO);
  assert.equal(box.sent[0].from, FROM);
  assert.equal(box.sent[0].replyTo, "ada@example.com");
  assert.equal(box.sent[0].subject, SUBJECT);
  assert.match(box.sent[0].text, /Ada Tester/);
  assert.match(box.sent[0].text, /The map did not refresh/);
});

test("a missing or failed captcha sends nothing", async () => {
  const box = harness();
  box.rejectCaptcha();
  const result = await box.handle(form());
  assert.equal(result.status, 400);
  assert.equal(result.body.accepted, false);
  assert.equal(box.sent.length, 0);
});

test("a filled honeypot looks successful and sends nothing", async () => {
  const box = harness();
  const result = await box.handle(form({leave_blank: "http://spam.example"}));
  assert.deepEqual(result, {status: 200, body: {accepted: true}});
  assert.equal(box.sent.length, 0);
});

test("bad addresses and header tricks are refused", async () => {
  const box = harness();
  for (const email of ["not-an-email", "ada@example.com\nBcc: victim@example.com", "ada@example..com", "ada@"]) {
    const result = await box.handle(form({email}));
    assert.equal(result.status, 400, email);
  }
  assert.equal(box.sent.length, 0);
});

test("short, empty, and oversized messages are refused", async () => {
  const box = harness();
  assert.equal((await box.handle(form({message: "too short"}))).status, 400);
  assert.equal((await box.handle(form({name: "  "}))).status, 400);
  assert.equal((await box.handle(form({message: "x".repeat(4001)}))).status, 400);
  assert.equal(box.sent.length, 0);
});

test("a fourth accepted message from the same address waits", async () => {
  const box = harness();
  for (let i = 0; i < 3; i++) assert.equal((await box.handle(form())).status, 200);
  const blocked = await box.handle(form());
  assert.equal(blocked.status, 429);
  assert.equal(box.sent.length, 3);
  const other = await box.handle(form(), "203.0.113.9");
  assert.equal(other.status, 200);
});

test("a mail failure does not consume the send allowance", async () => {
  let failed = true;
  const sent = [];
  const handle = createContactHandler({now: () => 5, windowMs: 1000, maxSends: 1});
  const call = () => handle({
    body: form(),
    ip: "198.51.100.4",
    verifyCaptcha: async () => true,
    sendMail: async (mail) => {
      if (failed) throw new Error("mailbox unavailable");
      sent.push(mail);
    },
  });
  await assert.rejects(call);
  failed = false;
  assert.equal((await call()).status, 200);
  assert.equal(sent.length, 1);
});
