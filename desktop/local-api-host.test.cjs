const { EventEmitter } = require("node:events");
const { mkdir, mkdtemp, writeFile, unlink, rmdir } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { startLocalApiHost } = require("./local-api-host.cjs");

function onWindows(t) {
  const descriptor = Object.getOwnPropertyDescriptor(process, "platform");
  Object.defineProperty(process, "platform", { ...descriptor, value: "win32" });
  t.after(() => Object.defineProperty(process, "platform", descriptor));
}

function fakeChild() {
  const child = new EventEmitter();
  child.stdin = { write: () => true };
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.exitCode = null;
  child.signalCode = null;
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    child.exitCode = 0;
    child.emit("exit", 0, null);
    return true;
  };
  return child;
}

test("does not start an unprovisioned host without explicit activation", async (t) => {
  onWindows(t);
  let spawned = false;
  const host = startLocalApiHost({
    executablePath: path.resolve("host.exe"), env: {},
    spawnProcess: () => { spawned = true; }
  });
  assert.equal(host.configured, false);
  assert.equal(await host.ready, false);
  assert.equal(spawned, false);
});

test("starts the provisioned Windows host without a manual flag and honors explicit disablement", async (t) => {
  onWindows(t);
  const root = await mkdtemp(path.join(tmpdir(), "housemix-host-"));
  const app = path.join(root, "HouseMix");
  const directory = path.join(app, "OfflineFirst");
  const credential = path.join(directory, "database-credential.bin");
  await mkdir(directory, { recursive: true });
  await writeFile(credential, "synthetic encrypted credential placeholder");
  t.after(async () => {
    await unlink(credential);
    await rmdir(directory);
    await rmdir(app);
    await rmdir(root);
  });
  const child = fakeChild();
  const executablePath = path.resolve("host.exe");
  const env = { LOCALAPPDATA: root };
  let spawned = 0;
  const spawnProcess = (_file, _args, options) => {
    spawned++;
    assert.equal(options.env.HOUSEMIX_ENABLE_LOCAL_PROGRAMS, "true");
    assert.equal(options.env.HOUSEMIX_ENABLE_LOCAL_MUSIC, "true");
    return child;
  };
  const host = startLocalApiHost({ executablePath, env, spawnProcess });
  child.stdout.emit("data", Buffer.from("HOUSEMIX_LOCAL_API_READY\n"));
  assert.equal(await host.ready, true);
  assert.equal(startLocalApiHost({
    executablePath, env: { ...env, HOUSEMIX_LOCAL_API_ENABLED: "false" }, spawnProcess,
  }).configured, false);
  assert.equal(spawned, 1);
});

test("requires an absolute host path", (t) => {
  onWindows(t);
  assert.throws(() => startLocalApiHost({
    executablePath: "host.exe", env: { HOUSEMIX_LOCAL_API_ENABLED: "true" }
  }), /absolute/);
});

test("resolves bundled Node and API paths from the runtime root", async (t) => {
  onWindows(t);
  const child = fakeChild();
  let options;
  const executablePath = path.resolve("resources/runtime/local-api-host/HouseMix.OfflineFirst.Host.exe");
  const host = startLocalApiHost({
    executablePath, env: { HOUSEMIX_LOCAL_API_ENABLED: "true" },
    spawnProcess: (_file, _args, value) => { options = value; return child; }
  });
  const root = path.resolve("resources/runtime");
  assert.equal(options.env.HOUSEMIX_LOCAL_API_NODE_PATH, path.join(root, "node", "node.exe"));
  assert.equal(options.env.HOUSEMIX_LOCAL_API_SCRIPT_PATH, path.join(root, "api", "server.mjs"));
  assert.equal(options.env.HOUSEMIX_LOCAL_API_WORKING_DIRECTORY, path.join(root, "api"));
  child.stdout.emit("data", Buffer.from("HOUSEMIX_LOCAL_API_READY\n"));
  assert.equal(await host.ready, true);
  await host.stop();
});

test("waits for readiness and stops the supervised process", async (t) => {
  onWindows(t);
  const child = fakeChild();
  const host = startLocalApiHost({
    executablePath: path.resolve("host.exe"),
    env: { HOUSEMIX_LOCAL_API_ENABLED: "true" },
    spawnProcess: () => child
  });
  child.stdout.emit("data", Buffer.from("starting\n"));
  let ready = false;
  host.ready.then(() => { ready = true; });
  await Promise.resolve();
  assert.equal(ready, false);
  child.stdout.emit("data", Buffer.from("HOUSEMIX_LOCAL_API_READY\n"));
  assert.equal(await host.ready, true);
  await host.stop();
  assert.equal(child.killed, true);
});

test("an unfinished schema upgrade fails at once with its real reason and no secrets", async (t) => {
  onWindows(t);
  const child = fakeChild();
  const { failureMessage } = require("./local-api-host.cjs");
  const host = startLocalApiHost({ executablePath: path.resolve("host.exe"), env: { HOUSEMIX_LOCAL_API_ENABLED: "true" },
    spawnProcess: () => child });
  const began = Date.now();
  child.stdout.emit("data", Buffer.from("HOUSEMIX_LOCAL_API_STAGE:credential:9\nHOUSEMIX_LOCAL_API_STAGE:postgres:420\n"));
  child.stderr.emit("data", Buffer.from(
    "HOUSEMIX_LOCAL_API_STAGE_FAILED:schema:InvalidOperationException\n" +
    "HOUSEMIX_LOCAL_API_FAILURE_REASON:InvalidOperationException: Incomplete local campaigns migration (records check v12) postgres://housemix_runtime:Segredo@127.0.0.1:55433/housemix_local\n" +
    "HOUSEMIX_LOCAL_API_START_FAILED:schema_upgrade_failed\n"));
  child.exitCode = 1;
  child.emit("exit", 1, null);
  await assert.rejects(host.ready, error => {
    assert.equal(error.code, "schema_upgrade_failed");
    assert.match(error.reason, /^InvalidOperationException: Incomplete local campaigns migration \(records check v12\)/);
    assert.doesNotMatch(error.reason + error.diagnostics.join("\n"), /Segredo/);
    return true;
  });
  assert.ok(Date.now() - began < 1000, "no blind wait");
  assert.equal(failureMessage("schema_upgrade_failed"), "A atualização do banco não terminou.");
});

test("a host silent for 40 s while PostgreSQL starts or recovers is not given up on", async (t) => {
  onWindows(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const child = fakeChild();
  const host = startLocalApiHost({
    executablePath: path.resolve("host.exe"), env: { HOUSEMIX_LOCAL_API_ENABLED: "true" }, spawnProcess: () => child
  });
  let outcome = "pending";
  host.ready.then(() => { outcome = "ready"; }, error => { outcome = error.code; });
  t.mock.timers.tick(40000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(outcome, "pending");
  assert.equal(child.killed, false);
  child.stdout.emit("data", Buffer.from("HOUSEMIX_LOCAL_API_READY\n"));
  assert.equal(await host.ready, true);
  t.mock.timers.reset();
  await host.stop();
});

test("a host silent for longer than the 90 s PostgreSQL wait is reported as stuck", async (t) => {
  onWindows(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const child = fakeChild();
  const host = startLocalApiHost({
    executablePath: path.resolve("host.exe"), env: { HOUSEMIX_LOCAL_API_ENABLED: "true" }, spawnProcess: () => child
  });
  t.mock.timers.tick(90000);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(10000);
  await assert.rejects(host.ready, error => error.code === "health_check_timeout");
  t.mock.timers.reset();
});

test("PostgreSQL still recovering past every timer is waited for while the host reports progress", async (t) => {
  onWindows(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const child = fakeChild();
  const progress = [];
  const host = startLocalApiHost({
    executablePath: path.resolve("host.exe"), env: { HOUSEMIX_LOCAL_API_ENABLED: "true" }, spawnProcess: () => child,
    onProgress: name => progress.push(name)
  });
  let outcome = "pending";
  host.ready.then(() => { outcome = "ready"; }, error => { outcome = error.code; });
  // 6 minutes of recovery, progress every 5 s: far past the 100 s idle and 150 s total limits.
  for (let second = 5; second <= 360; second += 5) {
    t.mock.timers.tick(5000);
    child.stdout.emit("data", Buffer.from("HOUSEMIX_LOCAL_API_PROGRESS:postgres\n"));
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(outcome, "pending");
  assert.equal(child.killed, false);
  assert.equal(progress.length, 72);
  assert.equal(progress[0], "postgres");
  child.stdout.emit("data", Buffer.from("HOUSEMIX_LOCAL_API_READY\n"));
  assert.equal(await host.ready, true);
  t.mock.timers.reset();
  await host.stop();
});

test("once the progress reports stop, the idle limit applies again", async (t) => {
  onWindows(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const child = fakeChild();
  const host = startLocalApiHost({
    executablePath: path.resolve("host.exe"), env: { HOUSEMIX_LOCAL_API_ENABLED: "true" }, spawnProcess: () => child
  });
  t.mock.timers.tick(80000);
  child.stdout.emit("data", Buffer.from("HOUSEMIX_LOCAL_API_PROGRESS:postgres\n"));
  t.mock.timers.tick(100000);
  await assert.rejects(host.ready, error => error.code === "health_check_timeout");
  t.mock.timers.reset();
});
