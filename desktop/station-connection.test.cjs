"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http");
const { createStationConnection } = require("./station-connection.cjs"), { createStationRemote } = require("./station-remote.cjs"), { createLocalProgramApi } = require("./local-program-api.cjs"), { createModuleStation } = require("./module-station.cjs");
const encryption = { isEncryptionAvailable: () => true, encryptString: text => Buffer.from("x" + text), decryptString: bytes => bytes.toString().slice(1) };
const tenant = "11111111-1111-4111-8111-111111111111", owner = "22222222-2222-4222-8222-222222222222", HOST = "hm-radio.nexobrasil.net";
const answer = (status, value) => ({ status, ok: status < 400, headers: new Headers({ "content-type": "application/json" }), json: async () => value });

function outside({ states = ["waiting", "authorized"], radios = [{ endereco: HOST }] } = {}) {
  const asked = [];
  const request = async (url, options = {}) => {
    const at = new URL(url), body = options.body ? JSON.parse(options.body) : null; asked.push([at.host + at.pathname + at.search, body, options.headers]);
    if (at.search === "?r=onde") return answer(200, { radios });
    if (at.pathname === "/v1/online/enter") return body.password === "certa" ? answer(200, { state: states.shift(), station: "Rádio" }) : answer(401, {});
    if (at.pathname === "/v1/online/state") return answer(200, { state: states.shift() ?? "waiting" });
    if (at.pathname === "/v1/operators/login") return answer(200, { token: "t", resume: "volta" });
    if (at.pathname === "/v1/team/link") return answer(200, { tenant, sourceOwner: owner, slug: "radio", team: "vmix", certificate: null, port: 8787 });
    return answer(404, {});
  };
  return { asked, remote: createStationRemote({ env: {}, request, wait: async () => {} }) };
}
const folder = t => { const root = fs.mkdtempSync(path.join(os.tmpdir(), "lig-")); t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root; };

test("first time outside: asks, waits for the owner, opens and is remembered", async t => {
  const directory = folder(t), news = [], { asked, remote } = outside(), make = () => createStationConnection({ directory, encryption, label: "PC (vMix Control)", profiles: ["vmix"], stationEmail: true, remote, notify: value => news.push(value), join: async () => { throw new Error("team_not_found"); } });
  const connection = make(); await connection.load();
  assert.equal(await connection.join({ email: "vmix.radio@housemix.net", password: "certa", key: "K7M4-P2X9" }), "internet");
  assert.deepEqual(news[0], { waiting: { station: "Rádio" } }); assert.equal(connection.profile.online, HOST); assert.equal(connection.remembered().resume, "volta");
  const site = asked.find(([url]) => url.includes("r=onde")); assert.ok(!JSON.stringify(site).includes("certa"), "the password never goes to the site");
  assert.ok(!fs.readFileSync(path.join(directory, "workstation-pairing.enc"), "utf8").includes("certa"));
  const again = make(); await again.load(); assert.equal(again.profile.slug, "radio"); assert.equal(again.remembered().email, "vmix.radio@housemix.net"); await again.remove(); assert.equal(again.profile, null); assert.equal(again.remembered(), null);
});
test("outside: wrong password, refused, unknown station and another function", async t => {
  const make = options => createStationConnection({ directory: folder(t), encryption, label: "PC", profiles: ["vmix"], stationEmail: true, remote: outside(options).remote, join: async () => { throw new Error("team_not_found"); } });
  await assert.rejects(make().join({ email: "dono@radio.com", password: "x" }), /invalid_credentials/); await assert.rejects(make({ states: ["waiting", "refused"] }).join({ email: "dono@radio.com", password: "certa" }), /remote_refused/);
  await assert.rejects(make({ radios: [] }).join({ email: "dono@radio.com", password: "certa" }), /remote_not_found/); await assert.rejects(make({ radios: [] }).join({ email: "vmix.radio@housemix.net", password: "certa", key: "K7M4-P2X9" }), /team_not_found/);
  await assert.rejects(make().join({ email: "locutor.radio@housemix.net", password: "certa" }), /team_email/); await assert.rejects(make({ radios: [{ endereco: "evil.com" }] }).join({ email: "dono@radio.com", password: "certa" }), /remote_not_found/);
  const wrong = make({ states: ["waiting"] }), going = wrong.join({ email: "dono@radio.com", password: "certa" }); wrong.cancel(); await assert.rejects(going, /remote_cancelled/);
});
test("the same requests go by the internet when the station is not in this network", async t => {
  const seen = []; let down = false;
  const server = http.createServer((req, res) => { seen.push([req.method, req.url, req.headers.origin]); if (down) { res.writeHead(530, { "content-type": "text/html" }); res.end("<h1>error</h1>"); return; } res.setHeader("content-type", "application/json"); res.end(JSON.stringify(req.url === "/v1/programs" ? { cursor: "1", programs: [] } : {})); });
  await new Promise(done => server.listen(0, "127.0.0.1", done)); t.after(() => { server.closeAllConnections(); server.close(); });
  const routes = [], api = createLocalProgramApi({ HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true", HOUSEMIX_PROGRAMS_DEVICE_KEY: "k".repeat(43), HOUSEMIX_PROGRAMS_OWNER_ID: tenant, HOUSEMIX_PROGRAMS_LAN_APPROVED: "true" }, fetch, "programs", { base: () => new URL(`http://127.0.0.1:${server.address().port}/`), origin: "https://housemix.nexobrasil.net", onRoute: route => routes.push(route) });
  assert.equal((await api.read("t")).cursor, "1"); assert.deepEqual(seen[0], ["GET", "/v1/programs", "https://housemix.nexobrasil.net"]); assert.equal(routes.at(-1), "internet"); assert.equal(api.outside, true);
  await api.vmixCommand("t", { base: "http://192.168.0.5:8088", paths: ["/api/?Function=Cut"] }); down = true; const before = seen.length;
  await assert.rejects(api.vmixCommand("t", { base: "http://192.168.0.5:8088", paths: ["/api/?Function=Cut"] }), /local_station_not_discovered/); assert.equal(seen.length, before + 1, "a command is never sent twice");
});
test("the session of the module is renewed by itself; a removed computer closes", async () => {
  let token = 0, gone = false; const sent = [], api = { owner: tenant, session: async () => { if (gone) throw new Error("invalid_device_credentials"); return { token: "t" + ++token, resume: "r", user: { email: "a@b", role: "operator" } }; }, binding: async () => ({ sourceOwner: owner, slug: "radio", name: "Rádio" }), logout: async () => {}, team: async () => ({}), commercialList: async used => { if (gone) throw new Error("invalid_device_credentials"); if (used === "t1") throw new Error("invalid_local_session"); return { rows: [used] }; }, head: async () => ({ cursor: "1" }), read: async () => ({ cursor: "1" }) };
  let kept = { resume: "r", email: "a@b" }; const connection = { api: () => api, profile: { sourceOwner: owner, slug: "radio", tenant }, remembered: () => kept, remember: value => { kept = value; }, forget: () => { kept = null; }, learn: async () => {}, route: "internet" };
  const station = createModuleStation({ connection, send: (channel, value) => sent.push([channel, value]), setTimer: () => ({ unref() {} }), clearTimer: () => {} });
  await station.access("resume"); assert.deepEqual(await station.programs("commercial-list", "clients"), { rows: ["t2"] }); await assert.rejects(station.programs("constructor"), /not_available_here/); await assert.rejects(station.programs("operator-revoke"), /not_available_here/);
  gone = true; await assert.rejects(station.programs("commercial-list", "clients")); assert.deepEqual(sent.at(-1), ["modulo:ended", { removed: true }]); assert.equal(kept, null);
});
