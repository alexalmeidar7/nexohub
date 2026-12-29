// The separate programs: the vMix commanded by the principal, the way in from outside, the public page and Instagram.
import assert from "node:assert/strict";
import test from "node:test";
import postgres from "postgres";
import express from "express";
import { WebSocket } from "ws";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { applySchemaUpgrades } from "../schema-upgrades.mjs";
import { createOnlineAccess, ONLINE_ORIGIN } from "../online-access.mjs";
import { stationRoute } from "../snapshot-lan.mjs";
import { registerVmixCommand } from "../vmix-command.mjs";
import { registerSocial } from "../social-routes.mjs";
import { createMasterSync } from "../master-sync.mjs";
import { ensureTeam, registerTeamAccess, TEAM, teamMayWrite } from "../team-access.mjs";
import { attachProgramRealtime } from "../program-realtime.mjs";
import { stationSettingsId } from "../commercial-data.mjs";
const url = process.env.DATABASE_URL, local = url && ["127.0.0.1", "localhost"].includes(new URL(url).hostname) && new URL(url).pathname.endsWith("_test");
const listen = server => new Promise(done => server.listen(0, "127.0.0.1", () => done(server.address().port)));

test("what each access may ask", () => {
  assert.equal(teamMayWrite(TEAM.vmix, "POST", "/v1/programs/vmix-command"), true); assert.equal(teamMayWrite(TEAM.locutor, "POST", "/v1/programs/vmix-command"), false); assert.equal(teamMayWrite(TEAM.player, "POST", "/v1/programs/vmix-command"), false);
  assert.equal(teamMayWrite(TEAM.vmix, "PUT", "/v1/programs/commercial/vmix-buttons/x"), true); assert.equal(teamMayWrite(TEAM.vmix, "PUT", "/v1/programs/commercial/clients/x"), false); assert.equal(teamMayWrite(TEAM.player, "PUT", "/v1/programs/commercial/channels/x"), false);
  assert.equal(teamMayWrite(TEAM.locutor, "POST", "/v1/programs/social"), false); assert.equal(teamMayWrite(["redessociais"], "POST", "/v1/programs/social"), true);
  for (const [method, path] of [["POST", "/v1/programs/vmix-command"], ["GET", "/v1/team/link"], ["GET", "/v1/programs/linkbio-state"], ["POST", "/v1/programs/linkbio-publish"], ["POST", "/v1/programs/social"], ["GET", "/v1/programs/vmix-keys"]]) assert.equal(stationRoute(method, path), true, path);
  assert.equal(stationRoute("POST", "/v1/devices/workstation-invites"), false); assert.equal(stationRoute("GET", "/v1/programs/backup"), false);
});

test("the principal commands only the vMix of the station; outside enters by the same door", { skip: !local, timeout: 60_000 }, async t => {
  const db = postgres(url, { max: 5, onnotice() {} }); await applySchemaUpgrades(db);
  const tenant = randomUUID(), owner = randomUUID(), import1 = randomUUID(), device = randomUUID(), key = randomBytes(32).toString("base64url");
  await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenant},${"sp-" + tenant.slice(0, 6)},'Rádio')`;
  await db`INSERT INTO housemix_station_imports(tenant_id,source_station_id,source_owner_id,source_digest) VALUES(${tenant},${import1},${owner},repeat('c',64))`;
  await db`INSERT INTO housemix_music_imports(tenant_id,source_station_id,source_owner_id,source_digest,counts) VALUES(${tenant},${import1},${owner},repeat('a',64),'{}'::jsonb)`;
  await db`INSERT INTO local_devices(id,tenant_id,device_key_hash,label,device_role,status) VALUES(${device},${tenant},${createHash("sha256").update(key).digest()},'Fora','workstation','active')`;
  await db`INSERT INTO housemix_commercial_records(tenant_id,domain,id,version,data) VALUES(${tenant},'vmix-connections',${randomUUID()},1,${db.json({ name: "FM", url: "192.168.0.50:8088", username: "u", password: "p" })})`;
  await ensureTeam(db); assert.equal((await db`SELECT 1 FROM housemix_team_access WHERE tenant_id=${tenant}`).length, 7);
  let account = { role: "owner", user_subject: owner }, modules, sent = [], fails = false;
  const app = express(); app.use(express.json());
  const auth = (req, res, next) => { if (req.get("authorization") !== "Bearer " + key) return res.status(401).json({ error: "invalid_device_credentials" }); req.device = { id: device, tenant_id: tenant, device_role: "workstation" }; req.teamModules = modules; next(); };
  const session = async () => account;
  registerVmixCommand(app, db, auth, session, { read: async (...all) => { if (fails) throw Error("caiu"); sent.push(all); return "<vmix></vmix>"; }, runner: { run: async (...all) => { sent.push(all); return all[1].map(() => true); } } });
  registerTeamAccess(app, db, auth, session, { pem: "PEM", port: 8787, online: { status: async () => ({ host: "hm-x.nexobrasil.net" }) } });
  const door = createOnlineAccess(db, app); let live = 0;
  const realtime = attachProgramRealtime(door, db, async headers => headers.authorization === "Bearer " + key ? { id: device, tenant_id: tenant } : null, { allowUpgrade: req => { live++; return door.allowUpgrade(req); }, cursorExists: async () => true, loadEvents: async () => [] });
  const port = await listen(door), base = `http://127.0.0.1:${port}`; t.after(async () => { realtime.close(); door.closeAllConnections(); door.close(); await db.end(); });
  const ask = async (path, body, origin = ONLINE_ORIGIN) => { const response = await fetch(base + path, { method: body ? "POST" : "GET", headers: { origin, authorization: "Bearer " + key, "content-type": "application/json" }, body: body && JSON.stringify(body) }); return [response.status, await response.json()]; };
  assert.deepEqual(await ask("/v1/programs/vmix-command", { base: "http://192.168.0.50:8088", path: "/api/" }), [200, { body: "<vmix></vmix>" }]); assert.deepEqual(sent[0], ["http://192.168.0.50:8088", "/api/", "u", "p"], "the password is the one of the station");
  assert.deepEqual(await ask("/v1/programs/vmix-command", { base: "192.168.0.50:8088/", paths: ["/api/?Function=Cut"] }), [200, { results: [true] }]);
  for (const bad of ["http://192.168.0.51:8088", "http://192.168.0.50:80", "file:///c:/", null]) assert.equal((await ask("/v1/programs/vmix-command", { base: bad, path: "/api/" }))[0], 404, String(bad));
  fails = true; assert.equal((await ask("/v1/programs/vmix-command", { base: "http://192.168.0.50:8088", path: "/api/" }))[0], 502); fails = false;
  account = { role: "operator", user_subject: "equipe:locutor" }; modules = TEAM.locutor; assert.equal((await ask("/v1/programs/vmix-command", { base: "http://192.168.0.50:8088", path: "/api/" }))[0], 403);
  account = { role: "operator", user_subject: "equipe:vmix" }; modules = TEAM.vmix; assert.equal((await ask("/v1/programs/vmix-command", { base: "http://192.168.0.50:8088", path: "/api/" }))[0], 200);
  const [, link] = await ask("/v1/team/link"); assert.deepEqual([link.tenant, link.sourceOwner, link.team, link.certificate, link.host], [tenant, owner, "vmix", "PEM", "hm-x.nexobrasil.net"]);
  account = null; assert.equal((await ask("/v1/team/link"))[0], 401); assert.equal((await ask("/v1/team/link", null, "https://outro.com"))[0], 403);
  const socket = options => new Promise(done => { const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/programs/realtime?after=0`, options); ws.on("open", () => { ws.close(); done("open"); }); ws.on("unexpected-response", (_q, r) => { done(r.statusCode); ws.terminate(); }); ws.on("error", () => {}); });
  assert.equal(await socket({ origin: ONLINE_ORIGIN, headers: { authorization: "Bearer " + key } }), "open"); assert.equal(await socket({ origin: "https://outro.com", headers: { authorization: "Bearer " + key } }), 403); assert.equal(await socket({ headers: { authorization: "Bearer " + key } }), 403); assert.equal(await socket({ origin: ONLINE_ORIGIN, headers: { authorization: "Bearer x" } }), 401); assert.equal(live, 4);
});

test("the Link Bio goes right after it is saved, and the screen says the truth", { skip: !local, timeout: 60_000 }, async t => {
  const db = postgres(url, { max: 4, onnotice() {} }); await applySchemaUpgrades(db); t.after(() => db.end());
  const tenant = randomUUID(), owner = randomUUID(); let site = "ok"; const pages = [];
  await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenant},${"lb-" + tenant.slice(0, 6)},'Rádio')`;
  await db`INSERT INTO housemix_station_imports(tenant_id,source_station_id,source_owner_id,source_digest) VALUES(${tenant},${randomUUID()},${randomUUID()},repeat('c',64))`; await db`INSERT INTO housemix_music_imports(tenant_id,source_station_id,source_owner_id,source_digest,counts) VALUES(${tenant},${randomUUID()},${owner},repeat('a',64),'{}'::jsonb)`;
  await db`INSERT INTO housemix_local_music_master(tenant_id,secret,status) VALUES(${tenant},${randomBytes(32).toString("base64url")},'autorizada')`;
  const save = config => db`INSERT INTO housemix_commercial_records(tenant_id,domain,id,version,data) VALUES(${tenant},'station-settings',${stationSettingsId},1,${db.json({ link_bio: config })}) ON CONFLICT(tenant_id,domain,id) DO UPDATE SET version=housemix_commercial_records.version+1,data=excluded.data`;
  const sync = createMasterSync(db, { url: "https://site.teste/index.php", request: async (address, options) => { if (site === "off") throw new TypeError("fetch failed"); assert.match(String(address), /r=linkbio$/); if (site === "busy") return { ok: false, status: 409, json: async () => ({ erro: "endereco_em_uso" }) }; pages.push(JSON.parse(options.body)); return { ok: true, status: 200, json: async () => ({ ok: true }) }; } });
  assert.equal((await sync.state(tenant)).state, "empty"); await save({ slug: "radio", published: true, station_name: "A" }); assert.equal((await sync.state(tenant)).state, "waiting");
  assert.equal((await sync.publish(tenant)).state, "published"); assert.equal(pages[0].config.station_name, "A"); assert.ok((await sync.state(tenant)).at);
  await sync.publish(tenant); assert.equal(pages.length, 1, "nothing changed, nothing sent");
  site = "off"; await save({ slug: "radio", published: true, station_name: "B" }); assert.deepEqual((({ state, reason }) => [state, reason])(await sync.publish(tenant)), ["problem", "offline"]);
  site = "busy"; assert.equal((await sync.publish(tenant)).reason, "address"); site = "ok"; assert.equal((await sync.publish(tenant)).state, "published");
  await save({ slug: "radio", published: false }); assert.equal((await sync.publish(tenant)).state, "draft");
});

test("Instagram goes through Nexo's site and its permission never comes", { skip: !local, timeout: 60_000 }, async t => {
  const db = postgres(url, { max: 4, onnotice() {} }); await applySchemaUpgrades(db); let server; t.after(async () => { server?.close(); await db.end(); });
  const tenant = randomUUID(), sha = createHash("sha256").update("foto").digest("hex"), asked = []; let answer = [200, { pronto: true, conta: null, envios: [] }], account = { role: "owner" }, modules;
  await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenant},${"ig-" + tenant.slice(0, 6)},'Rádio')`; await db`INSERT INTO housemix_local_music_master(tenant_id,secret) VALUES(${tenant},${randomBytes(32).toString("base64url")})`;
  await db`INSERT INTO housemix_station_imports(tenant_id,source_station_id,source_owner_id,source_digest) VALUES(${tenant},${randomUUID()},${randomUUID()},repeat('c',64))`; await db`INSERT INTO housemix_music_imports(tenant_id,source_station_id,source_owner_id,source_digest,counts) VALUES(${tenant},${randomUUID()},${randomUUID()},repeat('a',64),'{}'::jsonb)`; await db`INSERT INTO housemix_station_media(tenant_id,sha256,mime,content) VALUES(${tenant},${sha},'image/jpeg',${Buffer.from("foto")})`;
  const app = express(); app.use(express.json()); registerSocial(app, db, (req, _res, next) => { req.device = { tenant_id: tenant }; req.teamModules = modules; next(); }, async () => account, { url: "https://site.teste/i.php", request: async (address, options) => { asked.push([address, JSON.parse(options.body)]); if (!answer) throw Error("x"); return { status: answer[0], json: async () => answer[1] }; } });
  server = app.listen(0); await new Promise(done => server.once("listening", done));
  const ask = async body => { const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/programs/social`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return [response.status, await response.json()]; };
  assert.equal((await ask({ op: "state" }))[1].pronto, true); answer = [200, { url: "https://evil.com/" }]; assert.equal((await ask({ op: "connect" }))[0], 502); answer = [200, { url: "https://www.instagram.com/oauth/authorize?x=1" }]; assert.equal((await ask({ op: "connect" }))[0], 200);
  answer = [200, { situacao: "publicado" }]; const good = { op: "publish", id: randomUUID(), kind: "feed", caption: "Oi", image: "housemix://desktop/__housemix_program_media/" + sha }; assert.equal((await ask(good))[1].situacao, "publicado"); assert.equal(Buffer.from(asked.at(-1)[1].imagem, "base64").toString(), "foto");
  for (const bad of [{ ...good, image: "https://x.com/a.jpg" }, { ...good, kind: "reel" }, { ...good, id: "1" }, { op: "x" }]) assert.equal((await ask(bad))[0], 400); assert.equal((await ask({ ...good, image: "/__housemix_program_media/" + "0".repeat(64) }))[0], 404);
  answer = [503, { erro: "instagram_sem_chave" }]; assert.equal((await ask({ op: "connect" }))[1].error, "social_instagram_sem_chave"); answer = null; assert.equal((await ask({ op: "state" }))[1].error, "social_offline");
  account = { role: "operator" }; modules = ["musica"]; assert.equal((await ask({ op: "state" }))[0], 403); modules = ["redessociais"]; answer = [200, {}]; assert.equal((await ask({ op: "state" }))[0], 200);
});
