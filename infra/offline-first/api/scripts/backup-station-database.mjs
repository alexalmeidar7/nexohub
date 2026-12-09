import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { backupStationDatabase } from "../station-database-backup.mjs";

async function main(env) {
  if (!env.LOCALAPPDATA || !/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY ?? "") ||
      !/^[1-9]\d{0,11}$/.test(env.HOUSEMIX_DB_BACKUP_MAX_BYTES ?? "")) throw new Error("invalid_database_backup_configuration");
  const key = Buffer.from(env.HOUSEMIX_BACKUP_KEY, "hex");
  try {
    const { path: _path, ...receipt } = await backupStationDatabase({
      databaseUrl: env.HOUSEMIX_DB_BACKUP_URL, directory: join(env.LOCALAPPDATA, "NexoHub", "StationDatabaseBackup"),
      tenantId: env.HOUSEMIX_BACKUP_TENANT_ID, backupId: randomUUID(), key,
      maxBytes: Number(env.HOUSEMIX_DB_BACKUP_MAX_BYTES), pgDumpExecutable: env.HOUSEMIX_PG_DUMP || "pg_dump",
    });
    console.log(JSON.stringify(receipt));
  } finally { key.fill(0); }
}

main(process.env).catch(error => {
  console.error(/^[a-z][a-z0-9_]+$/.test(error.message) ? error.message : "station_database_backup_failed");
  process.exitCode = 1;
});
