import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import postgres from "postgres";
import {SCHEMA_UPGRADES, applySchemaUpgrades} from "../schema-upgrades.mjs";
import {commercialDomain, commercialPatch, listenerRow, sorteioDomains} from "../commercial-data.mjs";
import {importCommercialRows} from "../scripts/station-commercial-import.mjs";

const owner = randomUUID();
const prize = {id: randomUUID(), user_id: owner, nome: "Kit camiseta", descricao: null, imagem_url: null, quantidade_estoque: 5,
  dias_validade: 7, ativo: true, programa_id: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z"};
const listener = {id: randomUUID(), user_id: owner, nome: "Ouvinte Teste", telefone: "11900000000", cidade: "Cidade", pontuacao: 10, banido: false,
  origem_cadastro: "app", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  cpf: "00000000000", email: "ouvinte@example.invalid", data_nascimento: "1990-01-01", renda: "5", escolaridade: "x", sexo: "x", setor: "x"};

test("draw domains validate every edit and listeners stay read-only without sensitive fields", () => {
  for (const domain of [...Object.keys(sorteioDomains), "ouvintes"]) assert.equal(commercialDomain(domain), true, domain);
  assert.deepEqual(Object.keys(listenerRow(listener)).sort(), ["banido", "cidade", "created_at", "id", "nome", "origem_cadastro", "pontuacao", "telefone", "updated_at", "user_id"]);
  assert.deepEqual(commercialPatch("ouvintes", {nome: "x"}), {nome: "x"});
  assert.equal(commercialPatch("ouvintes", {nome: "x", senha: "y"}), null);
  assert.deepEqual(commercialPatch("sorteio-premios", {nome: " Kit ", quantidade_estoque: 3, dias_validade: 10}), {nome: "Kit", quantidade_estoque: 3, dias_validade: 10});
  assert.ok(commercialPatch("sorteio-premios", {imagem_url: "/__housemix_program_media/" + "a".repeat(64)}));
  for (const bad of [{}, {nome: ""}, {quantidade_estoque: -1}, {quantidade_estoque: 1.5}, {dias_validade: 0}, {user_id: owner},
    {imagem_url: "file:///c:/x.png"}, {programa_id: "x"}, {ativo: "sim"}]) {
    assert.equal(commercialPatch("sorteio-premios", bad), null, JSON.stringify(bad));
  }
  assert.ok(commercialPatch("sorteio-premio-programas", {premio_id: randomUUID(), programa_id: randomUUID(), quantidade: 2}));
  assert.equal(commercialPatch("sorteio-premio-programas", {premio_id: "x"}), null);
  assert.ok(commercialPatch("sorteio-sorteios", {premio_id: randomUUID(), nome_ganhador: "Fulano", entrega_token: "t", entregue: true,
    data_entrega: "2026-12-20T10:00:00Z", ouvinte_id: null}));
  for (const bad of [{nome_ganhador: ""}, {entregue: 1}, {data_expiracao: "ontem"}, {premio_id: "x"}, {desconhecido: 1}]) {
    assert.equal(commercialPatch("sorteio-sorteios", bad), null, JSON.stringify(bad));
  }
});

const url = process.env.DATABASE_URL;
test("036 unions the draw domains into the checks and the import is idempotent", {skip: !url && "DATABASE_URL not set"}, async () => {
  const db = postgres(url, {max: 2, onnotice: () => {}});
  try {
    await applySchemaUpgrades(db);
    assert.deepEqual(await applySchemaUpgrades(db), [], "second start applies nothing");
    for (const table of ["housemix_commercial_records", "housemix_commercial_imports"]) {
      const checks = await db`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid=${table}::regclass AND conname LIKE ${table + "_domain_%check"}`;
      assert.equal(checks.length, 1, table);
      for (const domain of [...Object.keys(sorteioDomains), "ouvintes", "vmix-presets", "station-settings"]) assert.match(checks[0].def, new RegExp(`'${domain}'`), `${table} ${domain}`);
    }
    // Another module may have widened the check first: the union keeps its domains too.
    // Runs on temporary copies of the tables (same names), so parallel tests never wait on this DDL.
    const rollback = new Error("rollback");
    await db.begin(async tx => {
      for (const table of ["housemix_commercial_records", "housemix_commercial_imports"])
        await tx.unsafe(`CREATE TEMP TABLE ${table} (domain text NOT NULL, CONSTRAINT ${table}_domain_v77_check CHECK (domain IN ('citations','modulo-futuro')))`);
      await tx.unsafe(SCHEMA_UPGRADES.find(item => item.name === "036_local_sorteios").sql);
      for (const table of ["housemix_commercial_records", "housemix_commercial_imports"]) {
        const checks = await tx`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid=${table}::regclass AND contype='c'`;
        assert.equal(checks.length, 1, table);
        assert.match(checks[0].def, /'modulo-futuro'/);
        assert.match(checks[0].def, /'sorteio-sorteios'/);
        assert.match(checks[0].def, /'ouvintes'/);
        assert.match(checks[0].def, /'vmix-presets'/);
      }
      throw rollback;
    }).catch(problem => { if (problem !== rollback) throw problem; });

    const tenant = randomUUID(), device = randomUUID();
    await db`INSERT INTO tenants (id, slug, display_name) VALUES (${tenant}, ${"d-" + tenant.slice(0, 8)}, 'Teste sorteios')`;
    await db`INSERT INTO housemix_station_imports (tenant_id, source_station_id, source_owner_id, source_digest)
      VALUES (${tenant}, ${randomUUID()}, ${owner}, ${"0".repeat(64)})`;
    await db`INSERT INTO local_devices (id, tenant_id, device_key_hash, label, device_role, status)
      VALUES (${device}, ${tenant}, ${Buffer.from(randomUUID())}, 'Principal', 'primary_server', 'active')`;
    const source = {"sorteio-premios": [prize], ouvintes: [listenerRow(listener)]};
    const projected = Object.fromEntries(Object.entries(source).map(([key, rows]) => [key, rows.map(row => ({...row}))]));
    const run = () => db.begin(tx => importCommercialRows(tx, {tenant, owner, device, source, projected}));
    assert.equal((await run()).imported, 2);
    assert.equal((await run()).imported, 0, "reimport does not duplicate");
    const [stored] = await db`SELECT data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='ouvintes'`;
    assert.equal(stored.data.nome, "Ouvinte Teste");
    assert.equal(JSON.stringify(stored.data).includes("example.invalid"), false);
    assert.equal("cpf" in stored.data, false);
    const [archived] = await db`SELECT source_record FROM housemix_commercial_sources WHERE tenant_id=${tenant} AND domain='ouvintes'`;
    assert.equal("cpf" in archived.source_record, false, "sensitive fields are not even archived");
  } finally {
    await db.end();
  }
});
