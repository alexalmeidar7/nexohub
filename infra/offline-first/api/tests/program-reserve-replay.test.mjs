import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import postgres from "postgres";
import { backupProgramJournal } from "../program-backup.mjs";
import { inspectProgramBackup } from "../program-backup-recovery.mjs";
import { replayReservePrograms } from "../program-reserve-replay.mjs";
import { activateStation, freezeStation, materializeReservePrograms, prepareEmergencyStation, readyStation } from "../station-authority.mjs";
import { planAuthorityTransfer, signAuthority } from "../authority-control.mjs";

test("a disposable reserve proves its prefix and applies only verified journal extensions", async () => {
  const origin = new URL(process.env.DATABASE_URL);
  if (origin.pathname !== "/housemix_test" || !["localhost", "127.0.0.1"].includes(origin.hostname)) {
    throw Error("Requires disposable housemix_test");
  }
  const root = postgres(origin.href, { max: 1 });
  const databaseName = "housemix_restore_" + randomUUID().replaceAll("-", "");
  const target = new URL(origin.href);
  target.pathname = "/" + databaseName;
  const db = postgres(target.href, { max: 1 });
  const directory = await mkdtemp(join(tmpdir(), "housemix-reserve-replay-"));
  const initialDirectory = await mkdtemp(join(tmpdir(), "housemix-reserve-initial-"));
  const v2Directory = await mkdtemp(join(tmpdir(), "housemix-reserve-v2-"));
  const key = randomBytes(32);
  try {
    await root`CREATE DATABASE ${root(databaseName)}`;
    for (const name of [
      "001_local_control_plane", "004_local_programs", "005_local_station_import", "006_local_station_media",
      "007_local_music", "008_local_music_import", "009_local_music_catalog", "010_local_music_blocked",
      "011_local_authority_fence", "015_program_reserve_replica", "016_program_reserve_provenance",
    ]) {
      await db.unsafe(await readFile(new URL("../../schema/" + name + ".sql", import.meta.url), "utf8"));
    }
    const tenantId = randomUUID();
    const id = randomUUID();
    const original = { nome: "Original" };
    const changes = [
      { id: randomUUID(), sequence: "1", program_id: id, version: 1, data: original },
      { id: randomUUID(), sequence: "2", program_id: id, version: 2, data: { nome: "Current" } },
      { id: randomUUID(), sequence: "3", program_id: id, version: 3, data: { nome: "Later" } },
    ];
    await db`INSERT INTO tenants(id, slug, display_name) VALUES(${tenantId}, 'replica-test', 'Replica test')`;
    await db`INSERT INTO housemix_local_programs(tenant_id, id, version, data)
      VALUES(${tenantId}, ${id}, 1, ${db.json(original)})`;
    await db`INSERT INTO housemix_local_authority(tenant_id, plan, epoch, frozen, target_plan)
      VALUES(${tenantId}, 'A', 1, true, 'B')`;
    async function archive(path, size) {
      await backupProgramJournal({ directory: path, key, tenantId, loadPage: async after => {
        const event = changes[Number(after)];
        return { events: [event], cursor: event.sequence, has_more: Number(event.sequence) < size };
      } });
      return { tenantId, ...await inspectProgramBackup({ directory: path, key, tenantId, expectedCursor: String(size) }) };
    }
    const initial = await archive(initialDirectory, 1);
    const latest = await archive(directory, 3);
    const options = { key, directory, checkpoint: latest, plan: "B", databaseName };
    await assert.rejects(replayReservePrograms(db, { ...options, plan: "C" }), /reserve_fence_required/);
    assert.equal((await replayReservePrograms(db, { ...options, checkpoint: initial })).copiedEvents, 1);
    const conflict = await mkdtemp(join(tmpdir(), "housemix-reserve-conflict-"));
    try {
      await backupProgramJournal({ directory: conflict, key, tenantId, loadPage: async () => ({
        events: [{ ...changes[0], data: { nome: "Divergent branch" } }], cursor: "1", has_more: false,
      }) });
      const divergent = await inspectProgramBackup({ directory: conflict, key, tenantId, expectedCursor: "1" });
      await assert.rejects(replayReservePrograms(db, { ...options, directory: conflict, checkpoint: { tenantId, ...divergent } }),
        /reserve_replica_prefix_mismatch/);
    } finally {
      await rm(conflict, { recursive: true });
    }
    await assert.rejects(replayReservePrograms(db, { ...options, checkpoint: { ...latest, eventsSha256: "0".repeat(64) } }),
      /reserve_source_checkpoint_mismatch/);
    const [before] = await db`SELECT count(*)::int AS total FROM housemix_reserve_program_events`;
    assert.equal(before.total, 1);
    assert.equal((await replayReservePrograms(db, options)).copiedEvents, 2);
    assert.equal((await replayReservePrograms(db, options)).copiedEvents, 0);
    await assert.rejects(replayReservePrograms(db, { ...options, directory: initialDirectory, checkpoint: initial }), /reserve_replica_ahead/);
    const [replica] = await db`SELECT version, data FROM housemix_reserve_programs`;
    const [business] = await db`SELECT version, data FROM housemix_local_programs`;
    assert.deepEqual(replica, { version: 3, data: changes[2].data });
    assert.deepEqual(business, { version: 1, data: original });
    const v2 = changes.map(event => ({ ...event, device_id: randomUUID(), operator_subject: "operator:fixture",
      operation_id: randomUUID(), created_at: "2026-12-11T14:08:00.123456Z" }));
    await backupProgramJournal({ directory: v2Directory, key, tenantId, format: "v2", loadPage: async () => ({
      events: v2, cursor: "3", has_more: false,
    }) });
    const v2Checkpoint = { tenantId, format: "v2", ...await inspectProgramBackup({
      directory: v2Directory, key, tenantId, expectedCursor: "3", format: "v2",
    }) };
    const v2Options = { ...options, directory: v2Directory, checkpoint: v2Checkpoint };
    await assert.rejects(replayReservePrograms(db, { ...v2Options, checkpoint: { ...v2Checkpoint, eventsSha256: "0".repeat(64) } }),
      /reserve_source_checkpoint_mismatch/);
    assert.equal((await db`SELECT sequence FROM housemix_reserve_program_provenance`).length, 0);
    assert.equal((await replayReservePrograms(db, v2Options)).copiedEvents, 0);
    assert.equal((await replayReservePrograms(db, v2Options)).copiedEvents, 0);
    const provenance = await db`SELECT sequence::text, device_id, operator_subject, operation_id,
      to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
      FROM housemix_reserve_program_provenance ORDER BY sequence`;
    assert.deepEqual(provenance.map(row => ({ ...row })), v2.map(({ sequence, device_id, operator_subject, operation_id, created_at }) =>
      ({ sequence, device_id, operator_subject, operation_id, created_at })));
    await assert.rejects(prepareEmergencyStation(db, {
      tenantId, plan: "B", sourcePlan: "A", epoch: "1", verifiedRestore: true,
      nodeKey: generateKeyPairSync("ed25519").privateKey,
    }), /authority_program_replica_unreconciled/);
  } finally {
    key.fill(0);
    await Promise.all([db.end(), root.end()]);
    await Promise.all([directory, initialDirectory, v2Directory].map(path => rm(path, { recursive: true })));
  }
});

test("materializes v2 into a separate frozen database and transfers A to B to C to A", async () => {
  const origin = new URL(process.env.DATABASE_URL);
  if (origin.pathname !== "/housemix_test" || !["localhost", "127.0.0.1"].includes(origin.hostname)) throw Error("Requires disposable housemix_test");
  const root = postgres(origin.href, { max: 1 });
  const names = Array.from({length: 2}, () => "housemix_restore_" + randomUUID().replaceAll("-", ""));
  const connections = names.map(name => {
    const url = new URL(origin);
    url.pathname = "/" + name;
    return postgres(url.href, { max: 1 });
  });
  const [source, target] = connections;
  const dir = await mkdtemp(join(tmpdir(), "hm-materialize-"));
  const key = randomBytes(32), tenantId = randomUUID();
  const keys = Object.fromEntries(["A", "B", "C", "admin"].map(plan => [plan, generateKeyPairSync("ed25519")]));
  const event = { sequence: "1", id: randomUUID(), program_id: randomUUID(), device_id: randomUUID(),
    operator_subject: "fixture", operation_id: randomUUID(), version: 1, created_at: "2026-12-11T14:08:00.123456Z", data: { nome: "Grade" } };
  try {
    const schema = new URL("../../schema/", import.meta.url);
    const migrations = (await readdir(schema)).filter(name => /^0(?:0\d|1[0-6])_.*\.sql$/.test(name)).sort();
    for (const [index, db] of connections.entries()) {
      await root`CREATE DATABASE ${root(names[index])}`;
      for (const migration of migrations) await db.unsafe(await readFile(new URL(migration, schema), "utf8"));
      await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenantId},'materialize-fixture','Fixture')`;
    }
    const restoreDevice = db => db`INSERT INTO local_devices(id,tenant_id,device_key_hash,label,device_role)
      VALUES(${event.device_id},${tenantId},decode('aa','hex'),'Fixture device','primary_server')`;
    await restoreDevice(source);
    await source`INSERT INTO housemix_local_authority(tenant_id,plan,epoch) VALUES(${tenantId},'A',1)`;
    await source`INSERT INTO housemix_local_programs(tenant_id,id,version,data)
      VALUES(${tenantId},${event.program_id},1,${source.json(event.data)})`;
    await source`INSERT INTO housemix_program_events(tenant_id,sequence,id,program_id,device_id,operator_subject,operation_id,version,data,created_at)
      VALUES(${tenantId},1,${event.id},${event.program_id},${event.device_id},${event.operator_subject},${event.operation_id},1,${source.json(event.data)},${event.created_at}::text::timestamptz)`;
    const freeze = await freezeStation(source,{tenantId,plan:"A",target:"B",nodeKey:keys.A.privateKey});
    await target`INSERT INTO housemix_local_authority(tenant_id,plan,epoch,frozen,target_plan) VALUES(${tenantId},'A',1,true,'B')`;
    await backupProgramJournal({directory:dir,key,tenantId,format:"v2",loadPage:async()=>({events:[event],cursor:"1",has_more:false})});
    const checkpoint = { tenantId, format:"v2", ...await inspectProgramBackup({directory:dir,key,tenantId,format:"v2",expectedCursor:"1"}) };
    await replayReservePrograms(target,{directory:dir,key,checkpoint,plan:"B",databaseName:names[1]});
    const options={tenantId,plan:"B",databaseName:names[1],freeze,sourceKey:keys.A.publicKey};
    await assert.rejects(materializeReservePrograms(target,options),/reserve_program_dependency_missing/);
    await restoreDevice(target);
    const wrong=signAuthority("frozen",{...freeze.transfer,digest:"0".repeat(64)},keys.A.privateKey);
    await assert.rejects(materializeReservePrograms(target,{...options,freeze:wrong}),/authority_restore_mismatch/);
    assert.equal((await target`SELECT id FROM housemix_program_events`).length,0);
    assert.equal((await materializeReservePrograms(target,options)).eventsInserted,1);
    assert.equal((await materializeReservePrograms(target,options)).eventsInserted,0);
    let proof=freeze;
    for (const [from,to,epoch] of [["A","B","1"],["B","C","2"],["C","A","3"]]) {
      if(epoch!=="1")proof=await freezeStation(target,{tenantId,plan:from,target:to,nodeKey:keys[from].privateKey});
      const ready=await readyStation(target,{tenantId,plan:to,freeze:proof,sourceKey:keys[from].publicKey,nodeKey:keys[to].privateKey});
      const {grant}=planAuthorityTransfer({current:{tenantId,plan:from,epoch},freeze:proof,ready,sourceKey:keys[from].publicKey,
        targetKey:keys[to].publicKey,adminKey:keys.admin.privateKey});
      const result=await activateStation(target,{tenantId,plan:to,grant,ready,adminKey:keys.admin.publicKey,nodePublicKey:keys[to].publicKey});
      assert.equal(result.plan,to);
      assert.equal(result.epoch,String(Number(epoch)+1));
    }
    assert.equal((await source`SELECT frozen FROM housemix_local_authority WHERE tenant_id=${tenantId}`)[0].frozen,true);
  } finally {
    key.fill(0);
    await Promise.all([...connections.map(db=>db.end()), root.end()]);
    await rm(dir,{recursive:true});
  }
});
