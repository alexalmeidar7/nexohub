import { createHash } from "node:crypto";
import { mkdir, mkdtemp, open, realpath, statfs } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { readVerifiedBackup, verifyDatabaseBackup } from "./database-backup.mjs";

function safeParts(path) {
  if (typeof path !== "string" || !path || Buffer.byteLength(path) > 4096) throw new Error("invalid_restore_path");
  const parts = path.split("/");
  if (parts.length > 33 || parts.some(part => !part || /[<>:"\\|?*\x00-\x1f]/.test(part) || /[ .]$/.test(part) ||
    /^(?:con|conin\$|conout\$|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part))) throw new Error("invalid_restore_path");
  return parts;
}

export async function restoreStationFiles({ stagingRoot, path, key, tenantId, backupId, maxBytes, slug }) {
  if (!isAbsolute(stagingRoot) || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(slug ?? "")) throw new Error("invalid_file_restore_target");
  const options = { path, key, tenantId, backupId, maxBytes, kind: "files" };
  const receipt = await verifyDatabaseBackup(options);
  const root = await realpath(stagingRoot);
  const disk = await statfs(root, { bigint: true });
  if (disk.bavail * disk.bsize < BigInt(receipt.bytes) + 64n * 1024n * 1024n) throw new Error("file_restore_disk_low");
  const staging = await mkdtemp(join(root, "housemix-files-restore-"));
  const iterator = readVerifiedBackup({ ...options, receipt });
  let pending = Buffer.alloc(0);
  let ended = false;
  async function fill() {
    const next = await iterator.next();
    ended = next.done;
    if (!ended) pending = pending.length ? Buffer.concat([pending, next.value]) : next.value;
  }
  async function readLine() {
    let delimiter = pending.indexOf(10);
    while (delimiter < 0 && pending.length <= 8192 && !ended) {
      await fill();
      delimiter = pending.indexOf(10);
    }
    if (delimiter < 0 || delimiter > 8192) throw new Error("invalid_file_backup_manifest");
    const parsed = JSON.parse(pending.subarray(0, delimiter).toString());
    pending = pending.subarray(delimiter + 1);
    return parsed;
  }
  let files = 0;
  try {
    const header = await readLine();
    if (header.format !== "housemix-station-files-v1" || header.slug !== slug) throw new Error("file_backup_station_mismatch");
    for (;;) {
      const entry = await readLine();
      if (entry.end === true) break;
      if (++files > 20_000 || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0 || entry.bytes > receipt.bytes) {
        throw new Error("invalid_file_backup_manifest");
      }
      const output = join(staging, ...safeParts(entry.path));
      await mkdir(dirname(output), { recursive: true });
      if (await realpath(dirname(output)) !== dirname(output)) throw new Error("invalid_restore_path");
      const file = await open(output, "wx", 0o600);
      const hash = createHash("sha256");
      try {
        let remaining = entry.bytes;
        while (remaining > 0) {
          if (!pending.length) await fill();
          if (!pending.length && ended) throw new Error("truncated_file_backup");
          const size = Math.min(remaining, pending.length);
          const content = pending.subarray(0, size);
          await file.writeFile(content);
          hash.update(content);
          pending = pending.subarray(size);
          remaining -= size;
        }
        if ((await readLine()).sha256 !== hash.digest("hex")) throw new Error("file_backup_hash_mismatch");
        await file.sync();
      } finally {
        await file.close();
      }
    }
    if (!ended && !pending.length) await fill();
    if (pending.length || !ended) throw new Error("unexpected_file_backup_data");
    return { ...receipt, staging, files, verified: true };
  } finally {
    await iterator.return();
  }
}
