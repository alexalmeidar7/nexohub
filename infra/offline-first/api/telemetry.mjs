import {randomUUID} from "node:crypto";

// Same statements as schema/032_local_telemetry.sql (checked by the test).
// Applied at start because the provisioner only runs migrations on new stations.
export const TELEMETRY_SCHEMA = `
CREATE TABLE IF NOT EXISTS housemix_device_presence (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  device_key TEXT NOT NULL CHECK (length(device_key) BETWEEN 1 AND 128),
  kind TEXT NOT NULL CHECK (kind IN ('principal','secundario','vmix','app_tv','player','plano_b','outro')),
  label TEXT NOT NULL DEFAULT '' CHECK (length(label) <= 120),
  reading TEXT NOT NULL DEFAULT '' CHECK (length(reading) <= 200),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, device_key)
);
CREATE TABLE IF NOT EXISTS housemix_usage_daily (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  day DATE NOT NULL,
  device_key TEXT NOT NULL CHECK (length(device_key) BETWEEN 1 AND 128),
  destination TEXT NOT NULL CHECK (destination IN ('principal','secundario','vmix','app_tv','player','plano_b','outro')),
  reads BIGINT NOT NULL DEFAULT 0 CHECK (reads >= 0),
  bytes BIGINT NOT NULL DEFAULT 0 CHECK (bytes >= 0),
  errors BIGINT NOT NULL DEFAULT 0 CHECK (errors >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, day, device_key, destination)
);
CREATE TABLE IF NOT EXISTS housemix_error_log (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  module TEXT NOT NULL CHECK (length(module) BETWEEN 1 AND 60),
  device_key TEXT NOT NULL DEFAULT '' CHECK (length(device_key) <= 128),
  detail TEXT NOT NULL DEFAULT '' CHECK (length(detail) <= 2000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolved_at TIMESTAMPTZ,
  delivery TEXT NOT NULL DEFAULT 'pending' CHECK (delivery IN ('pending','sent')),
  delivered_at TIMESTAMPTZ,
  delivery_attempts INTEGER NOT NULL DEFAULT 0 CHECK (delivery_attempts >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((status = 'resolved') = (resolved_at IS NOT NULL)),
  CHECK ((delivery = 'sent') = (delivered_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS housemix_error_log_month ON housemix_error_log (tenant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS housemix_error_log_pending ON housemix_error_log (tenant_id, occurred_at) WHERE delivery = 'pending';
`;

export const KINDS = ["principal","secundario","vmix","app_tv","player","plano_b","outro"];
export const DESTINATIONS = ["vmix","app_tv","player","plano_b"];
const uuid = value => typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const month = value => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null;
const clip = (value, max) => typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "";
const dayOf = date => date.toISOString().slice(0, 10);
const ONLINE_MS = 90_000, LATE_MS = 5 * 60_000;

/** Which consumer a request belongs to. Paths are local API routes; no query data is kept. */
export function classifyRequest(path, device) {
  if (/^\/(?:xml|vmix)(?:\/|$)|^\/v1\/(?:vmix|xml)(?:\/|$)/.test(path)) return "vmix";
  if (/^\/v1\/(?:tv|ott)(?:\/|$)/.test(path) || /\b(?:app[ -]?tv|fire ?tv)\b/i.test(device?.label ?? "")) return "app_tv";
  if (/^\/(?:public|player)(?:\/|$)|^\/v1\/(?:public|player)(?:\/|$)/.test(path)) return "player";
  if (device?.device_role === "standby_server") return "plano_b";
  if (device?.device_role === "primary_server") return "principal";
  if (device?.device_role === "workstation") return "secundario";
  return "outro";
}
const reading = path => clip(path.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "/:id").replace(/\/\d+(?=\/|$)/g, "/:n"), 200);

/**
 * Local telemetry: counts in memory, writes at most once per flush interval
 * (no query per request). Never deletes; history stays per day for the monthly report.
 */
export function createTelemetry(db, {now = () => new Date(), flushMs = 60_000, onError = () => {}} = {}) {
  const counters = new Map(), presence = new Map(), failures = new Map();
  let timer, ready = null, defaultTenant;
  const ensure = () => ready ??= db.unsafe(TELEMETRY_SCHEMA).then(() => true, error => { ready = null; throw error; });
  async function tenantOf(id) {
    if (id) return id;
    if (defaultTenant) return defaultTenant;
    const rows = await db`SELECT id FROM tenants WHERE status = 'active' ORDER BY id LIMIT 2`;
    return defaultTenant = rows.length === 1 ? rows[0].id : null;
  }
  function record({tenant, device, path, bytes = 0, status = 200}) {
    const destination = classifyRequest(path, device);
    const key = device?.id ?? destination;
    const at = now();
    const counterKey = [dayOf(at), tenant ?? "", key, destination].join("|");
    const counter = counters.get(counterKey) ?? {reads: 0, bytes: 0, errors: 0};
    counter.reads += 1;
    counter.bytes += Math.max(0, Math.floor(Number(bytes) || 0));
    if (status >= 500) counter.errors += 1;
    counters.set(counterKey, counter);
    presence.set((tenant ?? "") + "|" + key, {tenant, key, kind: destination, label: clip(device?.label ?? "", 120),
      reading: reading(path), at});
    if (status >= 500) {
      const name = `Falha ${status} em ${reading(path)}`, failure = (tenant ?? "") + "|" + name;
      if (!failures.has(failure)) failures.set(failure, {tenant, name, module: moduleOf(path), device: key, at});
    }
  }
  function middleware(req, res, next) {
    if (req.path.startsWith("/v1/telemetry/")) return next();
    res.once("finish", () => {
      const length = Number(res.getHeader("content-length")) || res.telemetryBytes || 0;
      record({tenant: req.device?.tenant_id, device: req.device, path: req.path, bytes: length, status: res.statusCode});
    });
    next();
  }
  async function flush() {
    await ensure();
    const batch = [...counters], seen = [...presence.values()], errors = [...failures.values()];
    counters.clear(); presence.clear(); failures.clear();
    try {
      for (const [key, counter] of batch) {
        const [day, rawTenant, device, destination] = key.split("|");
        const tenant = await tenantOf(rawTenant || null);
        if (!tenant) continue;
        await db`INSERT INTO housemix_usage_daily (tenant_id, day, device_key, destination, reads, bytes, errors)
          VALUES (${tenant}, ${day}, ${device}, ${destination}, ${counter.reads}, ${counter.bytes}, ${counter.errors})
          ON CONFLICT (tenant_id, day, device_key, destination) DO UPDATE SET
            reads = housemix_usage_daily.reads + EXCLUDED.reads, bytes = housemix_usage_daily.bytes + EXCLUDED.bytes,
            errors = housemix_usage_daily.errors + EXCLUDED.errors, updated_at = now()`;
      }
      for (const item of seen) {
        const tenant = await tenantOf(item.tenant);
        if (!tenant) continue;
        await db`INSERT INTO housemix_device_presence (tenant_id, device_key, kind, label, reading, last_seen_at)
          VALUES (${tenant}, ${item.key}, ${item.kind}, ${item.label}, ${item.reading}, ${item.at})
          ON CONFLICT (tenant_id, device_key) DO UPDATE SET kind = EXCLUDED.kind,
            label = CASE WHEN EXCLUDED.label = '' THEN housemix_device_presence.label ELSE EXCLUDED.label END,
            reading = EXCLUDED.reading, last_seen_at = GREATEST(housemix_device_presence.last_seen_at, EXCLUDED.last_seen_at)`;
      }
      for (const item of errors) {
        const tenant = await tenantOf(item.tenant);
        if (!tenant) continue;
        // One open entry per name: repeated failures do not flood the queue.
        await db`INSERT INTO housemix_error_log (id, tenant_id, occurred_at, name, module, device_key)
          SELECT ${randomUUID()}, ${tenant}, ${item.at}, ${clip(item.name, 200)}, ${item.module}, ${item.device}
          WHERE NOT EXISTS (SELECT 1 FROM housemix_error_log WHERE tenant_id = ${tenant} AND name = ${clip(item.name, 200)} AND status = 'open')`;
      }
    } catch (error) {
      // Keep what could not be written for the next attempt.
      for (const [key, counter] of batch) {
        const current = counters.get(key);
        counters.set(key, current ? {reads: current.reads + counter.reads, bytes: current.bytes + counter.bytes,
          errors: current.errors + counter.errors} : counter);
      }
      throw error;
    }
  }
  function pendingToday(tenant) {
    const today = dayOf(now());
    let reads = 0, bytes = 0;
    for (const [key, counter] of counters) {
      const [day, rawTenant] = key.split("|");
      if (day === today && (!rawTenant || rawTenant === tenant)) { reads += counter.reads; bytes += counter.bytes; }
    }
    return {reads, bytes};
  }
  async function dashboard(tenant, requestedMonth) {
    await ensure();
    const at = now(), monthKey = month(requestedMonth) ?? at.toISOString().slice(0, 7), today = dayOf(at);
    const started = Date.now();
    const [{size}] = await db`SELECT pg_database_size(current_database())::bigint AS size`;
    const latency = Date.now() - started;
    const live = new Map([...presence.values()].filter(item => !item.tenant || item.tenant === tenant).map(item => [item.key, item]));
    const devices = await db`SELECT p.device_key, p.kind, p.label, p.reading, p.last_seen_at,
        coalesce(sum(u.reads), 0)::bigint AS reads, coalesce(sum(u.bytes), 0)::bigint AS bytes
      FROM housemix_device_presence p LEFT JOIN housemix_usage_daily u ON u.tenant_id = p.tenant_id
        AND u.device_key = p.device_key AND u.day = ${today}
      WHERE p.tenant_id = ${tenant} GROUP BY p.device_key, p.kind, p.label, p.reading, p.last_seen_at
      ORDER BY p.last_seen_at DESC LIMIT 100`;
    const daily = await db`SELECT to_char(day, 'YYYY-MM-DD') AS day, sum(reads)::bigint AS reads,
        sum(bytes)::bigint AS bytes, sum(errors)::bigint AS errors
      FROM housemix_usage_daily WHERE tenant_id = ${tenant} AND to_char(day, 'YYYY-MM') = ${monthKey}
      GROUP BY day ORDER BY day`;
    const errorDays = await db`SELECT DISTINCT to_char(occurred_at, 'YYYY-MM-DD') AS day FROM housemix_error_log
      WHERE tenant_id = ${tenant} AND to_char(occurred_at, 'YYYY-MM') = ${monthKey}`;
    const [totals] = await db`SELECT coalesce(sum(reads), 0)::bigint AS reads, coalesce(sum(bytes), 0)::bigint AS bytes
      FROM housemix_usage_daily WHERE tenant_id = ${tenant} AND day = ${today}`;
    const [open] = await db`SELECT count(*)::int AS open, count(*) FILTER (WHERE delivery = 'pending')::int AS pending
      FROM housemix_error_log WHERE tenant_id = ${tenant} AND status = 'open'`;
    const errors = await listErrors(tenant, null, 10);
    const extra = pendingToday(tenant);
    const rows = devices.map(row => {
      const current = live.get(row.device_key);
      const seen = current?.at ?? row.last_seen_at;
      return {id: row.device_key, kind: row.kind, label: current?.label || row.label, reading: current?.reading ?? row.reading,
        lastSeenAt: new Date(seen).toISOString(), state: situation(at, seen), reads: Number(row.reads), bytes: Number(row.bytes)};
    });
    for (const item of live.values()) if (!rows.some(row => row.id === item.key))
      rows.unshift({id: item.key, kind: item.kind, label: item.label, reading: item.reading,
        lastSeenAt: item.at.toISOString(), state: "online", reads: 0, bytes: 0});
    const destinations = DESTINATIONS.map(kind => {
      const items = rows.filter(row => row.kind === kind);
      const last = items.reduce((max, row) => Math.max(max, Date.parse(row.lastSeenAt)), 0);
      return {kind, devices: items.length, lastSeenAt: last ? new Date(last).toISOString() : null,
        state: !last ? "sem_uso" : at - last <= 2 * 60_000 ? "em_dia" : "atrasado"};
    });
    return {
      generatedAt: at.toISOString(), month: monthKey,
      health: {state: latency < 500 ? "ok" : "lento", latencyMs: latency},
      databaseBytes: Number(size),
      today: {reads: Number(totals.reads) + extra.reads, bytes: Number(totals.bytes) + extra.bytes},
      errors: {open: open.open, pendingDelivery: open.pending, latest: errors},
      devices: rows, destinations,
      daily: daily.map(row => ({day: row.day, reads: Number(row.reads), bytes: Number(row.bytes),
        errors: Number(row.errors), errorDay: errorDays.some(item => item.day === row.day)})),
      errorDays: errorDays.map(item => item.day),
    };
  }
  async function listErrors(tenant, requestedMonth, limit = 500) {
    await ensure();
    const key = month(requestedMonth);
    const rows = await db`SELECT id, occurred_at, name, module, device_key, status, resolved_at, delivery, delivered_at
      FROM housemix_error_log WHERE tenant_id = ${tenant}
        AND (${key}::text IS NULL OR to_char(occurred_at, 'YYYY-MM') = ${key})
      ORDER BY occurred_at DESC LIMIT ${Math.min(Math.max(limit, 1), 500)}`;
    return rows.map(row => ({id: row.id, occurredAt: new Date(row.occurred_at).toISOString(), name: row.name,
      module: row.module, device: row.device_key, status: row.status,
      resolvedAt: row.resolved_at ? new Date(row.resolved_at).toISOString() : null,
      delivery: row.delivery, deliveredAt: row.delivered_at ? new Date(row.delivered_at).toISOString() : null}));
  }
  async function addError(tenant, input, device) {
    await ensure();
    const name = clip(input?.name, 200), module = clip(input?.module, 60);
    if (!name || !module) throw Object.assign(new Error("invalid_telemetry_error"), {status: 400});
    const id = randomUUID();
    await db`INSERT INTO housemix_error_log (id, tenant_id, name, module, device_key, detail)
      VALUES (${id}, ${tenant}, ${name}, ${module}, ${clip(input?.device, 128) || device?.id || ""}, ${clip(input?.detail, 2000)})`;
    return id;
  }
  async function resolveError(tenant, id) {
    await ensure();
    if (!uuid(id)) throw Object.assign(new Error("invalid_telemetry_error"), {status: 400});
    const [row] = await db`UPDATE housemix_error_log SET status = 'resolved', resolved_at = coalesce(resolved_at, now()), updated_at = now()
      WHERE tenant_id = ${tenant} AND id = ${id} RETURNING id`;
    return !!row;
  }
  async function report(tenant, requestedMonth) {
    const key = month(requestedMonth) ?? now().toISOString().slice(0, 7);
    const usage = await db`SELECT to_char(day, 'YYYY-MM-DD') AS day, device_key, destination,
        reads::bigint, bytes::bigint, errors::bigint
      FROM housemix_usage_daily WHERE tenant_id = ${tenant} AND to_char(day, 'YYYY-MM') = ${key}
      ORDER BY day, destination, device_key`;
    return {month: key, usage: usage.map(row => ({day: row.day, device: row.device_key, destination: row.destination,
      reads: Number(row.reads), bytes: Number(row.bytes), errors: Number(row.errors)})),
      errors: await listErrors(tenant, key)};
  }
  /**
   * Super admin queue. Without a sender (Nexo Bridge Admin is not installed) the
   * entries stay "pending"; nothing is dropped.
   */
  async function deliverPending(sender, limit = 50) {
    if (typeof sender !== "function") return {sent: 0, pending: true};
    await ensure();
    const rows = await db`SELECT id, tenant_id, occurred_at, name, module, device_key, status FROM housemix_error_log
      WHERE delivery = 'pending' ORDER BY occurred_at LIMIT ${limit}`;
    let sent = 0;
    for (const row of rows) {
      try {
        await sender({id: row.id, tenantId: row.tenant_id, occurredAt: new Date(row.occurred_at).toISOString(),
          name: row.name, module: row.module, device: row.device_key, status: row.status});
        await db`UPDATE housemix_error_log SET delivery = 'sent', delivered_at = now(), updated_at = now(),
          delivery_attempts = delivery_attempts + 1 WHERE id = ${row.id} AND delivery = 'pending'`;
        sent += 1;
      } catch {
        await db`UPDATE housemix_error_log SET delivery_attempts = delivery_attempts + 1, updated_at = now() WHERE id = ${row.id}`;
        break;
      }
    }
    return {sent, pending: rows.length > sent};
  }
  function register(app, authenticateDevice) {
    const local = (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (!["primary_server", "workstation", "standby_server"].includes(req.device?.device_role))
        return res.status(403).json({error: "telemetry_forbidden"});
      next();
    };
    const wrap = handler => async (req, res) => {
      try { await handler(req, res); }
      catch (error) { res.status(error.status ?? 503).json({error: error.status ? error.message : "telemetry_unavailable"}); }
    };
    app.get("/v1/telemetry/dashboard", authenticateDevice, local, wrap(async (req, res) =>
      res.json(await dashboard(req.device.tenant_id, req.query.month))));
    app.get("/v1/telemetry/errors", authenticateDevice, local, wrap(async (req, res) => {
      if (req.query.month !== undefined && !month(req.query.month)) return res.status(400).json({error: "invalid_month"});
      res.json({errors: await listErrors(req.device.tenant_id, req.query.month)});
    }));
    app.post("/v1/telemetry/errors", authenticateDevice, local, wrap(async (req, res) =>
      res.status(201).json({id: await addError(req.device.tenant_id, req.body, req.device)})));
    app.post("/v1/telemetry/errors/:id/resolve", authenticateDevice, local, wrap(async (req, res) =>
      await resolveError(req.device.tenant_id, req.params.id) ? res.json({resolved: true}) : res.status(404).json({error: "not_found"})));
    app.post("/v1/telemetry/heartbeat", authenticateDevice, local, wrap(async (req, res) => {
      const kind = KINDS.includes(req.body?.kind) ? req.body.kind : classifyRequest("", req.device);
      presence.set(req.device.tenant_id + "|" + req.device.id, {tenant: req.device.tenant_id, key: req.device.id, kind,
        label: clip(req.body?.label ?? req.device.label, 120), reading: clip(req.body?.reading, 200), at: now()});
      res.json({ok: true});
    }));
    app.get("/v1/telemetry/report", authenticateDevice, local, wrap(async (req, res) =>
      res.json(await report(req.device.tenant_id, req.query.month))));
  }
  return {
    middleware, record, flush, dashboard, listErrors, addError, resolveError, report, deliverPending, register, ensure,
    start() {
      const tick = async () => {
        try { await flush(); } catch (error) { onError(error); }
        timer = setTimeout(tick, flushMs); timer.unref?.();
      };
      timer = setTimeout(tick, Math.min(flushMs, 5_000)); timer.unref?.();
    },
    async stop() { clearTimeout(timer); try { await flush(); } catch (error) { onError(error); } },
  };
}

function situation(at, seen) {
  const age = at - new Date(seen);
  return age <= ONLINE_MS ? "online" : age <= LATE_MS ? "atrasado" : "offline";
}
function moduleOf(path) {
  const match = /^\/v1\/([a-z-]+)/.exec(path);
  return match ? match[1] : path.startsWith("/xml") ? "vmix" : "api";
}
