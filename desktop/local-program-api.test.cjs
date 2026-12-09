const assert = require("node:assert/strict");
const { test } = require("node:test");
const { randomUUID } = require("node:crypto");
const { createLocalProgramApi } = require("./local-program-api.cjs");

const environment = owner => ({ HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true", HOUSEMIX_PROGRAMS_API_URL: "http://127.0.0.1:8181",
  HOUSEMIX_PROGRAMS_OWNER_ID: owner, HOUSEMIX_PROGRAMS_DEVICE_KEY: "x".repeat(43) });
const credentials = { email: "synthetic@example.invalid", password: "synthetic-test-only" };
const response = value => new Response(JSON.stringify(value), { status: 200 });

test("native local login checks enrolled tenant before sending operator credentials", async () => {
  const owner = randomUUID(), calls = [];
  const api = createLocalProgramApi(environment(owner), async (url, opts) => {
    calls.push({ route: url.pathname, method: opts.method, body: opts.body });
    return response(url.pathname === "/v1/me" ? { device: { tenant_id: owner, device_role: "workstation" } } : { token: "synthetic" });
  });
  assert.equal((await api.session(credentials)).token, "synthetic");
  assert.deepEqual(calls.map(call => call.route), ["/v1/me", "/v1/operators/login"]);
  assert.equal(calls[0].body, undefined);
  assert.deepEqual(JSON.parse(calls[1].body), credentials);
});

test("incorrect station or standby enrollment cannot send local login password", async () => {
  const owner = randomUUID();
  for (const device of [{ tenant_id: randomUUID(), device_role: "primary_server" }, { tenant_id: owner, device_role: "standby_server" }]) {
    const calls = [];
    const api = createLocalProgramApi(environment(owner), async (url, opts) => {
      calls.push(url.pathname);
      assert.equal(opts.body, undefined);
      return response({ device });
    });
    await assert.rejects(api.session(credentials), /local_programs_device_scope_mismatch/);
    assert.deepEqual(calls, ["/v1/me"]);
  }
});
