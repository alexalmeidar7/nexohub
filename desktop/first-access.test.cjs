"use strict";
const assert = require("node:assert/strict"), test = require("node:test");
const { createFirstAccess, createNexoAccess } = require("./first-access.cjs");
const owner = "11111111-1111-4111-8111-111111111111", station = "22222222-2222-4222-8222-222222222222", who = { email: "Contato@nova.com.br", password: "Antena-Pandeiro-1673" };
function make({ lan = "team_not_found", site = [{ state: "ok", owner, station, name: "Nova FM" }], replace = true } = {}) {
  const did = [], answers = [...site];
  const access = createFirstAccess({ label: () => "PC", device: () => ({ deviceId: "d", deviceName: "PC" }), confirmReplace: async () => replace, relaunch: kind => did.push("relaunch " + kind), remember: value => did.push("remember " + value.resume),
    site: { check: async value => { did.push("site" + (value.reserve ? " reserve" : "")); return answers.length > 1 ? answers.shift() : answers[0]; }, finish: async () => { did.push("finish"); return true; } },
    join: async () => { if (lan) throw new Error(lan); return { tenant: "t" }; }, adopt: async () => did.push("adopt"),
    open: async () => ({ token: "k", resume: "volta", api: { team: async (_t, value) => value.op === "computers" ? { computers: [{ code: "P" }] } : { station: "Nova FM", mine: { code: "S1" }, people: [] }, logout: async () => {} } }),
    principal: { disks: async () => ({ disks: [{ drive: "D:" }], drive: "D:" }), choose: async (_o, drive) => did.push("choose " + drive), create: async value => did.push("create " + value.name + value.password.length), progress: async () => ({ phase: "prepare" }), network: async () => { throw new Error("station_link_network_public"); } } });
  return { access, did };
}
test("the principal answered: secondary, without asking Nexo's site", async () => {
  const { access, did } = make({ lan: null }), found = await access.handle("enter", who);
  assert.equal(found.kind, "secondary"); assert.equal(found.station, "Nova FM"); assert.equal(found.computers.length, 1);
  await access.handle("person", { do: "save", name: "Ju" }); await access.handle("finish"); assert.deepEqual(did, ["adopt", "remember volta", "relaunch secondary"]);
});
test("no principal: the first computer of the station, prepared once and only after the yes", async () => {
  const { access, did } = make(), found = await access.handle("enter", who); assert.equal(found.kind, "principal"); assert.equal(found.drive, "D:"); assert.deepEqual(did, ["site"]);
  await assert.rejects(access.handle("finish"), /access_order/); assert.deepEqual(await access.handle("prepare", { drive: "D:" }), { ready: true, network: false });
  await access.handle("finish"); assert.deepEqual(did, ["site", "choose D:", "site reserve", "create Nova FM20", "finish", "relaunch principal"]);
});
test("what stops the entrance", async () => {
  assert.deepEqual(await make({ site: [{ state: "taken", computer: "PC-A" }] }).access.handle("enter", who), { kind: "missing", computer: "PC-A" });
  assert.equal((await make({ site: [{ state: "ok", owner, station, name: "X", exists: true }] }).access.handle("enter", who)).kind, "missing");
  for (const [setup, value, text] of [[{ site: [{ state: "offline" }] }, who, /access_offline/], [{ site: [{ state: "unknown" }] }, who, /access_unknown/], [{ lan: "team_refused", site: [{ state: "unknown" }] }, who, /team_refused/], [{}, { email: "recepcao.nova@housemix.net", password: "x" }, /access_no_principal/], [{ lan: "team_locked" }, who, /team_locked/], [{}, { email: "x", password: "" }, /access_typed/]])
    await assert.rejects(make(setup).access.handle("enter", value), text);
  const { access } = make({ site: [{ state: "ok", owner, station, name: "Nova" }, { state: "taken", computer: "PC-B" }] }); await access.handle("enter", who); await assert.rejects(access.handle("prepare", {}), /access_taken/);
  assert.equal((await make({ lan: null, replace: false }).access.handle("enter", who)).kind, "cancelled");
});
test("the answers of the site", async () => {
  const say = (status, body) => createNexoAccess({ request: async () => new Response(JSON.stringify(body), { status }) }).check({ ...who, computer: "d" });
  assert.deepEqual(await say(200, { radio: "Nova", dono: owner, estacao: station, existe: false }), { state: "ok", owner, station, name: "Nova", exists: false });
  assert.equal((await say(200, { radio: "Nova", dono: "x", estacao: station })).state, "unknown"); assert.equal((await say(409, { computador: "PC" })).state, "taken"); assert.equal((await say(401, {})).state, "unknown"); assert.equal((await say(502, {})).state, "offline");
  assert.equal((await createNexoAccess({ request: async () => { throw new Error("x"); } }).check(who)).state, "offline");
});
