const {test} = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

class FakeLayer {
  constructor(path, options, handler) {
    this.path = path;
    this.handler = handler;
    this.params = undefined;
  }

  match(path) {
    const names = [...this.path.matchAll(/:([A-Za-z0-9_]+)/g)].map(match => match[1]);
    const values = path.split("/").filter(Boolean);
    if (values.length !== names.length + 1) return false;
    const params = {};
    names.forEach((name, index) => {
      params[name] = values[index + 1];
    });
    return {params, path};
  }
}

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === "express/lib/router/layer") return FakeLayer;
  if (request === "express") return {default: {Router: () => ({})}};
  if (request === "parse/node") {
    return {default: {Error: class ParseError extends Error {
      constructor(code, message) {
        super(message);
        this.code = code;
      }
    }}};
  }
  if (request === "./logger" && parent && parent.filename.endsWith("PromiseRouter.js")) {
    return {default: {logRequest() {}, logResponse() {}, error() {}}};
  }
  return originalLoad.call(this, request, parent, isMain);
};

const PromiseRouter = require("../parse-server/PromiseRouter.js").default;

test("batch subrequests receive route params from the Layer match result", async () => {
  const router = new PromiseRouter();
  let seen;
  router.route("PUT", "/classes/:className/:objectId", req => {
    seen = req.params;
    return Promise.resolve({response: {ok: true}});
  });

  await router.tryRouteRequest("PUT", "/classes/_User/okEfwOPs4P", {body: {}});
  assert.deepEqual(seen, {className: "_User", objectId: "okEfwOPs4P"});
});
