// Team keys and the entrance from outside, over the real network code of both sides. Needs an empty test database.
import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import postgres from "postgres";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID, X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { once } from "node:events";
import { createServer as createTls } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applySchemaUpgrades } from "../schema-upgrades.mjs";
import { hashOperatorPassword } from "../local-operator-password.mjs";
import { registerLocalOperatorRoutes } from "../local-operator-routes.mjs";
import { createSnapshotLanServer } from "../snapshot-lan.mjs";
import { registerStationPeople } from "../station-people.mjs";
import { ensureTeam, registerTeamAccess, teamMayWrite, TEAM } from "../team-access.mjs";
import { createOnlineAccess, ONLINE_ORIGIN } from "../online-access.mjs";
import link from "../../../../desktop/team-link.cjs";
import pairingModule from "../../../../desktop/workstation-pairing.cjs";
import apiModule from "../../../../desktop/local-program-api.cjs";
const url = process.env.DATABASE_URL, local = url && ["127.0.0.1", "localhost"].includes(new URL(url).hostname) && new URL(url).pathname.endsWith("_test");
const hash = value => createHash("sha256").update(value).digest();
const certificate = dir => { const cert = join(dir, randomUUID() + ".pem"), key = cert + ".key"; execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1"], { stdio: "ignore" }); return { cert: readFileSync(cert), key: readFileSync(key) }; };

test("what each function may change", () => {
  const id = randomUUID();
  assert.equal(teamMayWrite(TEAM.comercial, "PUT", `/v1/programs/commercial/clients/${id}`), true);
  for (const [profile, path] of [["comercial", `/v1/programs/${id}`], ["locutor", `/v1/programs/commercial/clients/${id}`], ["recepcao", "/v1/music/blocked"], ["opec", `/v1/programs/commercial/station-profile/${id}`], ["producao", `/v1/programs/commercial/vmix-buttons/${id}`], ["comercial", "/v1/team/locutor"], ["locutor", `/v1/interactivity/activities/${id}`]])
    assert.equal(teamMayWrite(TEAM[profile], "PUT", path), false, profile + path);
  assert.equal(link.isTeamEmail("vmix.radio@housemix.net"), true); assert.equal(link.isTeamEmail("dono@radio.com"), false);
});

test("own password, one account per computer and authorization from outside", { skip: !local, timeout: 90_000 }, async t => {
  const db = postgres(url, { max: 6, onnotice: () => {} }), dir = mkdtempSync(join(tmpdir(), "team-"));
  const closing = []; t.after(async () => { for (const s of closing) { s.closeAllConnections?.(); s.close(); } await db.end(); rmSync(dir, { recursive: true, force: true }); });
  await applySchemaUpgrades(db);
  const tenant = randomUUID(), owner = randomUUID(), slug = "radio-" + tenant.slice(0, 5), clean = slug.replace("-", ""), password = "senha-da-radio-1", mainKey = randomBytes(32).toString("base64url"), station = randomUUID();
  await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenant},${slug},'Rádio')`;
  await db`INSERT INTO local_devices(tenant_id,device_key_hash,label,device_role,status) VALUES(${tenant},${hash(mainKey)},'P','primary_server','active')`;
  await db`INSERT INTO local_operator_accounts(tenant_id,user_subject,email,password_verifier,role) VALUES(${tenant},${owner},${"dono@" + clean + ".com"},${await hashOperatorPassword(password)},'owner')`;
  await db`INSERT INTO housemix_station_imports(tenant_id,source_owner_id,source_station_id,source_digest) VALUES(${tenant},${owner},${station},${"0".repeat(64)})`;
  await db`INSERT INTO housemix_music_imports(tenant_id,source_owner_id,source_station_id,source_digest,counts) VALUES(${tenant},${owner},${station},${"0".repeat(64)},'{}'::jsonb)`;
  await ensureTeam(db); await ensureTeam(db);
  // A station that had the short key gets a password once, and only once.
  await db`UPDATE housemix_team_access SET access_key='K7M4P2X9' WHERE tenant_id=${tenant} AND profile='player'`; await ensureTeam(db);
  const [{ access_key: born }] = await db`SELECT access_key FROM housemix_team_access WHERE tenant_id=${tenant} AND profile='player'`; assert.match(born, /^[A-Z][a-z]{3,}-\d{4}$/); await ensureTeam(db);
  assert.equal((await db`SELECT access_key FROM housemix_team_access WHERE tenant_id=${tenant} AND profile='player'`)[0].access_key, born);
  const tls = certificate(dir), app = express(); app.use(express.json());
  const auth = async (req, res, next) => { const key = /^Bearer (.+)$/.exec(req.get("authorization") ?? "")?.[1]; const [device] = key ? await db`SELECT id,tenant_id,label,device_role FROM local_devices WHERE device_key_hash=${hash(key)} AND status='active'` : []; if (!device) return res.status(401).json({ error: "invalid_device_credentials" }); req.device = device; next(); };
  const session = registerLocalOperatorRoutes(app, db, auth);
  registerTeamAccess(app, db, auth, session, { certificate: createHash("sha256").update(new X509Certificate(tls.cert).raw).digest("hex") });
  registerStationPeople(app, db, auth, session);
  app.get("/v1/me", auth, (req, res) => res.json({ device: req.device }));
  app.put("/v1/programs/commercial/:domain/:id", auth, (_req, res) => res.json({ saved: true }));
  const lan = createSnapshotLanServer({ tls, allows: () => true, handle: app, programs: true, music: true, enrollment: true }); closing.push(lan);
  lan.listen(0, "127.0.0.1"); await once(lan, "listening"); const port = lan.address().port;
  const main = app.listen(0, "127.0.0.1"); closing.push(main); await once(main, "listening");
  const call = async (path, { method = "GET", key = mainKey, token, body, base = main.address().port, headers = {} } = {}) => { const r = await fetch(`http://127.0.0.1:${base}${path}`, { method, headers: { ...(key ? { authorization: "Bearer " + key } : {}), "content-type": "application/json", ...(token ? { "x-housemix-operator-session": token } : {}), ...headers }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const boss = (await call("/v1/operators/login", { method: "POST", body: { email: "dono@" + clean + ".com", password } })).body.token;
  let team = (await call("/v1/team", { token: boss })).body;
  assert.deepEqual(team.profiles.map(p => p.profile), ["locutor", "recepcao", "producao", "comercial", "opec", "vmix", "player"]);
  const card = team.profiles.find(p => p.profile === "comercial"); assert.equal(card.email, `comercial.${clean}@housemix.net`); assert.match(card.password, /^[A-Z][a-z]{3,}-\d{4}$/);
  const join1 = (over = {}) => link.joinTeam({ email: card.email, password: card.password, label: "PC Comercial", port, find: async () => ["127.0.0.1"], addresses: [], ...over });
  await assert.rejects(join1({ password: card.password + "1" }), /team_refused/);
  await assert.rejects(join1({ email: `locutor.${clean}@housemix.net` }), /team_refused/, "the password of one function does not open another");
  const profile = await join1({ password: card.password.toUpperCase().replace("-", " ") });
  assert.equal(profile.tenant, tenant); assert.equal(profile.team, "comercial");
  // Someone in the middle shows another certificate: the proofs do not match and nothing is accepted on either side.
  const fake = certificate(dir), middle = createTls(fake, (req, res) => { let text = ""; req.on("data", d => { text += d; }); req.on("end", async () => { const { pinnedProgramFetch } = (await import("../../../../desktop/local-program-tls.cjs")).default; const r = await pinnedProgramFetch({ ca: tls.cert })(new URL(`https://127.0.0.1:${port}${req.url}`), { method: "POST", headers: { "content-type": "application/json" }, body: text }); res.writeHead(r.status).end(JSON.stringify(await r.json())); }); });
  closing.push(middle); middle.listen(0, "127.0.0.1"); await once(middle, "listening");
  await assert.rejects(join1({ port: middle.address().port }), /team_refused/);
  // Saved like any secondary, and tied to that account.
  const pairing = pairingModule.createWorkstationPairing({ filename: join(dir, "p.enc"), encryption: { encryptString: v => Buffer.from(v), decryptString: b => b.toString() } });
  await assert.rejects(pairing.adopt({ ...profile, team: "chefe" }), /invalid/);
  await pairing.adopt({ ...profile, address: "192.168.1.5" }).then(() => pairing.load()).then(saved => assert.equal(saved.team, "comercial"));
  const env = { ...pairingModule.workstationEnvironment({ ...profile, address: "127.0.0.1" }, {}) };
  const login = (email, key = profile.deviceKey) => call("/v1/operators/login", { method: "POST", key, body: { email, password } });
  assert.equal((await login("dono@" + clean + ".com")).body.error, "team_other_access"); assert.equal((await login(`opec.${clean}@housemix.net`)).body.error, "team_other_access");
  assert.equal((await call("/v1/operators/login", { method: "POST", key: profile.deviceKey, body: { email: card.email, password: "errada" } })).body.error, "invalid_credentials");
  const seller = (await login(card.email)).body.token, id = randomUUID(); assert.ok(seller); assert.ok(env.HOUSEMIX_PROGRAMS_DEVICE_KEY); assert.ok(apiModule);
  assert.deepEqual((await call("/v1/team/me", { key: profile.deviceKey, token: seller })).body.team, { profile: "comercial", modules: TEAM.comercial });
  assert.equal((await call(`/v1/programs/commercial/clients/${id}`, { method: "PUT", key: profile.deviceKey, token: seller, body: {} })).status, 200);
  assert.equal((await call(`/v1/programs/commercial/vmix-buttons/${id}`, { method: "PUT", key: profile.deviceKey, token: seller, body: {} })).status, 403);
  assert.equal((await call(`/v1/programs/commercial/vmix-buttons/${id}`, { method: "PUT", token: boss, body: {} })).status, 200);
  assert.equal((await call("/v1/team", { key: profile.deviceKey, token: seller })).status, 403);
  // The password of the function and the owner's open it; the one of another function does not.
  const typed = value => call("/v1/operators/login", { method: "POST", key: profile.deviceKey, body: { email: card.email, password: value } }).then(r => Boolean(r.body.token));
  assert.equal(await typed(card.password), true); assert.equal(await typed(card.password.toLowerCase().replace("-", "")), true); assert.equal(await typed(team.profiles[0].password), false);
  // A computer of the whole station: the owner's e-mail and password, without a code. Someone else's e-mail gets the same answer as a wrong password.
  const whole = await join1({ email: "dono@" + clean + ".com", password, label: "Produção" }); assert.equal(whole.team, undefined); await pairing.adopt({ ...whole, address: "192.168.1.5" });
  await assert.rejects(join1({ email: "dono@" + clean + ".com", password: "Senha-da-radio-1" }), /team_refused/); await assert.rejects(join1({ email: "ninguem@radio.com", password }), /team_refused/);
  assert.equal((await join1({ password, label: "Com a senha do dono" })).team, "comercial");
  // Who uses it.
  const at = (await login("dono@" + clean + ".com", whole.deviceKey)).body.token, people = (body, key = whole.deviceKey, token = at) => call("/v1/team/people", { method: body ? "POST" : "GET", key, token, body });
  let me = (await people()).body; assert.equal(me.mine.code, "S1"); assert.equal(me.mine.known, false); assert.equal(me.station, "Rádio");
  me = (await people({ op: "save", name: "  Juliana ", color: "#0a7d5a", place: "Produção" })).body; assert.equal(me.mine.person.name, "Juliana"); assert.equal(me.mine.place, "Produção"); assert.equal(me.mine.known, true);
  await people({ op: "save", name: "Tiago", color: "#b4235a", photo: "data:image/webp;base64,AAAA", place: "Produção" }); me = (await people({ op: "use", id: me.people[0].id })).body; assert.equal(me.mine.person.name, "Juliana"); assert.equal(me.people.length, 2);
  assert.equal((await people({ op: "save", name: "X", color: "red" })).status, 400); assert.equal((await people({ op: "save", name: "X", color: "#000000", photo: "https://x/y.png" })).status, 400);
  assert.equal((await people(null, profile.deviceKey, seller)).body.people.length, 0, "each access has its own people"); assert.equal((await people({ op: "use", id: me.people[0].id }, profile.deviceKey, seller)).status, 404);
  assert.equal((await people({ op: "later" }, profile.deviceKey, seller)).body.mine.known, true);
  const seenAll = (await call("/v1/team/computers", { token: boss })).body.computers; assert.deepEqual(seenAll.map(c => c.code), ["P", "E1", "S1", "E2"]);
  assert.equal((await people({ op: "asks", id: seenAll[0].id, asks: true }, mainKey, boss)).status, 200); assert.equal((await people({ op: "asks", id: seenAll[0].id, asks: false }, profile.deviceKey, seller)).status, 403);
  // The owner changes functions, changes the password and removes the computer.
  assert.equal((await call("/v1/team/comercial", { method: "PUT", token: boss, body: { modules: ["logos"] } })).status, 200);
  assert.deepEqual((await call("/v1/team/me", { key: profile.deviceKey, token: seller })).body.team.modules, ["logos"]);
  const other = (await call("/v1/team/comercial/password", { method: "POST", token: boss })).body.password; await assert.rejects(join1(), /team_refused/);
  assert.equal(await typed(other), true); assert.equal((await call("/v1/team/comercial/password", { method: "POST", token: boss, body: { password: "abc" } })).status, 400); assert.equal((await call("/v1/team/comercial/password", { method: "POST", token: boss, body: { password: "Vendas 2027" } })).status, 200); assert.equal(await typed("vendas2027"), true);
  assert.equal((await call("/v1/team/comercial/password", { method: "POST", key: profile.deviceKey, token: seller, body: { password: "Vendas 2028" } })).status, 403);
  team = (await call("/v1/team", { token: boss })).body; const computer = team.profiles.find(p => p.profile === "comercial").computers[0]; assert.equal(computer.label, "PC Comercial");
  assert.equal((await call(`/v1/team/devices/${computer.id}/remove`, { method: "POST", token: boss })).status, 200);
  assert.equal((await call("/v1/team/me", { key: profile.deviceKey, token: seller })).status, 401);
  // Many wrong keys: that access waits, with the right key too.
  for (let n = 0; n < 8; n++) await join1({ email: `opec.${clean}@housemix.net`, password: "AAAA-AAAA" }).catch(() => {});
  await assert.rejects(join1({ email: `opec.${clean}@housemix.net`, password: team.profiles.find(p => p.profile === "opec").password }), /team_locked/);
  // From outside: password, then the owner's authorization, then the same routes of the station.
  const online = createOnlineAccess(db, app); closing.push(online); online.listen(0, "127.0.0.1"); await once(online, "listening");
  const phone = randomBytes(32).toString("base64url"), base = online.address().port, headers = { origin: ONLINE_ORIGIN, "cf-connecting-ip": "1.2.3.4" };
  const enter = (over = {}, h = headers) => call("/v1/online/enter", { method: "POST", key: null, base, headers: h, body: { email: "dono@" + clean + ".com", password, device_key: phone, label: "Celular do dono", ...over } });
  assert.equal((await enter({}, { origin: "https://outro.com" })).status, 403);
  assert.equal((await enter({ password: "errada" })).status, 401);
  assert.deepEqual((await enter()).body, { state: "waiting", station: "Rádio" }); assert.equal((await enter()).body.state, "waiting");
  const state = () => call("/v1/online/state", { method: "POST", key: null, base, headers, body: { device_key: phone } }).then(r => r.body.state); assert.equal(await state(), "waiting");
  const outside = (path, options = {}) => call(path, { base, key: phone, headers, ...options });
  assert.equal((await outside("/v1/operators/login", { method: "POST", body: { email: "dono@" + clean + ".com", password } })).status, 401, "not before the authorization");
  team = (await call("/v1/team", { token: boss })).body; assert.equal(team.devices.length, 1); assert.equal(team.devices[0].waiting, true); assert.equal(team.online, null); assert.equal(team.devices[0].used, null);
  assert.equal((await call(`/v1/team/devices/${team.devices[0].id}/approve`, { method: "POST", token: boss })).status, 200);
  assert.equal((await enter()).body.state, "authorized"); assert.equal(await state(), "authorized");
  const far = (await outside("/v1/operators/login", { method: "POST", body: { email: "dono@" + clean + ".com", password } })).body.token; assert.ok(far);
  assert.equal((await outside(`/v1/programs/commercial/clients/${id}`, { method: "PUT", token: far, body: {} })).status, 200);
  assert.equal((await outside(`/v1/programs/commercial/vmix-buttons/${id}`, { method: "PUT", token: far, body: {} })).status, 200, "the vMix Control works from outside");
  assert.equal((await outside("/v1/team", { token: far })).status, 403, "accesses are managed inside the station");
  assert.equal((await outside("/v1/devices/station", { token: far })).status, 404);
  await outside("/v1/me"); await new Promise(done => setTimeout(done, 300)); assert.ok((await call("/v1/team", { token: boss })).body.devices[0].used, "the last use is kept");
  assert.equal((await outside("/v1/team/online", { method: "PUT", token: far, body: { enabled: true } })).status, 403);
  for (let n = 0; n < 12; n++) await enter({ password: "errada" });
  assert.equal((await enter()).status, 429); assert.equal((await call("/v1/operators/login", { method: "POST", body: { email: "dono@" + clean + ".com", password } })).status, 200, "nobody outside locks the station");
  // The password of the whole station: only with the current one.
  const change = body => call("/v1/team/radio/password", { method: "POST", token: boss, body }).then(r => r.status);
  assert.equal(await change({ password: "senha-nova-da-radio", current: "errada" }), 403); assert.equal(await change({ password: "curta", current: password }), 400); assert.equal(await change({ password: "senha-nova-da-radio", current: password }), 200);
  assert.equal((await call("/v1/operators/login", { method: "POST", body: { email: "dono@" + clean + ".com", password } })).status, 401); assert.equal((await join1({ email: "dono@" + clean + ".com", password: "senha-nova-da-radio" })).tenant, tenant);
});

test("journalism shares the site's store but only keeps its own records", async () => {
  const { teamMayKeep, teamMayWrite } = await import("../team-access.mjs");
  const path = "/v1/programs/commercial/station-content/0f8fad5b-d9cb-469f-a165-70867728950e";
  assert.equal(teamMayWrite(["noticias"], "PUT", path), true); assert.equal(teamMayWrite(["agenda"], "PUT", path), false);
  assert.equal(teamMayKeep(["noticias"], "news_pauta", "news_pauta"), true); assert.equal(teamMayKeep(["noticias"], "site_config"), false);
  // Deleting sends no kind: what is stored decides.
  assert.equal(teamMayKeep(["noticias"], undefined, "site_banners"), false); assert.equal(teamMayKeep(["site"], "site_config"), true); assert.equal(teamMayKeep(undefined, "site_config"), true);
});
