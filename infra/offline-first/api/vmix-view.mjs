// "Transmitir" of the vMix Control: one computer of the station shows its preview to the others. The picture goes straight
// from one to the other (WebRTC); here only pass the notes they need to find each other. Nothing is kept on disk.
import { stationComputer } from "./station-writers.mjs";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i, ALIVE_MS = 12_000, KEEP_MS = 30_000;
export function createVmixView({ now = Date.now } = {}) {
  const stations = new Map();
  const of = tenant => stations.get(tenant) ?? (stations.set(tenant, { cursor: now(), host: null, notes: [], waiters: new Set(), timer: null }), stations.get(tenant));
  const wake = station => { station.cursor++; for (const go of [...station.waiters]) go(); };
  const alive = station => { if (station.host && now() - station.host.at > ALIVE_MS) { station.host = null; wake(station); } return station.host; };
  const seen = (station, actor, since) => { const host = alive(station);
    return { cursor: station.cursor, host: host && { id: host.id, name: host.name }, notes: station.notes.filter(note => note.n > since && note.from !== actor && (!note.to || note.to === actor)).map(note => note.body) }; };
  return {
    /** false: another computer is already showing. */
    present(tenant, actor, name, on) {
      const station = of(tenant), host = alive(station);
      if (!on) { if (host?.id === actor) { station.host = null; clearTimeout(station.timer); wake(station); } return true; }
      if (host && host.id !== actor) return false;
      const fresh = !host; station.host = { id: actor, name, at: now() };
      clearTimeout(station.timer); station.timer = setTimeout(() => alive(station), ALIVE_MS + 200); station.timer.unref?.();
      if (fresh) wake(station); return true;
    },
    post(tenant, from, to, body) { const station = of(tenant); station.notes = station.notes.filter(note => now() - note.at < KEEP_MS).slice(-400); wake(station); station.notes.push({ n: station.cursor, at: now(), from, to, body }); },
    /** Answers at once when something happened after "since"; otherwise waits. */
    read(tenant, actor, since, waitMs, onClose) {
      const station = of(tenant), ready = () => { const value = seen(station, actor, since); return since > 0 && value.cursor > since || since <= 0 ? value : null; };
      const first = ready(); if (first || !waitMs) return Promise.resolve(first ?? seen(station, actor, since));
      return new Promise(resolve => {
        // One more turn: the note is written right after the bell.
        const end = () => { clearTimeout(timer); station.waiters.delete(go); queueMicrotask(() => resolve(seen(station, actor, since))); }, go = end, timer = setTimeout(end, waitMs);
        station.waiters.add(go); onClose?.(end);
      });
    },
  };
}
export function registerVmixView(app, authenticateDevice, resolveSession, view = createVmixView()) {
  const route = (method, handler) => app[method]("/v1/programs/vmix-view", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const account = await resolveSession(req); if (!account) return res.status(401).json({ error: "invalid_local_session" });
      const own = String(account.user_subject ?? "");
      if (!stationComputer(req.device) || !["owner", "admin", "operator"].includes(account.role) || own.startsWith("equipe:") && own !== "equipe:vmix") return res.status(403).json({ error: "vmix_view_forbidden" });
      return await handler(req, res, req.device.tenant_id);
    } catch { if (!res.headersSent && !res.destroyed) res.status(503).json({ error: "vmix_view_unavailable" }); }
  });
  route("get", async (req, res, tenant) => {
    const { actor } = req.query, since = Number(req.query.since) || 0; if (!UUID.test(actor ?? "")) return res.status(400).json({ error: "invalid_vmix_view" });
    const value = await view.read(tenant, actor, since, Math.min(20_000, Math.max(0, Number(req.query.wait_ms) || 0)), stop => res.on("close", stop));
    if (!res.destroyed) return res.json(value);
  });
  route("post", (req, res, tenant) => {
    const { actor, to = null, host, name, body } = req.body ?? {};
    if (!UUID.test(actor ?? "") || to !== null && !UUID.test(to ?? "")) return res.status(400).json({ error: "invalid_vmix_view" });
    if (typeof host === "boolean" && !view.present(tenant, actor, String(name ?? "").slice(0, 60), host)) return res.status(409).json({ error: "vmix_view_busy" });
    if (body !== undefined) { if (!body || typeof body !== "object" || JSON.stringify(body).length > 48_000) return res.status(400).json({ error: "invalid_vmix_view" }); view.post(tenant, actor, to, body); }
    return res.json({ ok: true });
  });
}
