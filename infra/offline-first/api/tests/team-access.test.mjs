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
  assert.equal(link.isTeamKey("k7m4-p2x9"), true); assert.equal(link.isTeamKey("K7M4-P2X0"), false); assert.equal(link.isTeamEmail("dono@radio.com"), false);
});

test("short key, one account per computer and authorization from outside", { skip: !local, timeout: 90_000 }, async t => {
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
  const tls = certificate(dir), app = express(); app.use(express.json());
  const auth = async (req, res, next) => { const key = /^Bearer (.+)$/.exec(req.get("authorization") ?? "")?.[1]; const [device] = key ? await db`SELECT id,tenant_id,label,device_role FROM local_devices WHERE device_key_hash=${hash(key)} AND status='active'` : []; if (!device) return res.status(401).json({ error: "invalid_device_credentials" }); req.device = device; next(); };
  const session = registerLocalOperatorRoutes(app, db, auth);
  registerTeamAccess(app, db, auth, session, { certificate: createHash("sha256").update(new X509Certificate(tls.cert).raw).digest("hex") });
  app.get("/v1/me", auth, (req, res) => res.json({ device: req.device }));
  app.put("/v1/programs/commercial/:domain/:id", auth, (_req, res) => res.json({ saved: true }));
  const lan = createSnapshotLanServer({ tls, allows: () => true, handle: app, programs: true, music: true, enrollment: true }); closing.push(lan);
  lan.listen(0, "127.0.0.1"); await once(lan, "listening"); const port = lan.address().port;
  const main = app.listen(0, "127.0.0.1"); closing.push(main); await once(main, "listening");
  const call = async (path, { method = "GET", key = mainKey, token, body, base = main.address().port, headers = {} } = {}) => { const r = await fetch(`http://127.0.0.1:${base}${path}`, { method, headers: { ...(key ? { authorization: "Bearer " + key } : {}), "content-type": "application/json", ...(token ? { "x-housemix-operator-session": token } : {}), ...headers }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const boss = (await call("/v1/operators/login", { method: "POST", body: { email: "dono@" + clean + ".com", password } })).body.token;
  let team = (await call("/v1/team", { token: boss })).body;
  assert.deepEqual(team.profiles.map(p => p.profile), ["locutor", "recepcao", "producao", "comercial", "opec", "vmix", "player"]);
  const card = team.profiles.find(p => p.profile === "comercial"); assert.equal(card.email, `comercial.${clean}@housemix.net`); assert.match(card.key, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  const join1 = (over = {}) => link.joinTeam({ email: card.email, key: card.key, label: "PC Comercial", port, find: async () => ["127.0.0.1"], addresses: [], ...over });
  const wrong = card.key.startsWith("A") ? "B" + card.key.slice(1) : "A" + card.key.slice(1);
  await assert.rejects(join1({ key: wrong }), /team_refused/);
  await assert.rejects(join1({ email: `locutor.${clean}@housemix.net` }), /team_refused/, "the key of one function does not open another");
  const profile = await join1({ key: card.key.toLowerCase().replace("-", " ") });
  assert.equal(profile.tenant, tenant); assert.equal(profile.team, "comercial");
  // Someone in the middle shows another certificate: the proofs do not match and nothing is accepted on either side.
  const fake = certificate(dir), middle = createTls(fake, (req, res) => { let text = ""; req.on("data", d => { text += d; }); req.on("end", async () => { const { pinnedProgramFetch } = (await import("../../../../desktop/local-program-tls.cjs")).default; const r = await pinnedProgramFetch({ ca: tls.cert })(new URL(`https://127.0.0.1:${port}${req.url}`), { method: "POST", headers: { "content-type": "application/json" }, body: text }); res.writeHead(r.status).end(JSON.stringify(await r.json())); }); });
  closing.push(middle); middle.listen(0, "127.0.0.1"); await once(middle, "listening");
  await assert.rejects(join1({ port: middle.address().port }), /team_refused/);
  // Saved like any secondary, and tied to that account.
  const pairing = pairingModule.createWorkstationPairing({ filename: join(dir, "p.enc"), encryption: { encryptString: v => Buffer.from(v), decryptString: b => b.toString() } });
  await assert.rejects(pairing.adopt({ ...profile, team: undefined }), /invalid/);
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
  // The owner changes functions, changes the key and removes the computer.
  assert.equal((await call("/v1/team/comercial", { method: "PUT", token: boss, body: { modules: ["logos"] } })).status, 200);
  assert.deepEqual((await call("/v1/team/me", { key: profile.deviceKey, token: seller })).body.team.modules, ["logos"]);
  await call("/v1/team/comercial/key", { method: "POST", token: boss }); await assert.rejects(join1(), /team_refused/);
  team = (await call("/v1/team", { token: boss })).body; const computer = team.profiles.find(p => p.profile === "comercial").computers[0]; assert.equal(computer.label, "PC Comercial");
  assert.equal((await call(`/v1/team/devices/${computer.id}/remove`, { method: "POST", token: boss })).status, 200);
  assert.equal((await call("/v1/team/me", { key: profile.deviceKey, token: seller })).status, 401);
  // Many wrong keys: that access waits, with the right key too.
  for (let n = 0; n < 8; n++) await join1({ email: `opec.${clean}@housemix.net`, key: "AAAA-AAAA" }).catch(() => {});
  await assert.rejects(join1({ email: `opec.${clean}@housemix.net`, key: team.profiles.find(p => p.profile === "opec").key }), /team_locked/);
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
});

test("journalism shares the site's store but only keeps its own records", async () => {
  const { teamMayKeep, teamMayWrite } = await import("../team-access.mjs");
  const path = "/v1/programs/commercial/station-content/0f8fad5b-d9cb-469f-a165-70867728950e";
  assert.equal(teamMayWrite(["noticias"], "PUT", path), true); assert.equal(teamMayWrite(["agenda"], "PUT", path), false);
  assert.equal(teamMayKeep(["noticias"], "news_pauta", "news_pauta"), true); assert.equal(teamMayKeep(["noticias"], "site_config"), false);
  // Deleting sends no kind: what is stored decides.
  assert.equal(teamMayKeep(["noticias"], undefined, "site_banners"), false); assert.equal(teamMayKeep(["site"], "site_config"), true); assert.equal(teamMayKeep(undefined, "site_config"), true);
});
