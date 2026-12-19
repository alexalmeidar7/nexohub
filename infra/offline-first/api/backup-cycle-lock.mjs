import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { closeSync, fstatSync, lstatSync, openSync, readFileSync, unlinkSync } from "node:fs";
import { link, open, unlink } from "node:fs/promises";
import { hostname } from "node:os";

function signature(key, owner) {
  return createHmac("sha256", key).update("housemix-backup-lock-v1\n").update(JSON.stringify(owner)).digest();
}

function processIsGone(pid) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return error.code === "ESRCH";
  }
}

function reclaimAbandonedLock(path, key, tenantId) {
  const before = lstatSync(path, { bigint: true });
  if (!before.isFile() || before.size > 1024n) return false;
  const fd = openSync(path, "r");
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (opened.dev !== before.dev || opened.ino !== before.ino || opened.size !== before.size) return false;
    const current = readFileSync(fd, "utf8");
    let record;
    try {
      record = JSON.parse(current);
    } catch {
      return false;
    }
    const { owner, mac } = record ?? {};
    if (owner?.host !== hostname() || owner.tenantId !== tenantId ||
        !Number.isSafeInteger(owner.pid) || owner.pid < 1 || !/^[a-f0-9]{64}$/.test(mac ?? "") ||
        !timingSafeEqual(Buffer.from(mac, "hex"), signature(key, owner)) || !processIsGone(owner.pid)) return false;
    const present = lstatSync(path, { bigint: true });
    if (present.dev !== opened.dev || present.ino !== opened.ino || present.ctimeNs !== opened.ctimeNs) return false;
  } finally {
    closeSync(fd);
  }
  unlinkSync(path);
  return true;
}

export async function acquireBackupCycleLock(path, key, tenantId, guardRecovery) {
  const owner = { host: hostname(), tenantId, pid: process.pid, id: randomUUID() };
  const temp = path + "." + owner.id + ".tmp";
  const fd = await open(temp, "wx", 0o600);
  try {
    try {
      await fd.writeFile(JSON.stringify({ owner, mac: signature(key, owner).toString("hex") }));
      await fd.sync();
    } finally {
      await fd.close();
    }
    try {
      await link(temp, path);
    } catch (error) {
      if (error.code !== "EEXIST" || !guardRecovery) throw error;
      await guardRecovery(() => {
        try {
          if (!reclaimAbandonedLock(path, key, tenantId)) throw error;
        } catch (currentError) {
          if (currentError.code !== "ENOENT") throw currentError;
        }
      });
      await link(temp, path);
    }
    return () => unlink(path);
  } finally {
    await unlink(temp).catch(() => {});
  }
}
