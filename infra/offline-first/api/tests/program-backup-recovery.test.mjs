import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { backupProgramJournal } from "../program-backup.mjs";
import { inspectProgramBackup } from "../program-backup-recovery.mjs";

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "housemix-recovery-test-"));
  const key = randomBytes(32), tenantId = randomUUID(), programId = randomUUID();
  t.after(async () => { key.fill(0); await rm(directory, { recursive: true, force: true }); });
  return { directory, key, tenantId, programId };
}
const event = (programId, sequence, version, data) => ({ id: randomUUID(), program_id: programId, sequence, version, data });

test("verified replay reconstructs latest versions and checks independent checkpoint", async t => {
  const f = await fixture(t);
  const second = randomUUID();
  const events = [event(f.programId, "1", 1, { nome: "A", ativo: true }),
    event(second, "2", 1, { nome: "B", ativo: true }),
    event(f.programId, "3", 2, { nome: "A", ativo: false, deleted_at: "2026-12-09T00:00:00Z" })];
  await backupProgramJournal({ ...f, loadPage: async after => {
    const e = events[Number(after)];
    return { events: [e], cursor: e.sequence, has_more: e.sequence !== "3" };
  }});
  const result = await inspectProgramBackup({ ...f, expectedCursor: "3" });
  assert.equal(result.cursor, "3");
  assert.equal(result.programs, 2);
  assert.match(result.snapshotSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(await inspectProgramBackup({ ...f, expectedCursor: "3" }), result);
  await assert.rejects(inspectProgramBackup({ ...f, expectedCursor: "4" }), /backup_checkpoint_mismatch/);
  await assert.rejects(inspectProgramBackup({ ...f, expectedCursor: "2" }), /backup_journal_gap/);
  const files = (await readdir(f.directory)).sort();
  await rename(join(f.directory, files[1]), join(f.directory, `${files[1]}.held`));
  await assert.rejects(inspectProgramBackup({ ...f, expectedCursor: "3" }), /backup_journal_gap/);
});

test("verified replay rejects program version gaps even with contiguous journal", async t => {
  const f = await fixture(t);
  const events = [event(f.programId, "1", 1, { nome: "A" }), event(f.programId, "2", 3, { nome: "B" })];
  await backupProgramJournal({ ...f, loadPage: async () => ({ events, cursor: "2", has_more: false }) });
  await assert.rejects(inspectProgramBackup({ ...f, expectedCursor: "2" }), /backup_program_version_gap/);
});

test("empty archive is valid only against zero and malformed checkpoints fail closed", async t => {
  const f = await fixture(t);
  assert.equal((await inspectProgramBackup({ ...f, expectedCursor: "0" })).programs, 0);
  await assert.rejects(inspectProgramBackup({ ...f, expectedCursor: "1" }), /backup_checkpoint_mismatch/);
  await assert.rejects(inspectProgramBackup({ ...f, expectedCursor: "9223372036854775808" }), /invalid_recovery_configuration/);
});
