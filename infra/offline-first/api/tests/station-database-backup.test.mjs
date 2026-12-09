// CI-only disposable databases. This is not a production restore command.
import assert from "node:assert/strict";
import { createDecipheriv, randomBytes, randomUUID, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { backupStationDatabase, stationBackupConnection } from "../station-database-backup.mjs";
import { verifyDatabaseBackup } from "../database-backup.mjs";

const origin = new URL(process.env.DATABASE_URL);
if (origin.pathname !== "/housemix_test" || !["localhost", "127.0.0.1"].includes(origin.hostname)) throw new Error("Requires disposable housemix_test");
origin.hostname = "127.0.0.1";
const root = postgres(origin.href, { max: 1 });
const source = new URL(origin), restore = new URL(origin);
source.pathname = "/housemix_test_backup_source";
restore.pathname = "/housemix_test_backup_restore";
const directory = await mkdtemp(join(tmpdir(), "housemix-pgdump-ci-"));
const key = randomBytes(32), tenantId = randomUUID(), backupId = randomUUID();
let db, restored;
try {
  assert.throws(() => stationBackupConnection("postgres://test:secret@example.invalid/housemix_local"), /invalid_station_backup_database/);
  assert.throws(() => stationBackupConnection(origin.href), /invalid_station_backup_database/);
  await root.unsafe("CREATE DATABASE housemix_test_backup_source");
  await root.unsafe("CREATE DATABASE housemix_test_backup_restore");
  db = postgres(source.href, { max: 1 });
  restored = postgres(restore.href, { max: 1 });
  for (const migration of ["001_local_control_plane", "002_one_time_device_enrollment", "003_local_operator_auth", "004_local_programs", "005_local_station_import", "006_local_station_media", "007_local_music", "008_local_music_import", "009_local_music_catalog", "010_local_music_blocked"]) {
    await db.unsafe(await readFile(`infra/offline-first/schema/${migration}.sql`, "utf8"));
  }
  const program = randomUUID(), device = randomUUID(), operation = randomUUID();
  const data = { nome: "Synthetic station", ativo: false, deleted_at: "2026-12-09T00:00:00Z" };
  await db`INSERT INTO tenants (id, slug, display_name) VALUES (${tenantId}, 'synthetic-backup', 'Synthetic backup')`;
  await db`INSERT INTO local_devices (id, tenant_id, label, device_role, device_key_hash, status) VALUES (${device}, ${tenantId}, 'Test', 'primary_server', ${randomBytes(32)}, 'active')`;
  await db`INSERT INTO housemix_local_programs (tenant_id,id,version,data) VALUES (${tenantId},${program},1,${db.json(data)})`;
  await db`INSERT INTO housemix_program_events (tenant_id,sequence,program_id,device_id,operator_subject,operation_id,version,data) VALUES (${tenantId},1,${program},${device},'synthetic',${operation},1,${db.json(data)})`;
  const media = randomBytes(256), sha = createHash("sha256").update(media).digest("hex");
  await db`INSERT INTO housemix_station_imports (tenant_id,source_station_id,source_owner_id,source_digest) VALUES (${tenantId},${randomUUID()},${randomUUID()},${sha})`;
  await db`INSERT INTO housemix_station_media (tenant_id,sha256,mime,content) VALUES (${tenantId},${sha},'image/png',${media})`;
  const opts = { databaseUrl: source.href, directory, key, tenantId, backupId, maxBytes: 16 * 1024 * 1024,
    pgDumpExecutable: process.env.HOUSEMIX_PG_DUMP || "pg_dump" };
  await assert.rejects(backupStationDatabase({ ...opts, tenantId: randomUUID() }), /station_backup_requires_one_tenant/);
  const result = await backupStationDatabase(opts);
  const verified = await verifyDatabaseBackup({ ...opts, path: result.path });
  assert.equal(verified.sha256, result.sha256);
  // Synthetic and strictly bounded. Authenticate the whole dump before applying
  // it to the freshly created scratch database. No cleartext file is written.
  const sealed = await readFile(result.path);
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(5,17));
  decipher.setAAD(Buffer.from(`housemix-database-backup-v1:${tenantId}:${backupId}`));
  decipher.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([decipher.update(sealed.subarray(17,-16)), decipher.final()]);
  try {
    assert.equal(createHash("sha256").update(plain).digest("hex"), verified.sha256);
    const env = { ...process.env, PGHOST: restore.hostname, PGPORT: restore.port || "5432", PGDATABASE: restore.pathname.slice(1),
      PGUSER: decodeURIComponent(restore.username), PGPASSWORD: decodeURIComponent(restore.password), PGSSLMODE: "disable" };
    const proc = spawnSync(process.env.HOUSEMIX_PG_RESTORE || "pg_restore", ["--exit-on-error", "--no-owner", "--no-acl", "--no-password", "--dbname=" + env.PGDATABASE], { env, input: plain, encoding: "utf8" });
    assert.equal(proc.status, 0, proc.stderr);
  } finally { plain.fill(0); }
  for (const table of ["tenants", "local_devices", "housemix_local_programs", "housemix_program_events", "housemix_station_imports", "housemix_station_media"]) {
    assert.deepEqual(await restored.unsafe(`SELECT * FROM ${table}`), await db.unsafe(`SELECT * FROM ${table}`), `restored ${table}`);
  }
  await db`INSERT INTO tenants (slug,display_name) VALUES ('second-station','Second synthetic station')`;
  await assert.rejects(backupStationDatabase({ ...opts, backupId: randomUUID() }), /station_backup_requires_one_tenant/);
  console.log("PASS: encrypted pg_dump, isolated restore and full-row parity, single-tenant gate");
} finally {
  key.fill(0);
  await Promise.all([db?.end({ timeout: 5 }), restored?.end({ timeout: 5 }), root.end({ timeout: 5 })]);
  await rm(directory, { recursive: true, force: true });
}
