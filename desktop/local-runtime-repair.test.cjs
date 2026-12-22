const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRuntimeRepair, lastLogProgress } = require("./local-runtime-repair.cjs");

const runtimeDir = "C:\\Program Files\\House Mix\\resources\\runtime";
const hostExe = runtimeDir + "\\local-api-host\\HouseMix.OfflineFirst.Host.exe";
const nodeExe = runtimeDir + "\\node\\node.exe";

function station(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hm-repair-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true })); // only the scratch folder this test created
  const data = path.join(root, "managed-postgres", "data");
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, "PG_VERSION"), "17\n");
  fs.writeFileSync(path.join(data, "base-file"), "station data");
  return { root, data };
}

function system({ processes = [], listener = null, ready = 0, stopCode = 0 } = {}) {
  const killed = []; const pgCalls = [];
  return {
    killed, pgCalls,
    processes: async () => processes,
    listener: async () => listener,
    kill: async pid => { killed.push(pid); },
    pgCtl: async args => { pgCalls.push(args); return { code: stopCode }; },
    pgReady: async () => ({ code: ready }),
  };
}

test("port 8787 held by an old House Mix server: that process is ended", async t => {
  const { root } = station(t);
  const s = system({ processes: [{ ProcessId: 4100, Name: "HouseMix.OfflineFirst.Host.exe", ExecutablePath: hostExe },
    { ProcessId: 4200, Name: "node.exe", ExecutablePath: nodeExe, CommandLine: `"${nodeExe}" "${runtimeDir}\\api\\server.mjs"` }],
    listener: { ProcessId: 4200, Name: "node.exe", ExecutablePath: nodeExe } });
  const messages = [];
  const result = await createRuntimeRepair({ runtimeDir, root, system: s, sleep: async () => {} }).repair(m => messages.push(m));
  assert.equal(result.ok, true);
  assert.deepEqual(s.killed, [4100, 4200]);
  assert.ok(messages[0].startsWith("Encerrando um processo antigo"));
});

test("port 8787 held by another program: nothing is ended, the program is named", async t => {
  const { root } = station(t);
  const s = system({ processes: [{ ProcessId: 77, Name: "node.exe", ExecutablePath: "C:\\Tools\\node.exe", CommandLine: "node C:\\proj\\api\\server.mjs" }],
    listener: { ProcessId: 77, Name: "node.exe", ExecutablePath: "C:\\Tools\\node.exe" } });
  const result = await createRuntimeRepair({ runtimeDir, root, system: s, sleep: async () => {} }).repair();
  assert.equal(result.ok, false);
  assert.equal(result.blocked, "port_in_use");
  assert.deepEqual(s.killed, []);
  assert.match(result.actions[0].message, /node\.exe/);
});

test("power loss: a stale postmaster.pid is set aside, never deleted, and data stays untouched", async t => {
  const { root, data } = station(t);
  fs.writeFileSync(path.join(data, "postmaster.pid"), "99999\n" + data + "\n");
  const before = fs.readdirSync(data).filter(name => name !== "postmaster.pid").sort();
  const s = system({ processes: [] });
  const result = await createRuntimeRepair({ runtimeDir, root, system: s, sleep: async () => {} }).repair();
  assert.equal(result.ok, true);
  const after = fs.readdirSync(data);
  assert.ok(!after.includes("postmaster.pid"));
  const parked = after.filter(name => name.startsWith("postmaster.pid.antigo-"));
  assert.equal(parked.length, 1);
  assert.equal(fs.readFileSync(path.join(data, parked[0]), "utf8").split("\n")[0], "99999");
  assert.deepEqual(after.filter(name => !name.startsWith("postmaster.pid")).sort(), before);
  assert.equal(fs.readFileSync(path.join(data, "base-file"), "utf8"), "station data");
  assert.deepEqual(s.pgCalls, []);
});

test("lock number reused by another program after a crash: treated as stale", async t => {
  const { root, data } = station(t);
  fs.writeFileSync(path.join(data, "postmaster.pid"), "1234\n");
  const s = system({ processes: [{ ProcessId: 1234, Name: "chrome.exe", ExecutablePath: "C:\\Chrome\\chrome.exe" }] });
  await createRuntimeRepair({ runtimeDir, root, system: s, sleep: async () => {} }).repair();
  assert.ok(fs.readdirSync(data).some(name => name.startsWith("postmaster.pid.antigo-")));
  assert.deepEqual(s.killed, [], "the other program is not touched");
});

test("PostgreSQL running but not answering: restarted with pg_ctl, never killed, lock kept", async t => {
  const { root, data } = station(t);
  fs.writeFileSync(path.join(data, "postmaster.pid"), "5555\n");
  const s = system({ processes: [{ ProcessId: 5555, Name: "postgres.exe", ExecutablePath: runtimeDir + "\\postgres\\bin\\postgres.exe" }], ready: 2, stopCode: 1 });
  await createRuntimeRepair({ runtimeDir, root, system: s, sleep: async () => {} }).repair();
  assert.deepEqual(s.killed, []);
  assert.deepEqual(s.pgCalls.map(args => args[3]), ["fast", "immediate"]);
  assert.ok(fs.existsSync(path.join(data, "postmaster.pid")), "pg_ctl owns its lock; the repair does not move it");
});

test("healthy PostgreSQL: the repair only retries", async t => {
  const { root, data } = station(t);
  fs.writeFileSync(path.join(data, "postmaster.pid"), "5555\n");
  const s = system({ processes: [{ ProcessId: 5555, Name: "postgres.exe", ExecutablePath: "x" }], ready: 0 });
  const result = await createRuntimeRepair({ runtimeDir, root, system: s, sleep: async () => {} }).repair();
  assert.deepEqual(result.actions.map(a => a.kind), ["retry"]);
  assert.deepEqual(s.pgCalls, []);
});

test("chosen database folder (activation-path.json) is the one inspected", async t => {
  const { root } = station(t);
  const chosen = fs.mkdtempSync(path.join(os.tmpdir(), "hm-chosen-"));
  t.after(() => fs.rmSync(chosen, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "activation-path.json"), JSON.stringify({ database: chosen }));
  const repair = createRuntimeRepair({ runtimeDir, root, system: system() });
  assert.equal(repair.databaseFolder(), path.join(chosen, "managed-postgres", "data"));
});

test("House Mix's node running another project's server.mjs is not ended", async t => {
  const { root } = station(t);
  const s = system({ processes: [{ ProcessId: 88, Name: "node.exe", ExecutablePath: nodeExe, CommandLine: `"${nodeExe}" C:\\outro\\api\\server.mjs` }],
    listener: { ProcessId: 88, Name: "node.exe", ExecutablePath: nodeExe } });
  const result = await createRuntimeRepair({ runtimeDir, root, system: s, sleep: async () => {} }).repair();
  assert.deepEqual(s.killed, []);
  assert.equal(result.blocked, "port_in_use");
});

test("PostgreSQL running, not answering, but its log moved in the last 30 s: it is left alone to finish recovering", async t => {
  const { root, data } = station(t);
  fs.writeFileSync(path.join(data, "postmaster.pid"), "5555\n");
  const log = path.join(path.dirname(data), "postgres.log");
  const s = { ...system({ processes: [{ ProcessId: 5555, Name: "postgres.exe", ExecutablePath: runtimeDir + "\\postgres\\bin\\postgres.exe" }], ready: 2 }),
    lastProgressAt: file => (file === log ? 1_000_000 : null), now: () => 1_000_000 + 12_000 };
  const result = await createRuntimeRepair({ runtimeDir, root, system: s, sleep: async () => {} }).repair();
  assert.equal(result.ok, false);
  assert.equal(result.blocked, "recovering");
  assert.deepEqual(s.pgCalls, [], "no stop, fast or immediate");
  assert.deepEqual(s.killed, []);
  assert.equal(result.actions.at(-1).message, "O banco está se recuperando; o House Mix espera ele terminar.");
  assert.ok(fs.existsSync(path.join(data, "postmaster.pid")), "the lock of a live server is kept");
});

test("PostgreSQL running, not answering and its log quiet for over 30 s: it is restarted as stuck", async t => {
  const { root, data } = station(t);
  fs.writeFileSync(path.join(data, "postmaster.pid"), "5555\n");
  const s = { ...system({ processes: [{ ProcessId: 5555, Name: "postgres.exe", ExecutablePath: runtimeDir + "\\postgres\\bin\\postgres.exe" }], ready: 2 }),
    lastProgressAt: () => 1_000_000, now: () => 1_000_000 + 31_000 };
  const result = await createRuntimeRepair({ runtimeDir, root, system: s, sleep: async () => {} }).repair();
  assert.equal(result.ok, true);
  assert.equal(s.pgCalls[0].at(-1), "stop");
});

test("recovery progress is read from the log's own lines: refused connections and idle WAL waits do not count", t => {
  const { root, data } = station(t);
  const log = path.join(path.dirname(data), "postgres.log");
  fs.writeFileSync(log, [
    "2026-12-22 12:10:00.100 -03 [1] LOG:  database system was interrupted; last known up at 2026-12-22 11:00:00 -03",
    "2026-12-22 12:10:30.200 -03 [1] LOG:  redo in progress, elapsed time: 30.10 s, current LSN: 0/9A000000",
    "2026-12-22 12:11:00.000 -03 [2] LOG:  waiting for WAL to become available at 0/1002000",
    "2026-12-22 12:12:06.204 -03 [3] FATAL:  the database system is not accepting connections",
    "2026-12-22 12:12:06.204 -03 [3] DETAIL:  Hot standby mode is disabled.",
    ""].join("\n"));
  assert.equal(lastLogProgress(log), Date.parse("2026-12-22T12:10:30.200-03:00"));
  fs.writeFileSync(log, "2026-12-22 12:12:06.204 -03 [3] FATAL:  the database system is not accepting connections\n");
  assert.equal(lastLogProgress(log), null);
  assert.equal(lastLogProgress(path.join(root, "missing.log")), null);
});
