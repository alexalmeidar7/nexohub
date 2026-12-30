"use strict";
// First access of a House Mix: e-mail and password, and the House Mix finds out by itself what this computer is.
// 1. The principal answers in the station's network: this computer is a secondary of it (team-link.cjs).
// 2. No principal and Nexo's site knows this access: it is the station's first computer, the principal.
// The password goes to Nexo's site only in this first time; after it, everything is inside the station.
const SITE = "https://housemix.nexobrasil.net";
const uuid = value => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value ?? "");
const plain = value => typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 120) : "";

function createNexoAccess({ site = SITE, request = fetch } = {}) {
  /** null: the site did not answer. */
  async function post(body) {
    let response;
    try { response = await request(site + "/nexo-master/index.php?r=acesso", { method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000), headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); }
    catch { return null; }
    const value = await response.json().catch(() => null);
    return value && typeof value === "object" ? { status: response.status, ...value } : null;
  }
  return {
    async check({ email, password, computer, reserve }) {
      const answer = await post({ acao: reserve ? "reservar" : "entrar", email, senha: password, computador: computer, ...(reserve ? { nome: reserve } : {}) });
      if (!answer || answer.status >= 500) return { state: "offline" };
      if (answer.status === 429) return { state: "many" };
      if (answer.status === 409) return { state: "taken", computer: plain(answer.computador) };
      if (answer.status !== 200 || !uuid(answer.dono) || !uuid(answer.estacao) || !plain(answer.radio)) return { state: "unknown" };
      return { state: "ok", owner: answer.dono, station: answer.estacao, name: plain(answer.radio), exists: answer.existe === true };
    },
    /** This computer is the principal now: the password of the message stops working in the site. */
    async finish({ email, password, computer, name }) { const answer = await post({ acao: "pronto", email, senha: password, computador: computer, nome: name }); return answer?.status === 200; },
  };
}

function createFirstAccess({ site, join, open, adopt, principal, device, label, confirmReplace = async () => true, relaunch, remember, log = () => {} }) {
  let first = null, busy = false;
  const reason = error => String(error?.code ?? error?.message ?? "unknown").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 60);
  async function enter({ email: raw, password }) {
    const email = String(raw ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== "string" || !password || password.length > 256) throw new Error("access_typed");
    let problem = null, profile = null;
    try { profile = await join({ email, password, label: label() }); } catch (error) { problem = error.message; log("first access: station network " + reason(error)); }
    if (profile) {
      if (!await confirmReplace()) return { kind: "cancelled" };
      await adopt(profile);
      const session = await open(profile, { email, password });
      first = { kind: "secondary", ...session, email };
      return { kind: "secondary", ...await about() };
    }
    if (["team_locked", "team_station_not_ready", "team_old_principal", "team_station_unproved"].includes(problem)) throw new Error(problem);
    // Each function of a team only exists inside its station.
    if (/@housemix\.net$/.test(email)) throw new Error(problem === "team_refused" ? "team_refused" : "access_no_principal");
    const known = await site.check({ email, password, computer: device().deviceId });
    // A station that already had its House Mix before this access: its principal exists and did not answer.
    if (known.state === "ok" && known.exists) return { kind: "missing", computer: "" };
    if (known.state === "ok") { first = { kind: "principal", email, password, ...known }; return { kind: "principal", station: known.name, ...await principal.disks(known.owner) }; }
    if (known.state === "taken") { first = null; return { kind: "missing", computer: known.computer }; }
    if (known.state === "many") throw new Error("access_many");
    if (problem === "team_refused") throw new Error("team_refused");
    throw new Error(known.state === "offline" ? "access_offline" : "access_unknown");
  }
  async function about() {
    const [people, list] = await Promise.all([first.api.team(first.token, { op: "people" }), first.api.team(first.token, { op: "computers" })]);
    return { ...people, computers: list.computers };
  }
  async function prepare({ drive }) {
    if (first?.kind !== "principal") throw new Error("access_order");
    if (drive) await principal.choose(first.owner, String(drive));
    const { owner, station, name, email, password } = first, computer = device().deviceId;
    // Asked again right before: another computer may have become the principal meanwhile.
    const known = await site.check({ email, password, computer, reserve: device().deviceName });
    if (known.state !== "ok") throw new Error(known.state === "taken" ? "access_taken" : known.state === "offline" ? "access_offline" : "access_unknown");
    await principal.create({ owner, station, name, email, password });
    if (!await site.finish({ email, password, computer, name: device().deviceName })) log("first access: the site was not told; it is asked again next time");
    // The other computers find this one by the network. It can also be opened later, in the settings.
    const network = await principal.network().then(() => true, error => { log("first access: network " + reason(error)); return false; });
    first = { ...first, password: "", done: true };
    return { ready: true, network };
  }
  return {
    get busy() { return busy; },
    async handle(op, value = {}) {
      if (op === "progress") return first?.kind === "principal" ? principal.progress(first.owner) : null;
      if (busy) throw new Error("access_busy");
      busy = true;
      try {
        if (op === "enter") return await enter(value);
        if (op === "prepare") return await prepare(value);
        if (op === "person" && first?.kind === "secondary") { await first.api.team(first.token, { ...value, op: "person" }); return await about(); }
        if (op === "about" && first?.kind === "secondary") return await about();
        if (op === "finish" && (first?.kind === "secondary" || first?.done)) {
          if (first.kind === "secondary") { remember({ resume: first.resume, email: first.email }); void first.api.logout(first.token).catch(() => {}); }
          relaunch(first.kind); return { relaunching: true };
        }
        throw new Error("access_order");
      } catch (error) { log(`first access: ${op} ${reason(error)}`); throw error; }
      finally { busy = false; }
    },
  };
}
module.exports = { createNexoAccess, createFirstAccess, SITE };
