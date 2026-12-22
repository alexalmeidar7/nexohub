import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import postgres from "postgres";
import {applySchemaUpgrades} from "../schema-upgrades.mjs";
import {audienceDomains, commercialDomain, commercialPatch} from "../commercial-data.mjs";
import {importCommercialRows} from "../scripts/station-commercial-import.mjs";

const owner = randomUUID();
const sample = (programa, audio, video) => ({id: randomUUID(), user_id: owner, created_at: "2026-12-01T10:00:00Z", programa, audio, video});

test("audience history is a read-only domain", () => {
  assert.deepEqual(audienceDomains, {"audience-history": "audiencia_historico"});
  assert.equal(commercialDomain("audience-history"), true);
  assert.equal(commercialPatch("audience-history", {audio: 1}), null, "never written in Plan A");
});

const url = process.env.DATABASE_URL;
test("037 accepts audience history and the import is idempotent", {skip: !url && "DATABASE_URL not set"}, async () => {
  const db = postgres(url, {max: 2, onnotice: () => {}});
  try {
    await applySchemaUpgrades(db);
    assert.deepEqual(await applySchemaUpgrades(db), [], "second start applies nothing");
    for (const table of ["housemix_commercial_records", "housemix_commercial_imports"]) {
      const checks = await db`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid=${table}::regclass AND conname LIKE ${table + "_domain_%check"}`;
      assert.equal(checks.length, 1, table);
      assert.match(checks[0].def, /'audience-history'/, table);
      assert.match(checks[0].def, /'vmix-presets'/, table);
    }
    const tenant = randomUUID(), device = randomUUID();
    await db`INSERT INTO tenants (id, slug, display_name) VALUES (${tenant}, ${"a-" + tenant.slice(0, 8)}, 'Teste audiência')`;
    await db`INSERT INTO housemix_station_imports (tenant_id, source_station_id, source_owner_id, source_digest)
      VALUES (${tenant}, ${randomUUID()}, ${owner}, ${"0".repeat(64)})`;
    await db`INSERT INTO local_devices (id, tenant_id, device_key_hash, label, device_role, status)
      VALUES (${device}, ${tenant}, ${Buffer.from(randomUUID())}, 'Principal', 'primary_server', 'active')`;
    const source = {"audience-history": [sample("Manhã", 10, 2), sample(null, 4, 0)]};
    const projected = {"audience-history": source["audience-history"].map(row => ({...row}))};
    const run = () => db.begin(tx => importCommercialRows(tx, {tenant, owner, device, source, projected}));
    assert.equal((await run()).imported, 2);
    assert.equal((await run()).imported, 0, "reimport does not duplicate");
    const rows = await db`SELECT data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='audience-history' ORDER BY id`;
    assert.equal(rows.length, 2);
    assert.ok(rows.some(row => row.data.programa === "Manhã" && row.data.audio === 10));
  } finally {
    await db.end();
  }
});
