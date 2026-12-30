"use strict";
// What the screens of the separate programs ask from the station (same operations of the House Mix Desktop), with one
// session renewed by itself and the changes of the station checked every few seconds.
const ended = error => /^(?:invalid_local_session|local_session_closed)$/.test(error?.message ?? "");
const removed = error => error?.message === "invalid_device_credentials";

function createModuleStation({ connection, send, setTimer = setTimeout, clearTimer = clearTimeout, every = far => far ? 4000 : 2000 }) {
  let token = null, email = null, signing = null, timers = [], station = null, lastSong = null, generation = 0;
  const songs = () => connection.api("music"), main = () => connection.api();
  const media = new Map(); let mediaBytes = 0;
  const stop = () => { generation++; for (const item of timers) { item.stopped = true; clearTimer(item.timer); } timers = []; media.clear(); mediaBytes = 0; lastSong = null; };
  async function open(credentials) {
    const api = main(), logged = await api.session({ ...credentials, remember: true });
    if (typeof logged?.token !== "string") throw new Error("invalid_local_session");
    try {
      const binding = await api.binding(logged.token), { profile } = connection;
      if (binding?.sourceOwner !== profile.sourceOwner || binding.slug !== profile.slug) throw new Error("local_station_mismatch");
      station = { owner: api.owner, sourceOwner: binding.sourceOwner, slug: binding.slug, name: binding.name ?? "" };
    } catch (error) { void api.logout(logged.token).catch(() => {}); throw error; }
    token = logged.token; email = logged.user?.email ?? credentials.email ?? connection.remembered()?.email ?? null;
    connection.remember({ resume: logged.resume ?? credentials.resume, email });
    void connection.learn(api, token);
    return { ...station, email, role: logged.user?.role };
  }
  const resume = () => signing ??= (async () => {
    const kept = connection.remembered();
    if (!kept) throw new Error("invalid_local_session");
    try { return await open({ resume: kept.resume }); }
    catch (error) { if (ended(error) || removed(error)) { connection.forget(); token = null; send("modulo:ended", { removed: removed(error) }); } throw error; }
  })().finally(() => { signing = null; });
  async function run(work) {
    if (!token) await resume();
    const used = token;
    try { return await work(used); }
    catch (error) {
      if (removed(error)) { stop(); token = null; connection.forget(); send("modulo:ended", { removed: true }); throw error; }
      if (!ended(error)) throw error;
      if (token === used) token = null;
      if (!token) await resume();
      return work(token);
    }
  }
  function watch(channel, ask, changed) {
    const mine = generation, item = { stopped: false, timer: null }; let last = null, down = false; timers.push(item);
    const turn = async () => {
      if (item.stopped || mine !== generation) return;
      try {
        const next = await run(ask);
        if (item.stopped) return;
        if (!last || down || next.cursor !== last) { const first = !last; last = next.cursor; down = false; send(channel, await changed(next, first)); }
      } catch { if (!down && !item.stopped) { down = true; send(channel, null); } }
      if (!item.stopped) { item.timer = setTimer(turn, every(connection.route === "internet")); item.timer.unref?.(); }
    };
    void turn();
  }
  function follow() {
    stop();
    watch("modulo:commercial", used => main().head(used, "commercial"), value => ({ cursor: value.cursor }));
    let programs = null;
    watch("modulo:programs-changed", async used => programs = await main().read(used), () => programs);
    watch("modulo:song", used => songs().read(used), value => lastSong = value);
  }
  const PROGRAMS = {
    list: (api, used) => api.read(used), "commercial-list": (api, used, v) => api.commercialList(used, v), "commercial-save": (api, used, v) => api.commercialSave(used, v), "commercial-upload": (api, used, v) => api.commercialUpload(used, v),
    "operator-session": (api, used) => api.operatorSession(used), interactivity: (api, used, v) => api.interactivity(used, v), "vmix-scores": (api, used) => api.vmixScores(used), "vmix-clicks": (api, used, v) => api.vmixClicks(used, v),
    "vmix-keys": (api, used, v) => api.vmixKeys(used, v), "presenter-swap": (api, used, v) => api.presenterSwap(used, v), "vmix-view": (api, used, v) => api.vmixView(used, v), audience: (api, used, v) => api.audience(used, v), "studio-scene": (api, used, v) => api.studioScene(used, v), "blitz-history": (api, used) => api.blitzHistory(used),
    "script-list": (api, used, v) => api.scripts(used, v), "agenda-script": (api, used, v) => api.agendaScript(used, v), "script-ticker": (api, used, v) => api.scriptTicker(used, v),
  };
  async function readMedia(sha) {
    if (!/^[a-f0-9]{64}$/.test(String(sha))) throw new Error("invalid_media_reference");
    if (!media.has(sha)) {
      const job = run(used => main().media(used, sha)); media.set(sha, job);
      job.then(value => { mediaBytes += value.length; while (mediaBytes > 80 * 1024 * 1024 && media.size > 1) { const [old, work] = media.entries().next().value; media.delete(old); void work.then(text => { mediaBytes -= text.length; }, () => {}); if (old === sha) break; } }, () => media.delete(sha));
    }
    return media.get(sha);
  }
  return {
    async access(operation, value) {
      const kept = connection.remembered(), { profile } = connection;
      if (operation === "status") return { state: connection.blocked ? "blocked" : profile ? "paired" : "unpaired", canPair: connection.canPair(), remembered: Boolean(kept), route: connection.route, email: kept?.email };
      if (operation === "join") return connection.join(value ?? {});
      if (operation === "join-cancel") return connection.cancel();
      if (operation === "login") { const result = await open({ email: value?.email, password: value?.password }); follow(); return result; }
      if (operation === "resume") { const result = await resume(); follow(); return result; }
      // How this computer appears for the team.
      if (operation === "people" || operation === "person") return run(used => main().team(used, { ...value, op: operation }));
      if (operation === "logout") return this.logout();
      throw new Error("invalid_module_operation");
    },
    async logout(closing = false) {
      stop(); const used = token; token = null;
      if (used) await main().logout(used).catch(() => {});
      if (!closing) connection.forget();
      return true;
    },
    async programs(operation, value) {
      if (operation === "status") return station ? { owner: station.owner, primaryConnection: true, badge: null } : null;
      if (operation === "login") { await run(async () => true); return true; }
      if (["logout", "watch", "unwatch", "script-watch", "script-unwatch", "commercial-watch", "commercial-unwatch"].includes(operation)) return true;
      if (operation === "media") return readMedia(value);
      if (operation === "telemetry") return main().telemetry(value);
      if (!Object.hasOwn(PROGRAMS, operation)) throw new Error("not_available_here");
      return run(used => PROGRAMS[operation](main(), used, value));
    },
    async music(operation) {
      if (operation === "status") { const { profile } = connection; return profile ? { owner: profile.tenant, sourceOwner: profile.sourceOwner, operational: true, slug: profile.slug } : null; }
      if (operation === "login" || operation === "logout" || operation === "flush") return operation === "login" ? { owner: station?.owner, role: "workstation", writer: false } : true;
      if (operation === "last") return lastSong;
      if (operation === "list") return { snapshot: lastSong ?? await run(used => songs().read(used)), connected: true };
      throw new Error("not_available_here");
    },
    /** The vMix is always commanded by the principal: the same way inside and outside the station. */
    vmix: (base, target, value) => run(used => main().vmixCommand(used, Array.isArray(value) ? { base, paths: value } : { base, path: target })),
    async mediaResponse(sha) {
      try {
        const text = await readMedia(sha), at = text.indexOf(",");
        return new Response(Buffer.from(text.slice(at + 1), "base64"), { headers: { "Content-Type": /^data:([^;]+)/.exec(text)?.[1] ?? "application/octet-stream", "Cache-Control": "private, max-age=86400" } });
      } catch { return new Response("Not found", { status: 404 }); }
    },
  };
}
module.exports = { createModuleStation };
