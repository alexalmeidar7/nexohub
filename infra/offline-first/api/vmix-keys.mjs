// The keyboard of the Locutor. A key pressed there goes to the computer where the vMix Control runs, which executes the
// button and answers. Nothing is kept: a key that was not executed in a few seconds is dropped, never fired later.
import { stationComputer } from "./station-writers.mjs";

// A screen that was just closed may still be waiting: whoever receives a key confirms it (take) before executing, and
// without that confirmation the key goes to the next one.
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i, ANSWER_MS = 6000, TURN_MS = 1200, TAKE_MS = 180;
export function createVmixKeys({ now = Date.now, answerMs = ANSWER_MS, turnMs = TURN_MS, takeMs = TAKE_MS } = {}) {
  const stations = new Map();
  const of = tenant => stations.get(tenant) ?? (stations.set(tenant, { queue: [], waiters: new Set(), taken: new Map(), answers: new Map(), seen: { principal: 0, other: 0 }, active: null }), stations.get(tenant));
  const alive = station => station.waiters.size > 0 || now() - Math.max(station.seen.principal, station.seen.other) < 4000;
  function deliver(station) {
    while (station.queue.length) {
      // The principal has the turn; a secondary with the vMix Control open answers when the principal does not.
      const waiter = [...station.waiters].find(item => item.principal) ?? (now() - station.seen.principal < 4000 && now() - station.queue[0].at < turnMs ? null : [...station.waiters][0]);
      if (!waiter) return;
      const key = station.queue.shift();
      station.taken.set(key.id, key); station.waiters.delete(waiter); waiter.give({ id: key.id, button: key.button });
      setTimeout(() => { if (station.taken.get(key.id) === key && !key.confirmed) { station.taken.delete(key.id); station.queue.unshift(key); deliver(station); } }, takeMs);
    }
  }
  return {
    state(tenant) { const station = of(tenant); return { control: alive(station), active: station.active }; },
    active(tenant, button) { of(tenant).active = button; },
    press(tenant, id, button) {
      const station = of(tenant);
      for (const [old, value] of station.answers) if (now() - value.at > 60_000) station.answers.delete(old);
      // The same press sent again by the network is answered, never executed twice.
      if (station.answers.has(id)) return station.answers.get(id).promise;
      const run = () => new Promise(resolve => {
        if (!alive(station)) return resolve({ state: "offline" });
        if (station.queue.length + station.taken.size >= 20) return resolve({ state: "busy" });
        const key = { id, button, at: now(), finish: value => { clearTimeout(timer); clearTimeout(turn); station.queue = station.queue.filter(item => item !== key); station.taken.delete(id); resolve(value); } };
        const timer = setTimeout(() => key.finish({ state: "timeout" }), answerMs), turn = setTimeout(() => deliver(station), turnMs + 20);
        station.queue.push(key); deliver(station);
      });
      const promise = run(); station.answers.set(id, { at: now(), promise }); return promise;
    },
    /** The vMix Control waits here for the next key. */
    next(tenant, principal, waitMs, onClose) {
      const station = of(tenant), side = principal ? "principal" : "other"; station.seen[side] = now();
      return new Promise(resolve => {
        const end = value => { clearTimeout(timer); station.waiters.delete(waiter); station.seen[side] = now(); resolve(value); };
        const waiter = { principal, give: end }, timer = setTimeout(() => end(null), waitMs);
        onClose?.(() => end(null)); station.waiters.add(waiter); deliver(station);
      });
    },
    take(tenant, id) { const key = of(tenant).taken.get(id); if (!key || key.confirmed) return false; key.confirmed = true; return true; },
    answer(tenant, id, result) {
      const station = of(tenant), key = station.taken.get(id); if (!key) return false;
      if (result.ok) station.active = key.button;
      key.finish({ state: result.ok ? "done" : "failed", points: result.points, names: result.names, reason: result.reason }); return true;
    },
  };
}
export function registerVmixKeys(app, db, authenticateDevice, resolveSession, keys = createVmixKeys()) {
  const route = (method, path, handler) => app[method](path, authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const account = await resolveSession(req);
      if (!account) return res.status(401).json({ error: "invalid_local_session" });
      return await handler(req, res, req.device.tenant_id, account);
    } catch { if (!res.headersSent && !res.destroyed) return res.status(503).json({ error: "vmix_keys_unavailable" }); }
  });
  const control = (req, account) => stationComputer(req.device) && ["owner", "admin", "operator"].includes(account.role) && (account.user_subject === "equipe:vmix" || !String(account.user_subject ?? "").startsWith("equipe:"));
  route("get", "/v1/programs/vmix-keys/state", (req, res, tenant) => res.json(keys.state(tenant)));
  route("post", "/v1/programs/vmix-keys", async (req, res, tenant, account) => {
    const { id, button } = req.body ?? {};
    if (!stationComputer(req.device) || !["owner", "admin", "operator"].includes(account.role)) return res.status(403).json({ error: "vmix_keys_forbidden" });
    if (!UUID.test(id ?? "") || !UUID.test(button ?? "")) return res.status(400).json({ error: "invalid_vmix_key" });
    // Only a button the station gave a shortcut to.
    const [known] = await db`SELECT 1 FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='vmix-buttons' AND id=${button} AND NOT inactive AND coalesce(btrim(data->>'shortcut'),'')<>''`;
    if (!known) return res.status(404).json({ error: "vmix_key_not_found" });
    const answer = await keys.press(tenant, id, button);
    if (!res.destroyed) return res.json(answer);
  });
  route("get", "/v1/programs/vmix-keys", async (req, res, tenant, account) => {
    if (!control(req, account)) return res.status(403).json({ error: "vmix_keys_forbidden" });
    const wait = Math.min(20_000, Math.max(0, Number(req.query.wait_ms) || 0));
    const key = await keys.next(tenant, req.device.device_role === "primary_server", wait, stop => res.on("close", stop));
    if (!res.destroyed) return res.json({ key });
  });
  route("post", "/v1/programs/vmix-keys/active", (req, res, tenant, account) => {
    const { button } = req.body ?? {};
    if (!control(req, account)) return res.status(403).json({ error: "vmix_keys_forbidden" });
    if (button !== null && !UUID.test(button ?? "")) return res.status(400).json({ error: "invalid_vmix_key" });
    keys.active(tenant, button); return res.json({ ok: true });
  });
  route("post", "/v1/programs/vmix-keys/:id/take", (req, res, tenant, account) => !control(req, account) ? res.status(403).json({ error: "vmix_keys_forbidden" }) :
    !UUID.test(req.params.id) ? res.status(400).json({ error: "invalid_vmix_key" }) : res.json({ go: keys.take(tenant, req.params.id) }));
  route("post", "/v1/programs/vmix-keys/:id/result", (req, res, tenant, account) => {
    const { ok, points, names, reason } = req.body ?? {};
    if (!control(req, account)) return res.status(403).json({ error: "vmix_keys_forbidden" });
    if (!UUID.test(req.params.id) || typeof ok !== "boolean") return res.status(400).json({ error: "invalid_vmix_key" });
    const value = Number(points);
    return res.json({ received: keys.answer(tenant, req.params.id, { ok, points: Number.isFinite(value) && value >= 0 && value <= 9999 ? value : 0,
      names: Array.isArray(names) ? names.filter(name => typeof name === "string" && name.length <= 120).slice(0, 12) : [], reason: typeof reason === "string" ? reason.slice(0, 200) : "" }) });
  });
}
