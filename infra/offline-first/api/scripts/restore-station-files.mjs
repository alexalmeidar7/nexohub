import { isAbsolute } from "node:path";
import { restoreStationFiles } from "../station-file-restore.mjs";

async function main(env) {
  if (env.HOUSEMIX_RESTORE_STAGING_APPROVED !== "true" ||
      !isAbsolute(env.HOUSEMIX_RESTORE_FILES_ARCHIVE ?? "") ||
      !isAbsolute(env.HOUSEMIX_RESTORE_FILES_STAGING_ROOT ?? "") ||
      !/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY ?? "") ||
      !/^[1-9]\d{0,11}$/.test(env.HOUSEMIX_DB_BACKUP_MAX_BYTES ?? "")) {
    throw new Error("file_restore_staging_not_approved");
  }
  const key = Buffer.from(env.HOUSEMIX_BACKUP_KEY, "hex");
  try {
    const result = await restoreStationFiles({
      stagingRoot: env.HOUSEMIX_RESTORE_FILES_STAGING_ROOT,
      path: env.HOUSEMIX_RESTORE_FILES_ARCHIVE,
      slug: env.HOUSEMIX_RESTORE_STATION_SLUG,
      tenantId: env.HOUSEMIX_BACKUP_TENANT_ID,
      backupId: env.HOUSEMIX_RESTORE_BACKUP_ID,
      maxBytes: Number(env.HOUSEMIX_DB_BACKUP_MAX_BYTES),
      key,
    });
    console.log(JSON.stringify(result));
  } finally {
    key.fill(0);
  }
}

main(process.env).catch(error => {
  console.error(/^[a-z_]+$/.test(error.message) ? error.message : "file_restore_failed");
  process.exitCode = 1;
});
