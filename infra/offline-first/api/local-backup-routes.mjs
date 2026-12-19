import { mkdir, realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { readLatestBackupReceipt } from "./backup-cycle.mjs";
import { restoreStationFiles } from "./station-file-restore.mjs";

const MAX_BYTES = 64 * 1024 ** 3;
const safelyReportedErrors = new Set([
  "file_backup_unavailable", "file_restore_disk_low", "file_backup_station_mismatch",
  "invalid_restore_target",
]);

export function registerLocalBackupRoutes(app, db, authenticateDevice, resolveOperatorSession, env = process.env) {
  const maxBytes = Number(env.HOUSEMIX_DB_BACKUP_MAX_BYTES);
  if (env.HOUSEMIX_BACKUP_CYCLE_APPROVED !== "true" || !isAbsolute(env.LOCALAPPDATA ?? "") ||
      !/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY ?? "") ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES) return;

  let job = null;
  async function authorize(req, res, next) {
    res.set("Cache-Control", "no-store");
    if (req.device.device_role !== "primary_server" || req.device.tenant_id !== env.HOUSEMIX_BACKUP_TENANT_ID) {
      return res.status(403).json({ error: "primary_server_required" });
    }
    try {
      const actor = await resolveOperatorSession(req);
      if (!actor) return res.status(401).json({ error: "invalid_local_session" });
      if (!["owner", "admin"].includes(actor.role)) {
        return res.status(403).json({ error: "operator_management_required" });
      }
      const [station] = await db`SELECT t.slug, d.id FROM tenants t JOIN local_devices d ON d.tenant_id = t.id
        WHERE t.id = ${req.device.tenant_id} AND t.status = 'active'
          AND d.status = 'active' AND d.device_role = 'primary_server'
        ORDER BY d.created_at, d.id LIMIT 1`;
      if (station?.id !== req.device.id) return res.status(403).json({ error: "primary_server_required" });
      req.backupStationSlug = station.slug;
      next();
    } catch {
      res.status(503).json({ error: "backup_unavailable" });
    }
  }

  async function restore(tenantId, slug) {
    const key = Buffer.from(env.HOUSEMIX_BACKUP_KEY, "hex");
    try {
      const localAppData = await realpath(env.LOCALAPPDATA);
      const directory = join(localAppData, "NexoHub", "StationDatabaseBackup");
      const receipt = await readLatestBackupReceipt(directory, key, tenantId, maxBytes);
      if (!receipt) throw new Error("file_backup_unavailable");

      const stationDirectory = join(directory, tenantId);
      if (await realpath(stationDirectory) !== stationDirectory) throw new Error("invalid_restore_target");
      const stagingRoot = join(localAppData, "NexoHub", "StationFileRecovery");
      await mkdir(stagingRoot, { recursive: true, mode: 0o700 });
      if (await realpath(stagingRoot) !== stagingRoot) throw new Error("invalid_restore_target");
      const { files, staging } = await restoreStationFiles({
        stagingRoot, path: join(stationDirectory, receipt.backupId + ".files.gcm"),
        key, tenantId, backupId: receipt.backupId, maxBytes, slug,
      });
      job = { state: "verified", files, staging, backupAt: receipt.completedAt };
    } catch (error) {
      const reason = error.code === "ENOENT" ? "file_backup_unavailable" : error.message;
      job = { state: "failed", error: safelyReportedErrors.has(reason) ? reason : "file_restore_failed" };
    } finally {
      key.fill(0);
    }
  }

  app.get("/v1/backups/files-restore", authenticateDevice, authorize, (_req, res) => {
    res.json(job ?? { state: "idle" });
  });

  app.post("/v1/backups/files-restore", authenticateDevice, authorize, (req, res) => {
    if (job?.state === "running") return res.status(409).json({ error: "file_restore_in_progress" });
    job = { state: "running" };
    void restore(req.device.tenant_id, req.backupStationSlug);
    return res.status(202).json(job);
  });
}
