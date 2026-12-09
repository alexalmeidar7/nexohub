import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { sealDatabaseBackup } from "./database-backup.mjs";
import postgres from "postgres";

// The backup tool must never be pointed at the production cloud or restored
// multi-station source. Each operating station has its own local database.
export function stationBackupConnection(value) {
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !/^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(url.hostname) ||
      url.hostname.split(".").some(part => Number(part) > 255) ||
      !/^\/(?:housemix_local|housemix_test_backup_source)$/.test(url.pathname) ||
      !url.username || !url.password || url.search || url.hash) throw new Error("invalid_station_backup_database");
  return url;
}

function dumpEnvironment(url) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith("PG")));
  return { ...env, PGHOST: url.hostname, PGPORT: url.port || "5432", PGDATABASE: url.pathname.slice(1),
    PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGSSLMODE: "disable",
    PGCONNECT_TIMEOUT: "5" };
}

export async function backupStationDatabase({ databaseUrl, directory, key, tenantId, backupId, maxBytes, pgDumpExecutable = "pg_dump" }) {
  const url = stationBackupConnection(databaseUrl);
  const db = postgres(url.href, { max: 1, connect_timeout: 5, ssl: false });
  try {
    return await db.begin("isolation level repeatable read read only", async tx => {
      const tenants = await tx`SELECT id FROM tenants ORDER BY id LIMIT 2`;
      if (tenants.length !== 1 || tenants[0].id !== tenantId) throw new Error("station_backup_requires_one_tenant");
      const [legacy] = await tx`SELECT to_regclass('public.programas') IS NOT NULL OR to_regclass('auth.users') IS NOT NULL OR to_regclass('storage.objects') IS NOT NULL AS present`;
      if (legacy.present) throw new Error("station_backup_rejects_cloud_schema");
      const [server] = await tx`SELECT current_setting('server_version_num')::int AS version`;
      const { stdout: toolVersion } = await promisify(execFile)(pgDumpExecutable, ["--version"], { windowsHide: true, timeout: 5000, maxBuffer: 4096 });
      const major = /pg_dump \(PostgreSQL\) (\d+)/.exec(toolVersion)?.[1];
      if (Number(major) !== Math.floor(server.version / 10000)) throw new Error("pg_dump_version_mismatch");
      const [snapshot] = await tx`SELECT pg_export_snapshot() AS id`;
      const child = spawn(pgDumpExecutable, ["--format=custom", "--no-owner", "--no-acl", "--no-password",
        "--lock-wait-timeout=5000", "--snapshot=" + snapshot.id], {
        env: dumpEnvironment(url), windowsHide: true, stdio: ["ignore", "pipe", "ignore"],
        signal: AbortSignal.timeout(15 * 60 * 1000),
      });
      const exited = new Promise(resolve => {
        child.once("error", () => resolve(false));
        child.once("close", code => resolve(code === 0));
      });
      // No runtime output is published until pg_dump has finished successfully
      // and the ciphertext has been reread and authenticated.
      try {
        return await sealDatabaseBackup({ directory, key, tenantId, backupId, maxBytes, stream: child.stdout,
          finish: async () => { if (!await exited) throw new Error("pg_dump_failed"); } });
      } catch (error) {
        if (child.exitCode === null && child.signalCode === null) child.kill();
        await exited;
        throw error;
      }
    });
  } finally {
    await db.end({ timeout: 5 });
  }
}
