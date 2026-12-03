const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
function load({ failSave = false } = {}) {
  let handler;
  let queries = 0;
  let saved = false;
  const logs = [];
  const user = {
    set() {},
    async save() {
      await new Promise(resolve => setImmediate(resolve));
      if (failSave) throw new Error('save failed');
      saved = true;
    },
  };
  class Query {
    constructor() { queries++; }
    equalTo() {}
    async first() { return user; }
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../cloud/setPassword.cjs'), 'utf8'), {
    Parse: { Query, Error, Cloud: { define(name, fn) { handler = fn; } } },
    console: { log(...args) { logs.push(args); } },
  });
  return { call: handler, queries: () => queries, saved: () => saved, logs };
}
const params = { username: 'test@example.invalid', password: 'test-only' };
test('anonymous and ordinary users cannot reset arbitrary passwords', async () => {
  const api = load();
  for (const req of [{ params }, { params, user: { id: 'someone' } }]) {
    await assert.rejects(api.call(req), /master/i);
  }
  assert.equal(api.queries(), 0);
});
test('master reset awaits persistence and never logs credentials', async () => {
  const api = load();
  assert.equal(await api.call({ params, master: true }), true);
  assert.equal(api.saved(), true);
  assert.equal(api.logs.length, 0);
});
test('master reset propagates persistence errors', async () => {
  const api = load({ failSave: true });
  await assert.rejects(api.call({ params, master: true }), /save failed/);
});
