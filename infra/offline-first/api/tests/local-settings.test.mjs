import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import postgres from "postgres";
import {applySchemaUpgrades} from "../schema-upgrades.mjs";
import {commercialDomain, commercialPatch, stationSettingsId, stationSettingsRows} from "../commercial-data.mjs";
import {importCommercialRows} from "../scripts/station-commercial-import.mjs";

const owner = randomUUID();
const settings = {id: randomUUID(), user_id: owner, vmix_shortcuts: {"1": "F1"}, vmix_input_mapping: {abertura: 3},
  vmix_url: "http://192.168.0.10:8088", vmix_user: null, vmix_pass: " p ", weather_city: "Cidade Teste", weather_lat: -23.5,
  weather_lon: -46.6, music_source_mode: "xml", cenario_config: {broadcast: {}}, infomusic_ai_monthly_count: 3};

test("station settings carry only the live fields and validate every edit", () => {
  assert.equal(commercialDomain("station-settings"), true);
  const [row] = stationSettingsRows(settings, owner);
  assert.deepEqual(Object.keys(row).sort(), ["id", "user_id", "vmix_input_mapping", "vmix_pass", "vmix_shortcuts", "vmix_url",
    "vmix_user", "weather_city", "weather_lat", "weather_lon"]);
  assert.equal(row.id, stationSettingsId);
  assert.deepEqual(stationSettingsRows(undefined, owner), []);
  assert.deepEqual(commercialPatch("station-settings", {vmix_shortcuts: {"2": "F2"}}), {vmix_shortcuts: {"2": "F2"}});
  assert.equal(commercialPatch("station-settings", {vmix_pass: " p "}).vmix_pass, " p ", "passwords are not trimmed");
  assert.deepEqual(commercialPatch("station-settings", {vmix_url: "", weather_lat: null}), {vmix_url: "", weather_lat: null});
  for (const bad of [{}, {music_source_mode: "xml"}, {user_id: owner}, {vmix_url: "file:///c:/x"}, {weather_lat: 91},
    {weather_lon: "1"}, {vmix_shortcuts: []}, {vmix_input_mapping: {x: "y".repeat(70_000)}}]) {
    assert.equal(commercialPatch("station-settings", bad), null, JSON.stringify(bad).slice(0, 60));
  }
});

const url = process.env.DATABASE_URL;
test("035 accepts the station settings and the import is idempotent", {skip: !url && "DATABASE_URL not set"}, async () => {
  const db = postgres(url, {max: 2, onnotice: () => {}});
  try {
    await applySchemaUpgrades(db);
    assert.deepEqual(await applySchemaUpgrades(db), [], "second start applies nothing");
    const [check] = await db`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='housemix_commercial_records'::regclass AND conname LIKE 'housemix_commercial_records_domain_%check'`;
    assert.match(check.def, /station-settings/);
    const tenant = randomUUID(), device = randomUUID();
    await db`INSERT INTO tenants (id, slug, display_name) VALUES (${tenant}, ${"s-" + tenant.slice(0, 8)}, 'Teste configurações')`;
    await db`INSERT INTO housemix_station_imports (tenant_id, source_station_id, source_owner_id, source_digest)
      VALUES (${tenant}, ${randomUUID()}, ${owner}, ${"0".repeat(64)})`;
    await db`INSERT INTO local_devices (id, tenant_id, device_key_hash, label, device_role, status)
      VALUES (${device}, ${tenant}, ${Buffer.from(randomUUID())}, 'Principal', 'primary_server', 'active')`;
    const source = {"station-settings": stationSettingsRows(settings, owner)};
    const projected = {"station-settings": source["station-settings"].map(row => ({...row}))};
    const run = () => db.begin(tx => importCommercialRows(tx, {tenant, owner, device, source, projected}));
    assert.equal((await run()).imported, 1);
    assert.equal((await run()).imported, 0, "reimport does not duplicate");
    const rows = await db`SELECT id, data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='station-settings'`;
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].data.vmix_input_mapping, {abertura: 3});
    assert.equal(rows[0].data.weather_lat, -23.5);
    const [archived] = await db`SELECT source_record FROM housemix_commercial_sources WHERE tenant_id=${tenant} AND domain='station-settings'`;
    assert.equal("cenario_config" in archived.source_record || "music_source_mode" in archived.source_record, false);
  } finally {
    await db.end();
  }
});
