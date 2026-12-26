import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import postgres from "postgres";
import {SCHEMA_UPGRADES, applySchemaUpgrades} from "../schema-upgrades.mjs";
import {commercialDomain, commercialPatch, stationProfileId, stationProfileRows} from "../commercial-data.mjs";
import {importCommercialRows} from "../scripts/station-commercial-import.mjs";

const owner = randomUUID();
const company = {id: randomUUID(), user_id: owner, nome: " Rádio Teste ", ativo: true, instagram: "https://instagram.com/radio",
  facebook: "", youtube: null, site: "radio.example.invalid", telefone_participacao: "(00) 90000-0000",
  timezone: "America/Sao_Paulo", api_key_privada: "never-leaves-the-cloud", logo: "https://cdn.example.invalid/logo.png"};

test("station profile keeps only the ticker's public fields and accepts only company columns", () => {
  assert.equal(commercialDomain("station-profile"), true);
  const [row] = stationProfileRows(company, owner);
  assert.deepEqual(row, {id: stationProfileId, user_id: owner, nome: "Rádio Teste", instagram: "https://instagram.com/radio",
    site: "radio.example.invalid", telefone_participacao: "(00) 90000-0000", timezone: "America/Sao_Paulo"});
  assert.deepEqual(stationProfileRows(null, owner), []);
  assert.deepEqual(commercialPatch("station-profile", {instagram: "@x"}), {instagram: "@x"});
  assert.equal(commercialPatch("station-profile", {api_key_privada: "x"}), null);
});

const url = process.env.DATABASE_URL;
test("034 accepts the station profile and the import is idempotent", {skip: !url && "DATABASE_URL not set"}, async () => {
  const db = postgres(url, {max: 2, onnotice: () => {}});
  try {
    await applySchemaUpgrades(db);
    assert.deepEqual(await applySchemaUpgrades(db), [], "second start applies nothing");
    // A station provisioned from the migration files has no upgrade records: the
    // newest present migration is recorded and nothing older runs over it.
    const provisioned = SCHEMA_UPGRADES.map(upgrade => ({...upgrade, name: upgrade.name.replace(/^0/, "9") + "_" + Date.now()}));
    assert.deepEqual(await applySchemaUpgrades(db, provisioned), [], "nothing older runs over the newest migration");
    const marked = await db`SELECT name FROM housemix_schema_upgrades WHERE name IN ${db(provisioned.map(u => u.name))}`;
    assert.equal(marked.length, provisioned.length, "all are recorded as applied");
    const [older] = await db`SELECT count(*)::int AS n FROM pg_constraint WHERE conname='housemix_commercial_records_domain_v12_check'`;
    assert.equal(older.n, 0, "033 did not run over 034");
    for (const table of ["housemix_commercial_records", "housemix_commercial_imports"]) {
      const checks = await db`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid=${table}::regclass AND conname LIKE ${table + "_domain_%check"}`;
      assert.equal(checks.length, 1, table);
      assert.match(checks[0].def, /station-profile/, table);
    }
    const tenant = randomUUID(), device = randomUUID();
    await db`INSERT INTO tenants (id, slug, display_name) VALUES (${tenant}, ${"t-" + tenant.slice(0, 8)}, 'Teste ticker')`;
    await db`INSERT INTO housemix_station_imports (tenant_id, source_station_id, source_owner_id, source_digest)
      VALUES (${tenant}, ${randomUUID()}, ${owner}, ${"0".repeat(64)})`;
    await db`INSERT INTO local_devices (id, tenant_id, device_key_hash, label, device_role, status)
      VALUES (${device}, ${tenant}, ${Buffer.from(randomUUID())}, 'Principal', 'primary_server', 'active')`;
    const source = {"station-profile": stationProfileRows(company, owner)};
    const projected = {"station-profile": source["station-profile"].map(row => ({...row}))};
    const run = () => db.begin(tx => importCommercialRows(tx, {tenant, owner, device, source, projected}));
    assert.equal((await run()).imported, 1);
    assert.equal((await run()).imported, 0, "reimport does not duplicate");
    const rows = await db`SELECT id, data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='station-profile'`;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, stationProfileId);
    assert.equal(rows[0].data.instagram, company.instagram);
    const [archived] = await db`SELECT source_record FROM housemix_commercial_sources WHERE tenant_id=${tenant} AND domain='station-profile'`;
    assert.equal("api_key_privada" in archived.source_record || "logo" in archived.source_record, false,
      "columns outside the profile are never copied");
  } finally {
    await db.end();
  }
});
