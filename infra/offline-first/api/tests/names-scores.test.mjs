import assert from "node:assert/strict";
import test from "node:test";
import postgres from "postgres";
import { randomUUID } from "node:crypto";
import { applySchemaUpgrades } from "../schema-upgrades.mjs";
import { createRepair, repairStation } from "../name-repair.mjs";
import { matchKey } from "../music-match.mjs";
import { clickRow, equalizePresenters, registerVmixScores } from "../vmix-scores.mjs";
import { ensureTeam, shortName } from "../team-access.mjs";
import { checkOperatorPassword, operatorLogin } from "../operator-login.mjs";
import { hashOperatorPassword } from "../local-operator-password.mjs";
import { findCuriosity } from "../music-texts.mjs";
const X = "\uFFFD";
test("the lost accent comes back only when there is no doubt", () => {
  const fix = createRepair(["Zé Neto e Cristiano", "Zezé di Camargo", "Coração Partido", "Leandro e Leonardo"], ["Zezé e Luciano gravaram."]);
  assert.equal(fix(`Z${X} NETO E CRISTIANO`), "zé neto e cristiano"); assert.equal(fix(`ZEZ${X} DI CAMARGO E LUCIANO`), "zezé di camargo e luciano");
  assert.equal(fix(`${X} O AMOR`), "é o amor"); assert.equal(fix(`CORA${X}${X}O SERTANEJO`), "coração sertanejo"); assert.equal(fix(`VOC${X} N${X}O VALE`), "você não vale");
  assert.equal(fix(`KRX${X}W`), null); assert.equal(fix("Oceano"), "oceano"); assert.equal(fix(`GR${X}VIDA`, "A música Grávida conta..."), "grávida");
});
test("points: only valid presses, every presenter", () => {
  const good = clickRow({ id: randomUUID(), created_at: new Date().toISOString(), points: 2, locutores: ["Ana", "Ana", "Beto"], locutor_nome: "Ana", button_id: "1" });
  assert.deepEqual(good.presenters, ["Ana", "Beto"]); assert.equal(clickRow({ id: "x", created_at: new Date().toISOString() }), null); assert.equal(clickRow({ id: randomUUID(), created_at: "2050-01-01" }), null);
});
const url = process.env.DATABASE_URL, local = url && ["127.0.0.1", "localhost"].includes(new URL(url).hostname) && new URL(url).pathname.endsWith("_test");
test("curiosities and plays of the station are repaired, and the month's points are summed", { skip: !local }, async t => {
  const db = postgres(url, { onnotice: () => {} }); t.after(() => db.end()); await applySchemaUpgrades(db);
  const tenant = randomUUID(); await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenant},${"n-" + tenant.slice(0, 6)},'Positiva FM')`;
  await db`INSERT INTO housemix_local_music_plays(tenant_id,start_ms,artista,musica,duration_seconds) VALUES(${tenant},${Date.now()},'ZÉ NETO E CRISTIANO','LARGADO ÀS TRAÇAS',200),(${tenant},${Date.now() - 9e5},${`Z${X} NETO E CRISTIANO`},'NOTIFICAÇÃO PREFERIDA',200)`;
  for (const [a, m, c] of [[`z${X} neto e cristiano`, `largado ${X}s tra${X}as`, "Largado às Traças foi gravada em 2018."], [`qq${X}w`, "x", "Outro texto."]]) await db`INSERT INTO housemix_local_music_curiosities(tenant_id,artist_key,title_key,curiosity,version) VALUES(${tenant},${a},${m},${c},1)`;
  assert.deepEqual(await repairStation(db, tenant, { matchKey }), { fixed: 2, left: 1 });
  assert.equal(await findCuriosity(db, tenant, "Zé Neto e Cristiano", "Largado às Traças"), "Largado às Traças foi gravada em 2018.");
  assert.equal((await db`SELECT count(*)::int AS n FROM housemix_local_music_plays WHERE tenant_id=${tenant} AND artista='ZÉ NETO E CRISTIANO'`)[0].n, 2);
  assert.deepEqual(await repairStation(db, tenant, { matchKey }), { fixed: 0, left: 1 });
  const routes = {}, app = { get: (path, _auth, run) => { routes["GET " + path] = run; }, post: (path, _auth, run) => { routes["POST " + path] = run; } };
  registerVmixScores(app, db, null, async () => ({ role: "operator" }));
  const call = async (name, more) => { let out, status = 200; const res = { set() {}, status(code) { status = code; return res; }, json(value) { out = value; } }; await routes[name]({ device: { tenant_id: tenant, device_role: "workstation", id: randomUUID() }, query: {}, body: {}, ...more }, res); return { status, out }; };
  const id = randomUUID(), now = new Date().toISOString(), row = (more = {}) => ({ id: randomUUID(), created_at: now, points: 1.5, locutores: ["Ana", "Beto"], button_id: "b", button_name: "C1", button_category: "CAMERAS", program_name: "Bom dia", ...more });
  assert.equal((await call("POST /v1/programs/vmix-clicks", { body: { rows: [row({ id }), row({ id }), row({ locutores: ["Ana"] }), { id: "ruim" }] } })).status, 200);
  const { out } = await call("GET /v1/programs/vmix-scores"); assert.deepEqual(out.rows.map(r => [r.name, r.points, r.clicks]), [["Ana", 3, 2], ["Beto", 1.5, 1]]); assert.equal(out.rows[0].month, out.month);
  const list = await call("GET /v1/programs/vmix-clicks", { query: { from: new Date(Date.now() - 864e5).toISOString(), to: new Date(Date.now() + 1e4).toISOString() } }); assert.equal(list.out.rows.length, 2); assert.equal(list.out.rows[0].button_name, "C1");
});

test("two presenters of the same programme: equal by the highest, once, and then together", { skip: !local }, async t => {
  const db = postgres(url, { onnotice: () => {} }); t.after(() => db.end()); await applySchemaUpgrades(db);
  const tenant = randomUUID(); await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenant},${"p-" + tenant.slice(0, 6)},'Positiva FM')`;
  await db`INSERT INTO housemix_station_imports(tenant_id,source_station_id,source_owner_id,source_digest) VALUES(${tenant},${randomUUID()},${randomUUID()},repeat('c',64))`;
  const person = async nome => { const id = randomUUID(); await db`INSERT INTO housemix_commercial_records(tenant_id,domain,id,version,data) VALUES(${tenant},'presenters',${id},1,${db.json({ nome })})`; return id; };
  const [marcio, carol, solo] = [await person("Márcio Rodrigues"), await person("Carol"), await person("Reginaldo")];
  for (const [nome, ids] of [["Bom dia", [marcio, carol]], ["Vale Night", [solo]]]) await db`INSERT INTO housemix_local_programs(tenant_id,id,version,data) VALUES(${tenant},${randomUUID()},1,${db.json({ nome, ativo: true, apresentadores_ids: ids })})`;
  const press = (names, points) => db`INSERT INTO housemix_vmix_clicks(tenant_id,id,created_at,presenters,points,data) VALUES(${tenant},${randomUUID()},now(),${db.array(names)}::text[],${points},'{}')`;
  const total = async () => Object.fromEntries((await db`SELECT p.name,sum(points)::float8 AS n FROM housemix_vmix_clicks c CROSS JOIN LATERAL unnest(c.presenters) AS p(name) WHERE tenant_id=${tenant} GROUP BY 1`).map(row => [row.name, row.n]));
  await press(["Márcio Rodrigues"], 973); await press(["Carol"], 120.5); await press(["Reginaldo"], 40);
  assert.equal(await equalizePresenters(db, tenant), 1); assert.deepEqual(await total(), { "Márcio Rodrigues": 973, Carol: 973, Reginaldo: 40 });
  await press(["Márcio Rodrigues", "Carol"], 2); assert.equal(await equalizePresenters(db, tenant), 0); assert.deepEqual(await total(), { "Márcio Rodrigues": 975, Carol: 975, Reginaldo: 40 });
});

test("short e-mail of the team; the one with the code still opens", { skip: !local }, async t => {
  assert.equal(shortName("INTERATIVA FM 94.9", "radio-4ac9c02c9eff47fcb963fd0d"), "interativafm"); assert.equal(shortName("Positiva FM", "radio-4ac9c02c9eff47fcb963fd0d"), "positivafm"); assert.equal(shortName("Rádio Jornal 96.5 FM", "radio-4ac9c02c9eff47fcb963fd0d"), "radiojornalfm");
  assert.equal(shortName("Positiva FM 99.1", "radio03253125051e44c48bc972bf29c360f6"), "positivafm"); assert.equal(shortName("Radio 03253125", "radio03253125051e44c48bc972bf29c360f6"), "radio03253125051e44c48bc972bf29c360f6");
  assert.equal(shortName("Outro nome", "positivafm"), "positivafm"); assert.equal(shortName("", "radio-4ac9c02c9eff47fcb963fd0d"), "radio4ac9c02c9eff47fcb963fd0d");
  const db = postgres(url, { onnotice: () => {} }); t.after(() => db.end()); await applySchemaUpgrades(db); await db`UPDATE tenants SET status='inactive' WHERE status='active'`.catch(() => {});
  const tenant = randomUUID(), slug = "radio-" + randomUUID().replaceAll("-", "").slice(0, 24), old = "opec." + slug.replace("-", "") + "@housemix.net";
  await db`INSERT INTO tenants(id,slug,display_name,status) VALUES(${tenant},${slug},'INTERATIVA FM','active')`;
  await db`INSERT INTO local_operator_accounts(tenant_id,user_subject,email,password_verifier,role,status) VALUES(${tenant},${randomUUID()},'dono@radio.com',${await hashOperatorPassword("senha-da-radio-1")},'owner','active')`;
  await ensureTeam(db); await ensureTeam(db);
  assert.equal((await db`SELECT email FROM local_operator_accounts WHERE tenant_id=${tenant} AND user_subject='equipe:opec'`)[0].email, "opec.interativafm@housemix.net");
  for (const email of ["opec.interativafm@housemix.net", old]) { assert.ok(await checkOperatorPassword(db, tenant, email, "senha-da-radio-1"), email); assert.notEqual((await operatorLogin(db, { tenantId: tenant, email, password: "errada" })).reason, "email_not_found"); }
  assert.equal(await checkOperatorPassword(db, tenant, "opec.outra@housemix.net", "senha-da-radio-1"), null);
});
