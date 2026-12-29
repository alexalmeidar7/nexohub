"use strict";
// The Locutor, the vMix Control and the Player outside the station: how they find its address on the internet, ask to
// enter and keep both ways (the station's network and the internet). The password goes straight to the station; Nexo's
// site only says which station an e-mail belongs to.
const { randomBytes } = require("node:crypto");
const SITE = "https://housemix.nexobrasil.net", HOST = /^hm-[a-z0-9-]{1,60}\.nexobrasil\.net$/;
const testing = env => env.HOUSEMIX_REMOTE_TEST_SITE && !env.HOUSEMIX_PACKAGED ? env.HOUSEMIX_REMOTE_TEST_SITE : null;

function createStationRemote({ env = process.env, request = fetch, wait = ms => new Promise(done => setTimeout(done, ms)) } = {}) {
  const site = testing(env) || SITE;
  const valid = host => typeof host === "string" && (testing(env) ? /^[a-z0-9.:-]+$/ : HOST).test(host);
  const base = host => valid(host) ? new URL(testing(env) ? env.HOUSEMIX_REMOTE_TEST_STATION || "http://" + host + "/" : "https://" + host + "/") : null;
  async function post(url, body, timeout = 20_000) {
    let response;
    try { response = await request(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(timeout), headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify(body) }); }
    catch { return { status: 0, value: null }; }
    return { status: response.status, value: await response.json().catch(() => null) };
  }
  /** Addresses of the stations with this e-mail. null: the site did not answer. */
  async function find(email) {
    const { status, value } = await post(site + "/nexo-master/index.php?r=onde", { email: String(email).trim() });
    if (status === 429) throw new Error("remote_many");
    return status === 200 && Array.isArray(value?.radios) ? value.radios.map(radio => radio?.endereco).filter(valid) : null;
  }
  /** Asks to enter from outside. The owner authorizes this computer once, in the principal. */
  async function enter({ email, password, label, host, onWaiting = () => {}, cancelled = () => false }) {
    const hosts = host ? [host] : await find(email);
    if (!hosts) throw new Error("remote_offline");
    if (!hosts.length) throw new Error("remote_not_found");
    const deviceKey = randomBytes(32).toString("base64url"), at = base(hosts[0]);
    const first = await post(new URL("/v1/online/enter", at), { email, password, device_key: deviceKey, label });
    if (first.status === 401) throw new Error("invalid_credentials");
    if (first.status === 429) throw new Error("remote_many");
    let state = first.value?.state;
    if (!state) throw new Error("remote_unreachable");
    if (state === "waiting") onWaiting({ station: String(first.value.station ?? "") });
    while (state === "waiting") {
      await wait(4000);
      if (cancelled()) throw new Error("remote_cancelled");
      state = (await post(new URL("/v1/online/state", at), { device_key: deviceKey }, 10_000)).value?.state ?? "waiting";
    }
    if (state !== "authorized") throw new Error("remote_refused");
    return { host: hosts[0], deviceKey };
  }
  /** The link of a computer authorized from outside: with it the same computer also works in the station's network. */
  async function link({ host, deviceKey }, session) {
    const response = await request(new URL("/v1/team/link", base(host)), { redirect: "error", signal: AbortSignal.timeout(20_000), headers: { origin: SITE, authorization: "Bearer " + deviceKey, "x-housemix-operator-session": session } });
    if (!response.ok) throw new Error("remote_unreachable");
    const value = await response.json();
    return { status: "paired", deviceKey, tenant: value.tenant, sourceOwner: value.sourceOwner, slug: value.slug, ...(value.team ? { team: value.team } : {}),
      ...(value.certificate ? { certificate: value.certificate, port: value.port } : { port: 8787 }), online: host };
  }
  async function login({ host, deviceKey }, { email, password }) {
    const response = await request(new URL("/v1/operators/login", base(host)), { method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: { "content-type": "application/json", origin: SITE, authorization: "Bearer " + deviceKey }, body: JSON.stringify({ email, password, remember: true }) }).catch(() => null);
    const value = await response?.json().catch(() => null);
    if (typeof value?.token !== "string") throw new Error(value?.error || "remote_unreachable");
    return value;
  }
  return { valid, base, find, enter, link, login, origin: SITE };
}
module.exports = { createStationRemote };
