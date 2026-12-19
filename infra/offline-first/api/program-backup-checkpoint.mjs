import { backupProgramJournal } from "./program-backup.mjs";
import { inspectProgramBackup } from "./program-backup-recovery.mjs";

const validCursor = value => typeof value === "string" && /^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value) <= 9223372036854775807n;

// Capture a source checkpoint before pulling changes. New writes never alter
// the checkpoint being verified, and a partial run is not a verified backup.
export async function backupProgramsThroughCheckpoint({ directory, key, tenantId, loadCheckpoint, loadPage, maxPages = 20, format = "v1" }) {
  const target = await loadCheckpoint();
  if (!target || target.tenantId !== tenantId || !validCursor(target.cursor) ||
      typeof target.snapshotSha256 !== "string" || !/^[a-f0-9]{64}$/.test(target.snapshotSha256)) {
    throw new Error("invalid_backup_source_checkpoint");
  }
  const head = BigInt(target.cursor);
  const result = await backupProgramJournal({ directory, key, tenantId, maxPages, format, loadPage: async after => {
    const current = BigInt(after);
    if (current > head) throw new Error("backup_source_behind_archive");
    if (current === head) return { events: [], cursor: after, has_more: false };
    const page = await loadPage(after, target.cursor);
    if (!page || !Array.isArray(page.events) || !page.events.length || page.events.length > 50 ||
        !validCursor(page.cursor) || typeof page.has_more !== "boolean") throw new Error("invalid_backup_page");
    if (format === "v2" && (page.tenantId !== tenantId || page.format !== format || BigInt(page.cursor) > head)) {
      throw new Error("invalid_backup_page_scope");
    }
    for (let i = 0; i < page.events.length; i++) {
      const sequence = page.events[i]?.sequence;
      if (!validCursor(sequence) || BigInt(sequence) !== current + BigInt(i + 1)) throw new Error("backup_journal_gap");
    }
    if (page.events.at(-1).sequence !== page.cursor) throw new Error("backup_journal_gap");
    const events = page.events.filter(event => BigInt(event.sequence) <= head);
    const cursor = events.at(-1).sequence;
    if (BigInt(cursor) < head && !page.has_more) throw new Error("backup_source_checkpoint_unreachable");
    return { events, cursor, has_more: BigInt(cursor) < head };
  }});
  if (result.cursor !== target.cursor) return { ...result, targetCursor: target.cursor, verified: false };
  const recovered = await inspectProgramBackup({ directory, key, tenantId, expectedCursor: target.cursor, format });
  if (recovered.snapshotSha256 !== target.snapshotSha256) throw new Error("backup_snapshot_mismatch");
  return { ...result, targetCursor: target.cursor, verified: true, ...recovered };
}
