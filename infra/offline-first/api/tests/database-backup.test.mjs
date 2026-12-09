import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { mkdtemp, rm, readFile, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { sealDatabaseBackup, verifyDatabaseBackup } from "../database-backup.mjs";

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "hm-database-backup-"));
  const key = randomBytes(32), tenantId = randomUUID(), backupId = randomUUID();
  t.after(async () => { key.fill(0); await rm(directory, { recursive: true, force: true }); });
  return { directory, key, tenantId, backupId, maxBytes: 1024 * 1024 };
}

test("database backup streams, authenticates and never overwrites a published archive", async t => {
  const f = await fixture(t);
  const data = Buffer.concat([Buffer.from("PGDMP synthetic private content"), randomBytes(256 * 1024)]);
  const makeStream = () => Readable.from([data.subarray(0, 128), data.subarray(128)]);
  const result = await sealDatabaseBackup({ ...f, stream: makeStream() });
  assert.equal(result.sha256, createHash("sha256").update(data).digest("hex"));
  assert.equal(result.bytes, data.length);
  const raw = await readFile(result.path);
  assert.equal(raw.includes("synthetic private content"), false);
  assert.deepEqual(await verifyDatabaseBackup({ ...f, path: result.path }), {
    tenantId: f.tenantId, backupId: f.backupId, bytes: result.bytes, sha256: result.sha256,
  });
  await assert.rejects(sealDatabaseBackup({ ...f, stream: makeStream() }), { code: "EEXIST" });
  assert.deepEqual(await readFile(result.path), raw);
  await assert.rejects(verifyDatabaseBackup({ ...f, path: result.path, tenantId: randomUUID() }));
  await assert.rejects(verifyDatabaseBackup({ ...f, path: result.path, backupId: randomUUID() }));
  raw[raw.length - 1] ^= 1;
  await writeFile(result.path, raw);
  await assert.rejects(verifyDatabaseBackup({ ...f, path: result.path }));
});

test("failed producer and byte budget leave no published or temporary archive", async t => {
  const f = await fixture(t);
  await assert.rejects(sealDatabaseBackup({ ...f, stream: Readable.from([Buffer.from("partial")]),
    finish: async () => { throw new Error("pg_dump_failed"); } }), /pg_dump_failed/);
  await assert.rejects(sealDatabaseBackup({ ...f, maxBytes: 2, stream: Readable.from([Buffer.from("too big")]) }), /database_backup_budget_exceeded/);
  assert.deepEqual(await readdir(join(f.directory, f.tenantId)), []);
});
