"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { moveDatabase } = require("./database-move.cjs");
const { parseDisks, suggestStorage, createDiskReader } = require("./local-disks.cjs");

function station() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hmd-move-root-"));
  const data = path.join(root, "managed-postgres", "data");
  fs.mkdirSync(path.join(data, "base", "1"), { recursive: true });
  fs.mkdirSync(path.join(data, "pg_notify"));
  fs.writeFileSync(path.join(data, "PG_VERSION"), "17\n");
  fs.writeFileSync(path.join(data, "base", "1", "1259"), Buffer.alloc(300_000, 7));
  fs.writeFileSync(path.join(root, "activation-path.json"), JSON.stringify({ owner: "o", database: root, media: path.join(root, "media") }));
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "hmd-move-dest-"));
  return { root, data, destination: path.join(target, "HouseMix-Dados") };
}
const config = root => JSON.parse(fs.readFileSync(path.join(root, "activation-path.json"), "utf8"));

function runtime(counts = () => ({ programs: 3, musicas: 10 })) {
  const calls = [];
  return { calls, stop: async () => calls.push("stop"), resume: async () => calls.push("resume"),
    inventory: async () => { calls.push("inventory"); return counts(); }, freeBytes: async () => 10 * 1024 ** 3 };
}

test("moves, verifies, switches and only then deletes the old cluster", { skip: process.platform !== "win32" && "Windows drive paths" }, async () => {
  const { root, destination } = station();
  const rt = runtime(), phases = new Set();
  const result = await moveDatabase({ root, destination, ...rt, report: p => phases.add(p.phase) });
  assert.deepEqual(rt.calls, ["inventory", "stop", "resume", "inventory"]);
  assert.equal(config(root).database, destination);
  assert.equal(fs.existsSync(path.join(root, "managed-postgres")), false, "old cluster removed after validation");
  assert.equal(fs.readFileSync(path.join(destination, "managed-postgres", "data", "base", "1", "1259")).length, 300_000);
  assert.ok(fs.existsSync(path.join(destination, "managed-postgres", "data", "pg_notify")), "empty folders are kept");
  assert.equal(fs.readdirSync(root).some(name => name.startsWith("managed-postgres.moved-")), false);
  assert.deepEqual([...phases], ["move-check", "move-stop", "move-copy", "move-verify", "move-switch", "move-start", "move-cleanup"]);
  assert.equal(result.files, 2);
  assert.equal(result.rows, 13);
});

test("different counts after the switch restore the old folder and keep the copy", { skip: process.platform !== "win32" && "Windows drive paths" }, async () => {
  const { root, destination } = station();
  let n = 0;
  const rt = runtime(() => (++n === 1 ? { programs: 3 } : { programs: 2 }));
  await assert.rejects(moveDatabase({ root, destination, ...rt }), error => error.message === "integrity" && error.keptCopy === destination);
  assert.equal(config(root).database, root, "configuration restored");
  assert.ok(fs.existsSync(path.join(root, "managed-postgres", "data", "PG_VERSION")), "original folder back in place");
  assert.ok(fs.existsSync(path.join(destination, "managed-postgres", "data", "PG_VERSION")), "verified copy kept for review");
  assert.deepEqual(rt.calls, ["inventory", "stop", "resume", "inventory", "stop", "resume"]);
});

test("cancel during the copy removes only the incomplete copy and restarts the original", { skip: process.platform !== "win32" && "Windows drive paths" }, async () => {
  const { root, destination } = station();
  const rt = runtime(), controller = new AbortController();
  await assert.rejects(moveDatabase({ root, destination, ...rt, signal: controller.signal,
    report: p => { if (p.phase === "move-copy") controller.abort(); } }), /cancelled/);
  assert.equal(fs.existsSync(destination), false);
  assert.equal(config(root).database, root);
  assert.ok(fs.existsSync(path.join(root, "managed-postgres", "data", "PG_VERSION")));
  assert.equal(rt.calls.at(-1), "resume");
});

test("refuses a running cluster, missing space or an existing destination without touching the original", { skip: process.platform !== "win32" && "Windows drive paths" }, async () => {
  const running = station();
  fs.writeFileSync(path.join(running.data, "postmaster.pid"), "1");
  await assert.rejects(moveDatabase({ root: running.root, destination: running.destination, ...runtime() }), /running/);
  const tight = station();
  await assert.rejects(moveDatabase({ root: tight.root, destination: tight.destination, ...runtime(), freeBytes: async () => 1000 }), /space/);
  assert.equal(fs.existsSync(tight.destination), false);
  const taken = station();
  fs.mkdirSync(taken.destination);
  await assert.rejects(moveDatabase({ root: taken.root, destination: taken.destination, ...runtime() }), /existing/);
  for (const { root } of [running, tight, taken]) assert.equal(config(root).database, root);
});

test("disks: fixed drives with free space, and new installs suggest the one with most room", { skip: process.platform !== "win32" && "Windows drive paths" }, async () => {
  const disks = parseDisks(JSON.stringify([{ DeviceID: "C:", FreeSpace: 20e9, Size: 240e9, VolumeName: "Sistema" },
    { DeviceID: "D:", FreeSpace: 800e9, Size: 1000e9, VolumeName: null }]));
  assert.deepEqual(disks.map(d => d.drive), ["C:", "D:"]);
  assert.deepEqual(suggestStorage(disks, "C:\\Windows"), { drive: "D:", free: 800e9,
    database: "D:\\HouseMix\\HouseMix-Dados", media: "D:\\HouseMix\\HouseMix-Midias" });
  assert.equal(suggestStorage([{ drive: "C:", free: 9e11, size: 1e12 }], "C:\\Windows"), null, "system disk keeps the current default");
  assert.deepEqual(parseDisks(JSON.stringify({ DeviceID: "E:", FreeSpace: 1, Size: 2 })).map(d => d.drive), ["E:"]);
  let calls = 0;
  const read = createDiskReader({ exec: (_cmd, _args, _opts, done) => { calls++; done(null, "[]"); }, now: () => 0 });
  await Promise.all([read(), read()]);
  await read();
  assert.equal(calls, 1, "cached and deduplicated");
});

test("cloud-synced and full disks are not offered for the station database", () => {
  const { parseDisks: parse, usable, isCloudFolder } = require("./local-disks.cjs");
  const list = parse(JSON.stringify([
    { DeviceID: "D:", FreeSpace: 4e11, Size: 1e12, VolumeName: "Dados", FileSystem: "NTFS" },
    { DeviceID: "G:", FreeSpace: 9e11, Size: 1e12, VolumeName: "Google Drive", FileSystem: "FAT32" },
    { DeviceID: "H:", FreeSpace: 1e9, Size: 1e12, VolumeName: "", FileSystem: "NTFS" },
  ]));
  assert.deepEqual(list.filter(usable).map(d => d.drive), ["D:"]);
  assert.equal(isCloudFolder("C:\\Users\\a\\OneDrive - Rádio\\x"), true);
  assert.equal(isCloudFolder("G:\\Meu Drive"), true);
  assert.equal(isCloudFolder("D:\\HouseMix"), false);
});
