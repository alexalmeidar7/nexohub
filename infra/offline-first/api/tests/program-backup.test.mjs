import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, unlink, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { backupProgramJournal, replicateProgramJournal, verifyBatch } from "../program-backup.mjs";

test("encrypted journal resumes in order and rejects altered or foreign archives", async () => {
  const directory = await mkdtemp(join(tmpdir(), "housemix-backup-test-"));
  const key = randomBytes(32);
  const tenantId = randomUUID();
  const pages = new Map([
    ["0", { events: [{ sequence: "1", data: { nome: "Synthetic private payload" } }], cursor: "1", has_more: true }],
    ["1", { events: [{ sequence: "2" }], cursor: "2", has_more: false }],
    ["2", { events: [], cursor: "2", has_more: false }],
  ]);
  const calls = [];
  const options = { directory, key, tenantId, loadPage: async after => { calls.push(after); return pages.get(after); } };
  try {
    assert.deepEqual(await backupProgramJournal({ ...options, maxPages: 1 }), { cursor: "1", addedPages: 1, hasMore: true });
    assert.deepEqual(await backupProgramJournal(options), { cursor: "2", addedPages: 1, hasMore: false });
    assert.deepEqual(await backupProgramJournal(options), { cursor: "2", addedPages: 0, hasMore: false });
    assert.deepEqual(calls, ["0", "1", "2"]);
    await assert.rejects(backupProgramJournal({ ...options, tenantId: randomUUID() }));
    const [first] = (await readdir(directory)).sort();
    const path = join(directory, first);
    const content = await readFile(path);
    assert.equal(content.includes("Synthetic private payload"), false);
    content[content.length - 1] ^= 1;
    await writeFile(path, content);
    await assert.rejects(backupProgramJournal(options));
    assert.deepEqual(calls, ["0", "1", "2"]);
  } finally {
    key.fill(0);
    for (const name of await readdir(directory)) await unlink(join(directory, name));
    await rmdir(directory);
  }
});

test("the reserve receives only missing batches and rejects a valid but divergent journal", async () => {
  const source = await mkdtemp(join(tmpdir(), "hm-source-"));
  const destination = await mkdtemp(join(tmpdir(), "hm-reserve-"));
  const divergent = await mkdtemp(join(tmpdir(), "hm-divergent-"));
  const key = randomBytes(32);
  const tenantId = randomUUID();
  const page = (cursor, name) => ({ events: [{ sequence: cursor, data: { nome: name } }], cursor, has_more: cursor === "1" });
  try {
    await backupProgramJournal({ directory: source, key, tenantId,
      loadPage: async after => after === "0" ? page("1", "First") : page("2", "Second") });
    await backupProgramJournal({ directory: divergent, key, tenantId, maxPages: 1,
      loadPage: async () => page("1", "Independent change") });
    const [first] = (await readdir(source)).sort();
    const bytes = (await readFile(join(source, first))).length;
    const options = { source, destination, tenantId, key, maxBytes: bytes };
    assert.deepEqual(await replicateProgramJournal(options), { cursor: "1", sourceCursor: "2", copiedBytes: bytes, caughtUp: false });
    const complete = await replicateProgramJournal({ ...options, maxBytes: 4096 });
    assert.equal(complete.cursor, "2");
    assert.equal(complete.caughtUp, true);
    assert.equal((await replicateProgramJournal({ ...options, maxBytes: 0 })).copiedBytes, 0);
    const before = await readFile(join(divergent, first));
    await assert.rejects(replicateProgramJournal({ ...options, destination: divergent }), /backup_replica_conflict/);
    assert.deepEqual(await readFile(join(divergent, first)), before);
    await assert.rejects(replicateProgramJournal({ ...options, tenantId: randomUUID() }));
  } finally {
    key.fill(0);
    for (const directory of [source, destination, divergent]) {
      for (const filename of await readdir(directory)) await unlink(join(directory, filename));
      await rmdir(directory);
    }
  }
});

test("the v2 archive retains exact provenance and is isolated from legacy v1", async () => {
  const directory = await mkdtemp(join(tmpdir(), "hm-provenance-"));
  const key = randomBytes(32);
  const tenantId = randomUUID();
  const event = {
    sequence: "1", id: randomUUID(), program_id: randomUUID(), device_id: randomUUID(),
    operation_id: randomUUID(), operator_subject: "operator-test", version: 1,
    created_at: "2026-12-11T09:11:02.123456Z", data: { nome: "Program" },
  };
  const options = { directory, key, tenantId, format: "v2" };
  const load = row => async () => ({ events: [row], cursor: "1", has_more: false });
  try {
    await assert.rejects(backupProgramJournal({
      ...options, loadPage: load({ ...event, device_id: null }),
    }), /invalid_backup_event_provenance/);
    await backupProgramJournal({ ...options, loadPage: load(event) });
    const [filename] = await readdir(directory);
    const bytes = await readFile(join(directory, filename));
    assert.deepEqual(verifyBatch(bytes, key, tenantId, filename, 1n, 1n, "v2"), [event]);
    assert.throws(() => verifyBatch(bytes, key, tenantId, filename, 1n, 1n));
  } finally {
    key.fill(0);
    for (const filename of await readdir(directory)) await unlink(join(directory, filename));
    await rmdir(directory);
  }
});
