import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import postgres from "postgres";
import {SCHEMA_UPGRADES, applySchemaUpgrades} from "../schema-upgrades.mjs";
import {commercialPatch, commercialDomain, vmixDomains} from "../commercial-data.mjs";
import {importCommercialRows} from "../scripts/station-commercial-import.mjs";

const body = sql => sql.replace(/--.*$/gm, "").replace(/\b(BEGIN|COMMIT);/g, "").replace(/\s+/g, " ").trim();

test("runtime upgrades match their migration files and are additive", async () => {
  for (const upgrade of SCHEMA_UPGRADES) {
    const file = await readFile(new URL(`../../schema/${upgrade.name}.sql`, import.meta.url), "utf8");
    assert.equal(body(upgrade.sql), body(file), upgrade.name);
    assert.doesNotMatch(file, /\b(TRUNCATE|DROP\s+TABLE|DROP\s+COLUMN)\b|^\s*DELETE\b|ON DELETE CASCADE/im);
  }
});

test("vMix patches accept the editable fields only", () => {
  for (const domain of Object.keys(vmixDomains)) assert.equal(commercialDomain(domain), true);
  assert.deepEqual(commercialPatch("vmix-connections", {name: " Estúdio ", url: "http://192.168.0.10:8088", username: null, password: "p"}),
    {name: "Estúdio", url: "http://192.168.0.10:8088", username: null, password: "p"});
  assert.equal(commercialPatch("vmix-connections", {name: "x", url: "file:///etc"}), null);
  assert.equal(commercialPatch("vmix-connections", {name: "x", url: "http://h", user_id: randomUUID()}), null);
  assert.equal(commercialPatch("vmix-buttons", {nome: "A", commands: Array.from({length: 201}, () => ({}))}), null);
  assert.equal(commercialPatch("vmix-buttons", {nome: "A", horario: "25:00"}), null);
  assert.ok(commercialPatch("vmix-buttons", {nome: "Vinheta", commands: [{fn: "Cut", input: "1"}], horario: "07:00:00", dias_semana: ["seg", "ter"], estudio: "FM"}));
  assert.equal(commercialPatch("vmix-presets", {programa_id: "x", commands: []}), null);
});

const url = process.env.DATABASE_URL;
test("upgrade runs once and vMix rows import without volatile caches", {skip: !url && "DATABASE_URL not set"}, async () => {
  const db = postgres(url, {max: 2, onnotice: () => {}});
  try {
    assert.ok(Array.isArray(await applySchemaUpgrades(db)));
    assert.deepEqual(await applySchemaUpgrades(db), [], "second start applies nothing");
    const [check] = await db`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='housemix_commercial_records'::regclass AND conname LIKE 'housemix_commercial_records_domain_v%_check'`;
    assert.match(check.def, /vmix-presets/);

    const tenant = randomUUID(), owner = randomUUID(), device = randomUUID();
    await db`INSERT INTO tenants (id, slug, display_name) VALUES (${tenant}, ${"v-" + tenant.slice(0, 8)}, 'Teste vMix')`;
    await db`INSERT INTO housemix_station_imports (tenant_id, source_station_id, source_owner_id, source_digest)
      VALUES (${tenant}, ${randomUUID()}, ${owner}, ${"0".repeat(64)})`;
    await db`INSERT INTO local_devices (id, tenant_id, device_key_hash, label, device_role, status)
      VALUES (${device}, ${tenant}, ${Buffer.from(randomUUID())}, 'Principal', 'primary_server', 'active')`;
    const connection = {id: randomUUID(), user_id: owner, name: "Estúdio", url: "http://192.168.0.10:8088", username: null, password: null,
      is_default: true, ndi_sources: [], last_state: {big: "x".repeat(60_000)}, last_inputs: [{n: 1}], last_synced_at: "2026-12-20T10:00:00Z",
      created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z"};
    const button = {id: randomUUID(), user_id: owner, nome: "Vinheta", category: "GERAL", color: null, icon: null, shortcut: null,
      commands: [{fn: "Cut"}], estudio: "FM", horario: "07:00:00", dias_semana: ["seg"], data_especifica: null,
      created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z"};
    const source = {"vmix-connections": [connection], "vmix-buttons": [button], "vmix-presets": []};
    const projected = Object.fromEntries(Object.entries(source).map(([key, rows]) => [key, rows.map(row => ({...row}))]));
    const run = () => db.begin(tx => importCommercialRows(tx, {tenant, owner, device, source, projected}));
    const first = await run();
    assert.equal(first.imported, 2);
    assert.equal(first.domains, 3);
    const second = await run();
    assert.equal(second.imported, 0, "reimport does not duplicate");
    const rows = await db`SELECT domain, data FROM housemix_commercial_records WHERE tenant_id=${tenant} ORDER BY domain`;
    assert.deepEqual(rows.map(row => row.domain), ["vmix-buttons", "vmix-connections"]);
    const saved = rows.find(row => row.domain === "vmix-connections").data;
    assert.equal(saved.url, connection.url);
    assert.equal("last_state" in saved || "last_inputs" in saved || "last_synced_at" in saved || "user_id" in saved || "id" in saved, false);
    const [archived] = await db`SELECT source_record FROM housemix_commercial_sources WHERE tenant_id=${tenant} AND domain='vmix-connections'`;
    assert.equal(archived.source_record.last_state.big.length, 60_000, "the original source keeps every field");
    const [receipts] = await db`SELECT count(*)::int AS n FROM housemix_commercial_imports WHERE tenant_id=${tenant}`;
    assert.equal(receipts.n, 3, "empty presets still get an import receipt");
  } finally {
    await db.end();
  }
});
