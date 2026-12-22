const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createLocalRuntimeSupervisor, legacyStatus, recoveringMessage } = require("./local-runtime-supervisor.cjs");
const { startLocalApiHost, sanitizeLogLine } = require("./local-api-host.cjs");

// Manual clock: timers fire only when the test advances time.
function clock() {
  let t = 0; const timers = new Set();
  return {
    now: () => t,
    setTimer: (fn, ms) => { const timer = { at: t + ms, fn }; timers.add(timer); return timer; },
    clearTimer: timer => timers.delete(timer),
    async advance(ms) {
      t += ms;
      for (const timer of [...timers].sort((a, b) => a.at - b.at)) if (timer.at <= t) { timers.delete(timer); timer.fn(); }
      await new Promise(resolve => setImmediate(resolve));
    },
    pending: () => timers.size,
  };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

function fakeHost() {
  let ready, fail, exit;
  const host = {
    configured: true,
    ready: new Promise((resolve, reject) => { ready = resolve; fail = reject; }),
    exited: new Promise(resolve => { exit = resolve; }),
    stages: () => ({ postgres: 410, schema: 190, api: 120, total: 900 }),
    stopped: 0,
    stop: async () => { host.stopped++; exit(0); },
  };
  host.ready.catch(() => {});
  host.succeed = () => ready(true);
  host.fail = (code, diagnostics = []) => { const error = new Error(code); error.code = code; error.diagnostics = diagnostics; fail(error); };
  host.exit = () => exit(1);
  return host;
}

function harness({ repair = async () => ({ ok: true, actions: [] }) } = {}) {
  const c = clock(); const hosts = []; const published = []; const logs = [];
  const supervisor = createLocalRuntimeSupervisor({
    startHost: hooks => { const host = fakeHost(); host.hooks = hooks; hosts.push(host); return host; },
    repair, log: line => logs.push(line), publish: (status, detail) => published.push({ status, ...detail }),
    now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer, random: () => 0,
  });
  return { c, hosts, published, logs, supervisor, phases: () => published.map(p => p.phase) };
}

test("ready quickly: no 'Ligando o banco…' and stage timings logged", async () => {
  const h = harness();
  void h.supervisor.start();
  await h.c.advance(900);
  h.hosts[0].succeed();
  await flush();
  assert.deepEqual(h.phases(), ["starting", "ready"]);
  assert.equal(h.supervisor.status(), "ready");
  assert.ok(h.logs.some(line => /^ready .*postgres=410ms.*api=120ms/.test(line)));
});

test("after 2 s the screen says 'Ligando o banco…'; the old channel still says starting", async () => {
  const h = harness();
  void h.supervisor.start();
  await h.c.advance(2000);
  assert.equal(h.supervisor.detail().phase, "slow");
  assert.equal(h.supervisor.detail().message, "Ligando o banco…");
  assert.equal(h.published.at(-1).status, "starting");
});

test("a failure repairs at once and starts again, without waiting for a timer", async () => {
  const calls = [];
  const h = harness({ repair: async report => { report("Liberando a trava deixada pelo desligamento inesperado do banco."); calls.push(1); return { ok: true, actions: [] }; } });
  void h.supervisor.start();
  h.hosts[0].fail("postgres_start_failed", ["pg_ctl: could not start server"]);
  await flush(); await flush();
  assert.equal(calls.length, 1);
  assert.equal(h.hosts.length, 2, "started again right after the repair");
  assert.ok(h.phases().includes("repairing"));
  assert.ok(h.logs.includes("start failed code=postgres_start_failed after 0ms"));
  assert.ok(h.logs.includes("cause pg_ctl: could not start server"));
  h.hosts[1].succeed(); await flush();
  assert.equal(h.supervisor.status(), "ready");
});

test("PostgreSQL taking 40 s to start (or recover) is waited for: no repair, no stop, then ready", async () => {
  const h = harness();
  void h.supervisor.start();
  await h.c.advance(2000); await flush();
  assert.equal(h.supervisor.detail().message, "Ligando o banco…");
  await h.c.advance(38000); await flush();
  assert.equal(h.hosts[0].stopped, 0, "never stopped while it starts");
  assert.equal(h.hosts.length, 1);
  assert.ok(!h.phases().includes("repairing"));
  h.hosts[0].succeed(); await flush();
  assert.equal(h.supervisor.status(), "ready");
});

test("still stuck after 160 s (past the 90 s PostgreSQL wait): stops the attempt, repairs and starts again", async () => {
  const h = harness();
  void h.supervisor.start();
  await h.c.advance(90000); await flush();
  assert.equal(h.hosts[0].stopped, 0);
  await h.c.advance(70000); await flush();
  assert.equal(h.hosts[0].stopped, 1);
  assert.equal(h.hosts.length, 2);
  assert.ok(h.logs.includes("start still not ready after 160 s"));
});

test("second failure after a repair: simple message, the cause, and a retry with backoff", async () => {
  const h = harness();
  void h.supervisor.start();
  h.hosts[0].fail("postgres_start_failed"); await flush(); await flush();
  h.hosts[1].fail("postgres_start_failed"); await flush(); await flush();
  const detail = h.supervisor.detail();
  assert.equal(detail.phase, "failed");
  assert.equal(detail.message, "O banco deste computador não ligou.");
  assert.equal(detail.cause, "O banco de dados deste computador não iniciou.");
  assert.equal(h.hosts.length, 2);
  await h.c.advance(2000); await flush();
  assert.equal(h.hosts.length, 3, "retried after the backoff");
});

test("port held by another program: repair reports it and does not loop", async () => {
  const h = harness({ repair: async () => ({ ok: false, blocked: "port_in_use", actions: [{ message: "A porta 8787 está sendo usada por outro programa (outro.exe)." }] }) });
  void h.supervisor.start();
  h.hosts[0].fail("port_in_use"); await flush(); await flush();
  const detail = h.supervisor.detail();
  assert.equal(detail.code, "port_in_use");
  assert.equal(detail.cause, "Outro programa está usando a porta do servidor local.");
  assert.deepEqual(detail.actions, ["A porta 8787 está sendo usada por outro programa (outro.exe)."]);
  assert.equal(h.hosts.length, 1);
});

test("only one server at a time: a second start while running does nothing", async () => {
  const h = harness();
  void h.supervisor.start(); void h.supervisor.start(); void h.supervisor.resume();
  await flush();
  assert.equal(h.hosts.length, 1);
});

test("'Corrigir agora' stops the running server, repairs and starts one new server", async () => {
  const h = harness();
  void h.supervisor.start();
  const done = h.supervisor.repairNow();
  await flush(); await flush();
  assert.equal(h.hosts[0].stopped, 1);
  assert.equal(h.hosts.length, 2);
  h.hosts[1].succeed();
  const detail = await done;
  assert.equal(detail.phase, "ready");
});

test("paused for a database move: no restart until resumed", async () => {
  const h = harness();
  void h.supervisor.start();
  h.hosts[0].succeed(); await flush();
  await h.supervisor.stop();
  assert.equal(h.supervisor.status(), "stopped");
  await h.c.advance(120000);
  assert.equal(h.hosts.length, 1);
  void h.supervisor.resume(); await flush();
  assert.equal(h.hosts.length, 2);
});

test("legacy channel never receives values the old screens do not know", () => {
  for (const phase of ["inactive", "starting", "slow", "recovering", "repairing", "ready", "retrying", "failed"])
    assert.ok(["inactive", "starting", "ready", "retrying"].includes(legacyStatus(phase)), phase);
});

test("the log never keeps passwords or connection strings", () => {
  const line = sanitizeLogLine("Npgsql failed Host=127.0.0.1;Password=Segredo123;User=hm postgres://hm:Segredo123@127.0.0.1:55433/db token=abc.def key: K1");
  assert.doesNotMatch(line, /Segredo123|abc\.def|K1/);
});

// Real local-api-host: the host reports the failure and exits → the start ends at once, not after 55 s.
test("host failure is reported immediately with its real cause", async t => {
  const descriptor = Object.getOwnPropertyDescriptor(process, "platform");
  Object.defineProperty(process, "platform", { ...descriptor, value: "win32" });
  t.after(() => Object.defineProperty(process, "platform", descriptor));
  const child = new EventEmitter();
  child.stdin = { write: () => true }; child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
  child.exitCode = null; child.signalCode = null; child.kill = () => {};
  const stages = []; const logs = [];
  const host = startLocalApiHost({ executablePath: "C:\\HouseMix\\runtime\\local-api-host\\HouseMix.OfflineFirst.Host.exe",
    env: { HOUSEMIX_LOCAL_API_ENABLED: "true" }, spawnProcess: () => child,
    onStage: (name, ms) => stages.push([name, ms]), onLog: line => logs.push(line) });
  const began = Date.now();
  child.stdout.emit("data", Buffer.from("HOUSEMIX_LOCAL_API_STAGE:credential:12\nHOUSEMIX_LOCAL_API_STAGE:postgres:430\n"));
  child.stderr.emit("data", Buffer.from("Npgsql: password authentication failed Password=Segredo\nHOUSEMIX_LOCAL_API_STAGE_FAILED:schema:PostgresException\nHOUSEMIX_LOCAL_API_START_FAILED:schema_upgrade_failed\n"));
  child.exitCode = 1; child.emit("exit", 1);
  await assert.rejects(host.ready, error => error.code === "schema_upgrade_failed" && error.diagnostics.length === 3);
  assert.ok(Date.now() - began < 1000);
  assert.deepEqual(stages, [["credential", 12], ["postgres", 430]]);
  assert.ok(logs.every(line => !line.includes("Segredo")));
  await host.stop();
});

test("PostgreSQL still recovering after 160 s while its log advances: never stopped or repaired, the screen explains", async () => {
  const h = harness();
  void h.supervisor.start();
  for (let s = 5; s <= 600; s += 5) { await h.c.advance(5000); h.hosts[0].hooks.onProgress("postgres"); }
  await flush();
  assert.equal(h.hosts[0].stopped, 0, "never stopped while it recovers");
  assert.equal(h.hosts.length, 1);
  assert.ok(!h.phases().includes("repairing"));
  assert.equal(h.supervisor.detail().phase, "recovering");
  assert.equal(h.supervisor.detail().message, recoveringMessage);
  assert.equal(h.published.at(-1).status, "starting", "old screens keep seeing 'starting'");
  assert.equal(h.logs.filter(line => line === "postgres still recovering, waiting").length, 1, "logged once, not every 5 s");
  h.hosts[0].succeed(); await flush();
  assert.equal(h.supervisor.status(), "ready");
});

test("progress stops: the 160 s guard applies again from the last report", async () => {
  const h = harness();
  void h.supervisor.start();
  await h.c.advance(100000); h.hosts[0].hooks.onProgress("postgres");
  await h.c.advance(159000); await flush();
  assert.equal(h.hosts[0].stopped, 0);
  await h.c.advance(1000); await flush();
  assert.equal(h.hosts[0].stopped, 1);
});

test("repair finds the database recovering: it waits and looks again, never 'não ligou'", async () => {
  const h = harness({ repair: async () => ({ ok: false, blocked: "recovering", actions: [{ message: "O banco está se recuperando; o House Mix espera ele terminar." }] }) });
  void h.supervisor.start();
  h.hosts[0].fail("postgres_start_failed"); await flush(); await flush();
  assert.equal(h.supervisor.detail().phase, "recovering");
  assert.equal(h.supervisor.detail().message, recoveringMessage);
  assert.ok(!h.phases().includes("failed"));
  assert.equal(h.hosts.length, 1);
  await h.c.advance(10000); await flush();
  assert.equal(h.hosts.length, 2, "tried again after 10 s");
  h.hosts[1].succeed(); await flush();
  assert.equal(h.supervisor.status(), "ready");
});
