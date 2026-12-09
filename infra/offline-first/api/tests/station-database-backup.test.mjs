// CI-only disposable databases. This is not a production restore command.
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash, generateKeyPairSync } from "node:crypto";
import { restoreStationDatabase, stagingRestoreConnection } from "../station-database-restore.mjs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { backupStationDatabase, stationBackupConnection } from "../station-database-backup.mjs";
import {freezeStation,readyStation,activateStation} from "../station-authority.mjs";
import {planAuthorityTransfer} from "../authority-control.mjs";
import { verifyDatabaseBackup } from "../database-backup.mjs";

const origin = new URL(process.env.DATABASE_URL);
if (origin.pathname !== "/housemix_test" || !["localhost", "127.0.0.1"].includes(origin.hostname)) throw new Error("Requires disposable housemix_test");
origin.hostname = "127.0.0.1";
const root = postgres(origin.href, { max: 1 });
const source = new URL(origin), restore = new URL(origin);
source.pathname = "/housemix_test_backup_source";
restore.pathname = "/housemix_restore_" + randomUUID().replaceAll("-", "");
const directory = await mkdtemp(join(tmpdir(), "housemix-pgdump-ci-"));
const key = randomBytes(32), tenantId = randomUUID(), backupId = randomUUID();
let db, restored;
try {
  assert.throws(() => stationBackupConnection("postgres://test:secret@example.invalid/housemix_local"), /invalid_station_backup_database/);
  assert.throws(() => stationBackupConnection(origin.href), /invalid_station_backup_database/);
  await root.unsafe("CREATE DATABASE housemix_test_backup_source");
  await root.unsafe("CREATE DATABASE " + restore.pathname.slice(1));
  db = postgres(source.href, { max: 1 });
  restored = postgres(restore.href, { max: 1 });
  for (const migration of ["001_local_control_plane", "002_one_time_device_enrollment", "003_local_operator_auth", "004_local_programs", "005_local_station_import", "006_local_station_media", "007_local_music", "008_local_music_import", "009_local_music_catalog", "010_local_music_blocked", "011_local_authority_fence"]) {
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
  const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519'),admin=generateKeyPairSync('ed25519');
  await db`INSERT INTO housemix_local_authority(tenant_id,plan,epoch) VALUES(${tenantId},'A',1)`;
  const freeze=await freezeStation(db,{tenantId,plan:'A',target:'B',nodeKey:a.privateKey});
  const opts = { databaseUrl: source.href, directory, key, tenantId, backupId, maxBytes: 16 * 1024 * 1024,
    pgDumpExecutable: process.env.HOUSEMIX_PG_DUMP || "pg_dump" };
  await assert.rejects(backupStationDatabase({ ...opts, tenantId: randomUUID() }), /station_backup_requires_one_tenant/);
  const result = await backupStationDatabase(opts);
  const verified = await verifyDatabaseBackup({ ...opts, path: result.path });
  assert.equal(verified.sha256, result.sha256);
  assert.throws(()=>stagingRestoreConnection(source.href),/invalid_staging_restore_database/);
  const restoreOpts={databaseUrl:restore.href,path:result.path,key,receipt:verified,maxBytes:opts.maxBytes,pgRestoreExecutable:process.env.HOUSEMIX_PG_RESTORE||"pg_restore"};
  await assert.rejects(restoreStationDatabase({...restoreOpts,receipt:{...verified,sha256:"0".repeat(64)}}),/restore_receipt_mismatch/);
  const recovered=await restoreStationDatabase(restoreOpts);
  assert.equal(recovered.verified,true);assert.equal(recovered.promoted,false);
  await assert.rejects(restoreStationDatabase(restoreOpts),/restore_target_not_empty/);
  for (const table of ["tenants", "local_devices", "housemix_local_programs", "housemix_program_events", "housemix_station_imports", "housemix_station_media"]) {
    assert.deepEqual(await restored.unsafe(`SELECT * FROM ${table}`), await db.unsafe(`SELECT * FROM ${table}`), `restored ${table}`);
  }
  const ready=await readyStation(restored,{tenantId,plan:'B',freeze,sourceKey:a.publicKey,nodeKey:b.privateKey});
  const {grant}=planAuthorityTransfer({current:{tenantId,plan:'A',epoch:'1'},freeze,ready,sourceKey:a.publicKey,targetKey:b.publicKey,adminKey:admin.privateKey});
  await activateStation(restored,{tenantId,plan:'B',grant,ready,adminKey:admin.publicKey,nodePublicKey:b.publicKey});
  await assert.rejects(db`UPDATE housemix_local_programs SET version=2 WHERE tenant_id=${tenantId}`,/station_authority_frozen/);
  await restored`UPDATE housemix_local_programs SET version=2 WHERE tenant_id=${tenantId}`;
  await db`INSERT INTO tenants (slug,display_name) VALUES ('second-station','Second synthetic station')`;
  await assert.rejects(backupStationDatabase({ ...opts, backupId: randomUUID() }), /station_backup_requires_one_tenant/);
  console.log("PASS: encrypted pg_dump, isolated restore and full-row parity, single-tenant gate");
} finally {
  key.fill(0);
  await Promise.all([db?.end({ timeout: 5 }), restored?.end({ timeout: 5 }), root.end({ timeout: 5 })]);
  await rm(directory, { recursive: true, force: true });
}
