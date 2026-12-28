// The switch of the House Mix Online: the site answers with the station's own tunnel, the program runs, falls and comes back.
import assert from "node:assert/strict";
import test from "node:test";
import postgres from "postgres";
import { EventEmitter } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { applySchemaUpgrades } from "../schema-upgrades.mjs";
import { createOnlineStation } from "../online-tunnel.mjs";
import { publicAddress, registerFeedRoute } from "../feed-route.mjs";
import { teamMayWrite, TEAM } from "../team-access.mjs";
const url = process.env.DATABASE_URL, local = url && ["127.0.0.1", "localhost"].includes(new URL(url).hostname) && new URL(url).pathname.endsWith("_test");
const wait = ms => new Promise(done => setTimeout(done, ms));
async function until(check, ms = 5000) { const end = Date.now() + ms; for (;;) { if (await check()) return; if (Date.now() > end) assert.fail("not in time"); await wait(20); } }

test("the station only opens public pages for who is outside", async () => {
  const find = async host => host === "interno.com" ? [{ address: "192.168.0.10" }] : host === "misto.com" ? [{ address: "200.1.1.1" }, { address: "::1" }] : [{ address: "200.1.1.1" }];
  assert.equal(await publicAddress("https://g1.globo.com/x", find), true);
  for (const bad of ["http://192.168.0.1/", "http://localhost:8787/", "http://interno.com/", "https://misto.com/", "file:///c:/x", "http://[::1]/"]) assert.equal(await publicAddress(bad, find), false, bad);
  let route; registerFeedRoute({ post: (...all) => { route = all.at(-1); } }, null, async () => ({}), { feed: { rss: async () => ({ ok: true, titles: ["a"] }), image: async () => ({ ok: true, mime: "image/png", bytes: new Uint8Array([1, 2]) }) } });
  const ask = body => new Promise(done => { const res = { code: 200, set() {}, status(c) { this.code = c; return this; }, json(v) { done([this.code, v]); } }; route({ body }, res); });
  assert.deepEqual(await ask({ kind: "rss", value: "x" }), [200, { ok: true, titles: ["a"] }]); assert.equal((await ask({ kind: "image" }))[1].bytes, "AQI="); assert.equal((await ask({ kind: "article" }))[0], 400); assert.equal((await ask({ kind: "constructor" }))[0], 400);
  assert.equal(teamMayWrite(TEAM.producao, "POST", "/v1/programs/feed"), true); assert.equal(teamMayWrite(TEAM.opec, "POST", "/v1/programs/feed"), false);
});

test("on, off, falls and returns; the key of the tunnel is never written", { skip: !local, timeout: 30_000 }, async t => {
  const db = postgres(url, { max: 4, onnotice() {} }); await applySchemaUpgrades(db);
  const tenant = randomUUID(), owner = randomUUID(), station = randomUUID(), KEY = "eyJ" + "a".repeat(80), asked = [], runs = [], errors = [];
  await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenant},${"on-" + tenant.slice(0, 6)},'Rádio')`;
  await db`INSERT INTO local_operator_accounts(tenant_id,user_subject,email,password_verifier,role) VALUES(${tenant},${owner},'dono@radio.com','x','owner')`;
  await db`INSERT INTO housemix_music_imports(tenant_id,source_owner_id,source_station_id,source_digest,counts) VALUES(${tenant},${owner},${station},${"0".repeat(64)},'{}'::jsonb)`;
  let site = () => [503, { erro: "tunel_sem_chave" }];
  const make = extra => createOnlineStation(db, (_q, r) => r.end(), { exe: process.execPath, port: 0, retry: 60, quick: 30, settle: 200, onError: e => errors.push(e),
    request: async (address, options) => { asked.push([address, JSON.parse(options.body), options.headers]); const [status, value] = site(); if (!status) throw Error("sem rede"); return { status, json: async () => value }; },
    spawn: (exe, args, options) => { const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), killed: false, kill() { this.killed = true; } }); runs.push({ args, options, child }); return child; }, ...extra });
  const online = make(); t.after(async () => { await online.stop(); await db.end(); });
  await online.start(); assert.deepEqual(await online.status(tenant), { enabled: false, state: "off", reason: null, host: null }); assert.equal(asked.length, 0, "off: nothing leaves the station");
  await online.set(tenant, true); await until(async () => (await online.status(tenant)).reason === "site_key"); assert.equal(runs.length, 0);
  assert.deepEqual(asked[0][1].emails, [createHash("sha256").update("dono@radio.com").digest("hex")]); assert.ok(!JSON.stringify(asked[0]).includes("dono@"));
  site = () => [0]; await until(async () => (await online.status(tenant)).reason === "offline"); site = () => [403, {}]; await until(async () => (await online.status(tenant)).reason === "station");
  site = () => [200, { chave: "curta", endereco: "hm-x.nexobrasil.net" }]; await until(async () => (await online.status(tenant)).reason === "site");
  site = () => [200, { chave: KEY, endereco: "hm-x.nexobrasil.net" }]; await until(() => runs.length === 1);
  assert.equal(runs[0].options.env.TUNNEL_TOKEN, KEY); assert.ok(!runs[0].args.join(" ").includes(KEY), "the key is not in the command line");
  runs[0].child.stderr.emit("data", "INF Registered tunnel conn"); runs[0].child.stderr.emit("data", "ection connIndex=0"); assert.deepEqual(await online.status(tenant), { enabled: true, state: "on", reason: null, host: "hm-x.nexobrasil.net" });
  runs[0].child.emit("exit", 1); await until(() => runs.length === 2); assert.equal((await online.status(tenant)).reason, "closed");
  await until(async () => (await online.status(tenant)).reason === "network"); runs[1].child.stderr.emit("data", "Registered tunnel connection"); assert.equal((await online.status(tenant)).state, "on");
  // Another start of the program finds it on.
  const again = make(); await again.start(); await until(() => runs.length === 3); await again.stop(); assert.equal(runs[2].child.killed, true);
  assert.equal((await online.set(tenant, false)).enabled, false); assert.equal(runs[1].child.killed, true); runs[1].child.emit("exit", 0); await wait(150); assert.equal(runs.length, 3, "off stays off");
  assert.ok(!JSON.stringify(await db`SELECT * FROM housemix_local_music_master WHERE tenant_id=${tenant}`).includes(KEY)); assert.ok(!errors.join().includes(KEY));
});
