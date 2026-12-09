import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { backupProgramsThroughCheckpoint } from "../program-backup-checkpoint.mjs";
import { programSnapshotDigest } from "../program-backup-recovery.mjs";

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "hm-checkpoint-"));
  const key = randomBytes(32), tenantId = randomUUID(), id = randomUUID();
  t.after(async () => { key.fill(0); await rm(directory, { recursive: true, force: true }); });
  const events = [1, 2, 3].map(version => ({ id: randomUUID(), program_id: id, sequence: String(version), version,
    data: { nome: `Program ${version}`, ativo: true } }));
  const checkpoint = n => ({ tenantId, cursor: String(n), snapshotSha256: programSnapshotDigest(n ? [{ id, version: n, data: events[n-1].data }] : []) });
  return { directory, key, tenantId, events, checkpoint };
}
const page = events => ({ events, cursor: events.at(-1).sequence, has_more: false });

test("checkpoint backup excludes concurrent writes, then catches up", async t => {
  const f = await fixture(t);
  const loadPage = async after => page(f.events.slice(Number(after)));
  const first = await backupProgramsThroughCheckpoint({ ...f, loadCheckpoint: async () => f.checkpoint(2), loadPage });
  assert.equal(first.verified, true);
  assert.equal(first.cursor, "2");
  const second = await backupProgramsThroughCheckpoint({ ...f, loadCheckpoint: async () => f.checkpoint(3), loadPage });
  assert.equal(second.verified, true);
  assert.equal(second.cursor, "3");
  await assert.rejects(backupProgramsThroughCheckpoint({ ...f, loadCheckpoint: async () => f.checkpoint(2), loadPage }), /backup_source_behind_archive/);
});

test("bounded catch-up remains unverified until complete and rejects divergent snapshots", async t => {
  const f = await fixture(t);
  const loadPage = async after => ({ ...page([f.events[Number(after)]]), has_more: Number(after) < 2 });
  const opts = { ...f, loadCheckpoint: async () => f.checkpoint(3), loadPage };
  const partial = await backupProgramsThroughCheckpoint({ ...opts, maxPages: 1 });
  assert.equal(partial.verified, false);
  assert.equal(partial.cursor, "1");
  const done = await backupProgramsThroughCheckpoint(opts);
  assert.equal(done.verified, true);
  await assert.rejects(backupProgramsThroughCheckpoint({ ...opts, loadCheckpoint: async () => ({ ...f.checkpoint(3), snapshotSha256: "0".repeat(64) }) }), /backup_snapshot_mismatch/);
  await assert.rejects(backupProgramsThroughCheckpoint({ ...opts, loadCheckpoint: async () => ({ ...f.checkpoint(3), tenantId: randomUUID() }) }), /invalid_backup_source_checkpoint/);
});
