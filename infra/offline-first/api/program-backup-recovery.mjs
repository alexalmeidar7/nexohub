import { createHash } from "node:crypto";
import { readdir, readFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import { verifyBatch } from "./program-backup.mjs";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const batchName = /^([0-9]{19})-([0-9]{19})\.gcm$/;
const cursorPattern = /^(0|[1-9]\d{0,18})$/;
const pgMax = 9223372036854775807n;
const maxBatchBytes = 4 * 1024 * 1024;

export function canonicalProgramJournalValue(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalProgramJournalValue).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalProgramJournalValue(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function programSnapshotDigest(programs) {
  if (!Array.isArray(programs) || programs.length > 500) throw new Error("program_snapshot_too_large");
  const ordered = [...programs].sort((a, b) => a.id.localeCompare(b.id));
  return createHash("sha256").update(canonicalProgramJournalValue(ordered)).digest("hex");
}

// The callback must run inside a transaction if it writes data: the final
// source snapshot digest is only available once every batch has been read.
export async function scanProgramBackup({ directory, key, tenantId, expectedCursor, onBatch, allowNewerBatches = false, format = "v1" }) {
  if (!Buffer.isBuffer(key) || key.length !== 32 || typeof tenantId !== "string" || !uuid.test(tenantId) ||
      typeof expectedCursor !== "string" || !cursorPattern.test(expectedCursor) || BigInt(expectedCursor) > pgMax ||
      !["v1", "v2"].includes(format)) {
    throw new Error("invalid_recovery_configuration");
  }
  const programs = new Map();
  const eventDigest = createHash("sha256");
  let cursor = 0n;
  const files = (await readdir(directory)).filter(name => name.endsWith(".gcm")).sort();
  for (const filename of files) {
    if (allowNewerBatches && cursor === BigInt(expectedCursor)) break;
    const match = batchName.exec(filename);
    if (!match) throw new Error("invalid_backup_batch_name");
    const first = BigInt(match[1]), last = BigInt(match[2]);
    if (first !== cursor + 1n || last < first || last > BigInt(expectedCursor)) throw new Error("backup_journal_gap");
    const path = join(directory, filename);
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size < 28 || stat.size > maxBatchBytes) throw new Error("backup_batch_size");
    const events = verifyBatch(await readFile(path), key, tenantId, filename, first, last, format);
    for (const event of events) {
      const { id, program_id: programId, version, data } = event;
      if (typeof id !== "string" || !uuid.test(id) || typeof programId !== "string" || !uuid.test(programId) ||
          !Number.isInteger(version) || version < 1 || version > 2147483647 ||
          !data || typeof data !== "object" || Array.isArray(data)) throw new Error("invalid_backup_event");
      const previous = programs.get(programId);
      if (version !== (previous?.version ?? 0) + 1) throw new Error("backup_program_version_gap");
      if (!previous && programs.size >= 500) throw new Error("program_snapshot_too_large");
      programs.set(programId, { id: programId, version, data });
      eventDigest.update(canonicalProgramJournalValue(event)).update("\n");
    }
    if (onBatch) await onBatch(events);
    cursor = last;
  }
  if (cursor !== BigInt(expectedCursor)) throw new Error("backup_checkpoint_mismatch");
  const snapshot = [...programs.values()];
  return { cursor: cursor.toString(), programs: snapshot.length,
    eventsSha256: eventDigest.digest("hex"), snapshotSha256: programSnapshotDigest(snapshot) };
}

// Verification only. The expected cursor comes from a source checkpoint.
export function inspectProgramBackup(options) {
  return scanProgramBackup({ ...options, onBatch: undefined, allowNewerBatches: false });
}
