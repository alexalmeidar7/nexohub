import crypto from "node:crypto";
import { networkInterfaces } from "node:os";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import express from "express";
import postgres from "postgres";
import { registerLocalOperatorRoutes } from "./local-operator-routes.mjs";
import { publicMusicProjection } from "./gateway-music.mjs";
import { registerMusicCatalog } from "./music-catalog.mjs";
import { registerMusicRoutes, loadMusicEvents, musicCursorExists, acknowledgeMusic } from "./music-routes.mjs";
import { registerProgramRoutes } from "./program-routes.mjs";
import { attachProgramRealtime } from "./program-realtime.mjs";
import { resolveApiHost, resolveSnapshotLan } from "./network-config.mjs";
import { resolveTlsOptions } from "./tls-config.mjs";
import { createSnapshotLanServer } from "./snapshot-lan.mjs";
import replicaPolicy from "../../../desktop/xml-replica-policy.cjs";

const required = ["DATABASE_URL"];
for (const key of required) {
  if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
}

const host = resolveApiHost(process.env);
const port = Number(process.env.HOUSEMIX_API_PORT || 8787);
const lan = resolveSnapshotLan(process.env, networkInterfaces());
const lanTls = lan ? resolveTlsOptions({
  HOUSEMIX_API_TLS: "true",
  HOUSEMIX_TLS_CERT_FILE: process.env.HOUSEMIX_SNAPSHOT_LAN_CERT_FILE,
  HOUSEMIX_TLS_KEY_FILE: process.env.HOUSEMIX_SNAPSHOT_LAN_KEY_FILE,
}) : null;
const db = postgres(process.env.DATABASE_URL, { max: 10, idle_timeout: 20, connect_timeout: 5 });
const app = express();
const changeWaiters = new Map();
let waitersCount = 0;
app.disable("x-powered-by");
app.use(express.json({ limit: "64kb", strict: true }));

const hash = (value) => crypto.createHash("sha256").update(value, "utf8").digest();
const constantTimeEqual = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

app.get("/health", async (_req, res) => {
  try {
    await db`SELECT 1`;
    res.json({ ok: true, service: "housemix-local-api" });
  } catch {
    res.status(503).json({ ok: false, error: "database_unavailable" });
  }
});

app.post("/v1/devices/enroll", async (req, res) => {
  const { enrollment_token, device_key, label } = req.body || {};
  if (typeof enrollment_token !== "string" || !/^[A-Za-z0-9_-]{40,64}$/.test(enrollment_token) ||
      typeof device_key !== "string" || device_key.length < 32 || device_key.length > 256 ||
      typeof label !== "string" || label.trim().length < 1 || label.length > 120) {
    return res.status(400).json({ error: "invalid_enrollment_payload" });
  }
  try {
    const result = await db.begin(async (tx) => {
      const grants = await tx`
        SELECT e.id, e.tenant_id, e.device_role, e.expires_at, e.consumed_at,
               e.consumed_device_id, e.revoked_at, t.slug AS tenant_slug, t.status AS tenant_status
        FROM device_enrollment_tokens e
        JOIN tenants t ON t.id = e.tenant_id
        WHERE e.token_hash = ${hash(enrollment_token)}
        FOR UPDATE OF e
      `;
      if (grants.length !== 1) return { kind: "invalid" };
      const grant = grants[0];
      if (grant.tenant_status !== "active" || grant.revoked_at ||
          new Date(grant.expires_at).getTime() <= Date.now()) return { kind: "invalid" };
      const keyHash = hash(device_key);
      if (grant.consumed_at) {
        const existing = await tx`
          SELECT id, tenant_id, label, device_role, status
          FROM local_devices
          WHERE tenant_id = ${grant.tenant_id} AND id = ${grant.consumed_device_id}
            AND device_key_hash = ${keyHash} AND status = 'active'
        `;
        return existing.length === 1
          ? { kind: "retry", device: existing[0], tenant_slug: grant.tenant_slug }
          : { kind: "consumed" };
      }
      const inserted = await tx`
        INSERT INTO local_devices (tenant_id, device_key_hash, label, device_role, status)
        VALUES (${grant.tenant_id}, ${keyHash}, ${label.trim()}, ${grant.device_role}, 'active')
        RETURNING id, tenant_id, label, device_role, status
      `;
      await tx`
        UPDATE device_enrollment_tokens
        SET consumed_at = now(), consumed_device_id = ${inserted[0].id}
        WHERE id = ${grant.id}
      `;
      await tx`
        INSERT INTO local_audit_events (tenant_id, device_id, event_type, entity_type, entity_id, details)
        VALUES (${grant.tenant_id}, ${inserted[0].id}, 'device.enrolled', 'device', ${inserted[0].id},
                ${tx.json({ device_role: grant.device_role, label: label.trim() })})
      `;
      return { kind: "created", device: inserted[0], tenant_slug: grant.tenant_slug };
    });
    if (result.kind === "invalid") return res.status(401).json({ error: "invalid_or_expired_enrollment_token" });
    if (result.kind === "consumed") return res.status(409).json({ error: "enrollment_token_already_used" });
    return res.status(result.kind === "retry" ? 200 : 201).json({
      device: { ...result.device, tenant_slug: result.tenant_slug },
      duplicate: result.kind === "retry"
    });
  } catch {
    return res.status(500).json({ error: "enrollment_failed" });
  }
});

async function findDevice(authorization) {
  const match = /^Bearer ([A-Za-z0-9_-]{32,256})$/.exec(authorization || "");
  if (!match) return null;
  const [device] = await db`
      SELECT d.id, d.tenant_id, d.label, d.device_role, t.slug AS tenant_slug
      FROM local_devices d
      JOIN tenants t ON t.id = d.tenant_id
      WHERE d.device_key_hash = ${hash(match[1])}
        AND d.status = 'active' AND t.status = 'active'
      LIMIT 1
    `;
  return device;
}

async function authenticateDevice(req, res, next) {
  if (!/^Bearer [A-Za-z0-9_-]{32,256}$/.test(req.get("authorization") || "")) {
    return res.status(401).json({ error: "device_auth_required" });
  }
  try {
    req.device = await findDevice(req.get("authorization"));
    if (!req.device) return res.status(401).json({ error: "invalid_device_credentials" });
    next();
  } catch {
    return res.status(503).json({ error: "database_unavailable" });
  }
}

const resolveOperatorSession = registerLocalOperatorRoutes(app, db, authenticateDevice);
const programsEnabled = process.env.HOUSEMIX_ENABLE_LOCAL_PROGRAMS === "true";
let programRealtime, lanProgramRealtime, musicRealtime, lanMusicRealtime;
const musicEnabled = process.env.HOUSEMIX_ENABLE_LOCAL_MUSIC === "true";
const musicLanEnabled = process.env.HOUSEMIX_MUSIC_LAN_APPROVED === "true";
if (musicLanEnabled && (!lan || !musicEnabled)) throw new Error("Music LAN requires an approved private TLS listener.");
function wakeMusic(tenant) {
  musicRealtime?.wake(tenant);
  lanMusicRealtime?.wake(tenant);
  for (const wake of changeWaiters.get(`gateway-music:${tenant}`) || []) wake();
}
if (musicEnabled) {
  registerMusicRoutes(app, db, authenticateDevice, resolveOperatorSession, wakeMusic);
  registerMusicCatalog(app, db, authenticateDevice, resolveOperatorSession, wakeMusic);
}
const programsLanEnabled = process.env.HOUSEMIX_PROGRAMS_LAN_APPROVED === "true";
if (programsLanEnabled && (!lan || !programsEnabled)) {
  throw new Error("Programs LAN requires local Programs and an approved private TLS listener.");
}
if (programsEnabled) {
  registerProgramRoutes(app, db, authenticateDevice, resolveOperatorSession,
    (tenant, res, ms) => waitForTenantChange(`programs:${tenant}`, res, ms),
    (tenant) => {
      for (const wake of changeWaiters.get(`programs:${tenant}`) || []) wake();
      programRealtime?.wake(tenant);
      lanProgramRealtime?.wake(tenant);
    });
}

// An outbound publisher reads a bounded, explicitly public projection only.
// The route is absent from the LAN allowlist and never exposes a database API.
if (musicEnabled && process.env.HOUSEMIX_GATEWAY_MUSIC_APPROVED === "true") {
  app.get("/v1/gateway/music", authenticateDevice, async (req,res) => {
    res.set("Cache-Control","no-store");
    const after=req.query.after??"0",wait=req.query.wait_ms??"0";
    if(typeof after!=="string"||!/^\d{1,19}$/.test(after)||BigInt(after)>9223372036854775807n||
       typeof wait!=="string"||!/^\d{1,5}$/.test(wait)||Number(wait)>25000) return res.status(400).json({error:"invalid_gateway_cursor"});
    if(req.device.device_role!=="primary_server") return res.status(403).json({error:"gateway_primary_required"});
    const tenant=req.device.tenant_id;
    let waiter;
    const read=async()=>db.begin("isolation level repeatable read read only",async tx=>{
      const [primary]=await snapshotPrimary(tx,tenant);
      const [binding]=await tx`SELECT 1 FROM housemix_music_imports WHERE tenant_id=${tenant}`;
      if(primary?.id!==req.device.id||!binding)return null;
      const [authority]=await tx`SELECT plan,epoch::text,frozen FROM housemix_local_authority WHERE tenant_id=${tenant}`;
      if(authority?.frozen||process.env.HOUSEMIX_AUTHORITY_APPROVED==="true"&&(!authority||authority.plan!==process.env.HOUSEMIX_AUTHORITY_PLAN))return null;
      const [row]=await tx`SELECT sequence::text AS cursor,data FROM housemix_local_music_state WHERE tenant_id=${tenant}`;
      return {tenantId:tenant,cursor:row?.cursor??"0",state:publicMusicProjection(row?.data),...(authority?{authorityEpoch:authority.epoch}:{})};
    });
    try{
      if(Number(wait)>0){waiter=waitForTenantChange("gateway-music:"+tenant,res,Number(wait));if(!waiter)return res.status(429).json({error:"gateway_wait_limit"});}
      let snapshot=await read();
      if(!snapshot||!await isActiveRequestDevice(req))return res.status(403).json({error:"gateway_primary_required"});
      if(BigInt(snapshot.cursor)<BigInt(after))return res.status(409).json({error:"gateway_source_rollback"});
      if(waiter&&BigInt(snapshot.cursor)===BigInt(after)){await waiter.ready;if(res.destroyed)return;snapshot=await read();}
      if(!snapshot||!await isActiveRequestDevice(req))return res.status(403).json({error:"gateway_primary_required"});
      if(BigInt(snapshot.cursor)<BigInt(after))return res.status(409).json({error:"gateway_source_rollback"});
      res.json(snapshot);
    }catch{if(!res.headersSent&&!res.destroyed)res.status(503).json({error:"gateway_source_unavailable"});}
    finally{waiter?.finish();}
  });
}
app.get("/v1/me", authenticateDevice, (req, res) => {
  res.json({ device: req.device });
});

const WEATHER_AGGREGATE = "desktop_weather_snapshot";
const XML_AGGREGATE = "desktop_xml_snapshot";

function snapshotPrimary(sql, tenantId) {
  return sql`
    SELECT id FROM local_devices
    WHERE tenant_id = ${tenantId} AND device_role = 'primary_server' AND status = 'active'
    ORDER BY created_at, id LIMIT 1
  `;
}

app.post(["/v1/weather-snapshot", "/v1/xml-snapshot"], authenticateDevice, async (req, res) => {
  const { station, xml, observed_at, idempotency_key } = req.body || {};
  const weather = req.path === "/v1/weather-snapshot";
  const filename = weather ? "tempo.xml" : req.body?.filename;
  const aggregate = weather ? WEATHER_AGGREGATE : XML_AGGREGATE;
  if (station !== req.device.tenant_slug || req.device.device_role !== "primary_server") {
    return res.status(403).json({ error: "weather_publisher_not_authorized" });
  }
  const observed = typeof observed_at === "string" ? Date.parse(observed_at) : NaN;
  if ((!weather && filename === "tempo.xml") || !replicaPolicy.validReplicaXml(filename, xml) ||
      !Number.isFinite(observed) ||
      typeof idempotency_key !== "string" || !/^[a-f0-9-]{36}$/i.test(idempotency_key)) {
    return res.status(400).json({ error: "invalid_weather_snapshot" });
  }
  if (observed > Date.now() + 5000) return res.status(400).json({ error: "snapshot_clock_ahead" });
  try {
    const payload = { xml, observed_at: new Date(observed).toISOString() };
    const status = await db.begin(async tx => {
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${req.device.tenant_id}::text, 73415))`;
      const primary = await snapshotPrimary(tx, req.device.tenant_id);
      if (primary[0]?.id !== req.device.id) return 403;
      const rows = await tx`
        INSERT INTO sync_outbox
          (tenant_id, origin_device_id, aggregate_type, aggregate_id, operation, payload, idempotency_key, created_at)
        VALUES (${req.device.tenant_id}, ${req.device.id}, ${aggregate}, ${filename},
          'upsert', ${tx.json(payload)}, ${idempotency_key}, greatest(clock_timestamp(),
            (SELECT max(created_at) + interval '1 microsecond' FROM sync_outbox WHERE tenant_id = ${req.device.tenant_id})))
        ON CONFLICT (tenant_id, idempotency_key) DO NOTHING RETURNING id
      `;
      if (rows.length) return 202;
      const prior = await tx`
        SELECT 1 FROM sync_outbox WHERE tenant_id = ${req.device.tenant_id} AND idempotency_key = ${idempotency_key}
          AND origin_device_id = ${req.device.id} AND aggregate_type = ${aggregate} AND aggregate_id = ${filename}
          AND payload = ${tx.json(payload)}::jsonb
      `;
      return prior.length ? 200 : 409;
    });
    if (status === 403) return res.status(status).json({ error: "weather_publisher_not_authorized" });
    if (status === 409) return res.status(status).json({ error: "idempotency_conflict" });
    if (status === 202) {
      for (const wake of changeWaiters.get(`xml:${req.device.tenant_id}:${filename}`) || []) wake();
    }
    return res.status(status).json({ accepted: true, idempotency_key });
  } catch {
    return res.status(503).json({ error: "weather_journal_unavailable" });
  }
});

app.get(["/v1/weather-snapshot", "/v1/xml-snapshot"], authenticateDevice, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (req.query.station !== req.device.tenant_slug) return res.status(403).json({ error: "station_mismatch" });
  const weather = req.path === "/v1/weather-snapshot";
  const filename = weather ? "tempo.xml" : req.query.filename;
  if (typeof filename !== "string" || (!weather && filename === "tempo.xml") || !Object.hasOwn(replicaPolicy.roots, filename)) {
    return res.status(400).json({ error: "invalid_snapshot_feed" });
  }
  const aggregate = weather ? WEATHER_AGGREGATE : XML_AGGREGATE;
  const wait = req.query.wait_ms ?? "0";
  if (typeof wait !== "string" || !/^\d{1,3}$/.test(wait) || Number(wait) > 650) {
    return res.status(400).json({ error: "invalid_wait_duration" });
  }
  let waiter;
  try {
    if (Number(wait) > 0) {
      waiter = waitForTenantChange(`xml:${req.device.tenant_id}:${filename}`, res, Number(wait));
      if (!waiter) return res.set("Retry-After", "2").status(429).json({ error: "too_many_change_waiters" });
    }
    const load = () => db`
      SELECT o.payload FROM sync_outbox o
      WHERE o.tenant_id = ${req.device.tenant_id} AND o.aggregate_type = ${aggregate} AND o.aggregate_id = ${filename}
        AND o.origin_device_id = (${snapshotPrimary(db, req.device.tenant_id)})
        AND o.created_at >= now() - interval '100 seconds'
        AND o.payload->>'observed_at' >= ${new Date(Date.now() - replicaPolicy.snapshotMaxAge(filename)).toISOString()}
      ORDER BY o.payload->>'observed_at' DESC, o.created_at DESC LIMIT 1
    `;
    let rows = await load();
    if (!rows.length && waiter) {
      await waiter.ready;
      if (res.destroyed) return;
      if (!await isActiveRequestDevice(req)) return res.status(401).json({ error: "invalid_device_credentials" });
      rows = await load();
    }
    return rows.length ? res.json(rows[0].payload) : res.status(404).json({ error: "weather_snapshot_unavailable" });
  } catch {
    if (!res.destroyed) return res.status(503).json({ error: "weather_journal_unavailable" });
  } finally {
    waiter?.finish();
  }
});

app.post("/v1/sync/outbox", authenticateDevice, async (req, res) => {
  const { aggregate_type, aggregate_id, operation, payload, idempotency_key } = req.body || {};
  if (typeof aggregate_type !== "string" || [WEATHER_AGGREGATE, XML_AGGREGATE].includes(aggregate_type) || aggregate_type.length < 1 || aggregate_type.length > 80 ||
      typeof aggregate_id !== "string" || aggregate_id.length < 1 || aggregate_id.length > 160 ||
      !["upsert", "delete"].includes(operation) ||
      typeof idempotency_key !== "string" || idempotency_key.length < 8 || idempotency_key.length > 160 ||
      (operation === "upsert" && (!payload || typeof payload !== "object" || Array.isArray(payload))) ||
      (operation === "delete" && payload !== undefined && payload !== null)) {
    return res.status(400).json({ error: "invalid_outbox_event" });
  }
  try {
    const result = await db.begin(async tx => {
      // Serialize appends per tenant so a cursor cannot advance past an
      // earlier timestamp whose transaction has yet to commit.
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${req.device.tenant_id}::text, 73415))`;
      const rows = await tx`
      INSERT INTO sync_outbox
        (tenant_id, origin_device_id, aggregate_type, aggregate_id, operation, payload, idempotency_key, created_at)
      VALUES
        (${req.device.tenant_id}, ${req.device.id}, ${aggregate_type}, ${aggregate_id},
         ${operation}, ${operation === "upsert" ? tx.json(payload) : null}, ${idempotency_key},
         greatest(clock_timestamp(), (
           SELECT max(created_at) + interval '1 microsecond' FROM sync_outbox
           WHERE tenant_id = ${req.device.tenant_id}
         )))
      ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
      RETURNING id, tenant_id, aggregate_type, aggregate_id, operation, created_at
      `;
      if (rows.length) return { duplicate: false, event: rows[0] };
      const existing = await tx`
        SELECT id, tenant_id, aggregate_type, aggregate_id, operation, created_at
        FROM sync_outbox
        WHERE tenant_id = ${req.device.tenant_id} AND idempotency_key = ${idempotency_key}
          AND origin_device_id = ${req.device.id} AND aggregate_type = ${aggregate_type}
          AND aggregate_id = ${aggregate_id} AND operation = ${operation}
          AND payload IS NOT DISTINCT FROM ${operation === "upsert" ? tx.json(payload) : null}::jsonb
      `;
      return existing.length ? { duplicate: true, event: existing[0] } : null;
    });
    if (!result) return res.status(409).json({ error: "idempotency_conflict" });
    if (!result.duplicate) {
      for (const wake of changeWaiters.get(req.device.tenant_id) || []) wake();
    }
    return res.status(result.duplicate ? 200 : 202).json({ accepted: true, ...result });
  } catch {
    return res.status(500).json({ error: "outbox_write_failed" });
  }
});


function encodeCursor(row) {
  return Buffer.from(JSON.stringify({
    version: 2,
    created_at_us: row.created_at_cursor_us,
    id: row.id,
    tenant: row.tenant_id,
  })).toString("base64url");
}
function decodeCursor(value) {
  if (!value) return null;
  if (typeof value !== "string" || value.length > 512) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!parsed || parsed.version !== 2 ||
        typeof parsed.created_at_us !== "string" ||
        !/^-?\d{1,20}$/.test(parsed.created_at_us) ||
        typeof parsed.id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parsed.id)) return undefined;
    const micros = BigInt(parsed.created_at_us);
    if (micros < -(2n ** 63n) || micros >= 2n ** 63n) return undefined;
    return { created_at_us: parsed.created_at_us, id: parsed.id, tenant: parsed.tenant };
  } catch {
    return undefined;
  }
}

function waitForTenantChange(tenant, res, milliseconds) {
  let listeners = changeWaiters.get(tenant);
  if (waitersCount >= 64 || (listeners?.size ?? 0) >= 16) return null;
  if (!listeners) {
    listeners = new Set();
    changeWaiters.set(tenant, listeners);
  }
  let wake;
  const ready = new Promise(resolve => { wake = resolve; });
  const finish = () => {
    if (!listeners.delete(finish)) return;
    waitersCount--;
    if (!listeners.size) changeWaiters.delete(tenant);
    clearTimeout(timer);
    res.off("close", finish);
    wake();
  };
  const timer = setTimeout(finish, milliseconds);
  waitersCount++;
  listeners.add(finish);
  res.once("close", finish);
  return { ready, finish };
}

async function isActiveRequestDevice(req) {
  const active = await db`
    SELECT 1 FROM local_devices d JOIN tenants t ON t.id = d.tenant_id
    WHERE d.id = ${req.device.id} AND d.tenant_id = ${req.device.tenant_id}
      AND d.status = 'active' AND t.status = 'active'
      AND d.device_key_hash = ${hash(req.get("authorization").slice(7))}
  `;
  return active.length > 0;
}

app.get("/v1/sync/changes", authenticateDevice, async (req, res) => {
  const cursor = decodeCursor(req.query.cursor);
  if (cursor === undefined || (cursor?.tenant !== undefined && cursor.tenant !== req.device.tenant_id)) {
    return res.status(400).json({ error: "invalid_sync_cursor" });
  }
  const rawLimit = req.query.limit === undefined ? 100 : Number(req.query.limit);
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 250) {
    return res.status(400).json({ error: "invalid_page_limit" });
  }
  const rawWait = req.query.wait_ms ?? "0";
  if (typeof rawWait !== "string" || !/^\d{1,5}$/.test(rawWait) || Number(rawWait) > 25_000) {
    return res.status(400).json({ error: "invalid_wait_duration" });
  }
  res.set("Cache-Control", "no-store");
  let waiter;
  try {
    if (cursor && cursor.tenant === undefined) {
      const found = await db`
        SELECT 1 FROM sync_outbox WHERE tenant_id = ${req.device.tenant_id} AND id = ${cursor.id}
          AND (extract(epoch FROM created_at) * 1000000)::bigint = ${cursor.created_at_us}::bigint
      `;
      if (!found.length) return res.status(400).json({ error: "invalid_sync_cursor" });
    }
    // Register before querying so an append during the first query cannot
    // be missed. Only committed events wake readers.
    if (Number(rawWait) > 0) {
      waiter = waitForTenantChange(req.device.tenant_id, res, Number(rawWait));
      if (!waiter) return res.set("Retry-After", "2").status(429).json({ error: "too_many_change_waiters" });
    }
    const load = async () => cursor
      ? await db`
          SELECT id, tenant_id, origin_device_id, aggregate_type, aggregate_id, operation, payload, created_at,
                 (extract(epoch FROM created_at) * 1000000)::bigint::text AS created_at_cursor_us
          FROM sync_outbox
          WHERE tenant_id = ${req.device.tenant_id} AND aggregate_type NOT IN (${WEATHER_AGGREGATE}, ${XML_AGGREGATE})
            AND ((extract(epoch FROM created_at) * 1000000)::bigint, id) >
                (${cursor.created_at_us}::bigint, ${cursor.id}::uuid)
          ORDER BY created_at ASC, id ASC
          LIMIT ${rawLimit + 1}
        `
      : await db`
          SELECT id, tenant_id, origin_device_id, aggregate_type, aggregate_id, operation, payload, created_at,
                 (extract(epoch FROM created_at) * 1000000)::bigint::text AS created_at_cursor_us
          FROM sync_outbox
          WHERE tenant_id = ${req.device.tenant_id} AND aggregate_type NOT IN (${WEATHER_AGGREGATE}, ${XML_AGGREGATE})
          ORDER BY created_at ASC, id ASC
          LIMIT ${rawLimit + 1}
        `;
    let rows = await load();
    if (waiter && !rows.length) {
      await waiter.ready;
      if (res.destroyed) return;
      if (!await isActiveRequestDevice(req)) return res.status(401).json({ error: "invalid_device_credentials" });
      rows = await load();
    }
    const hasMore = rows.length > rawLimit;
    const page = hasMore ? rows.slice(0, rawLimit) : rows;
    const last = page[page.length - 1];
    return res.json({
      changes: page.map(({ tenant_id, ...event }) => event),
      has_more: hasMore,
      next_cursor: hasMore && last ? encodeCursor(last) : null,
      checkpoint_cursor: last ? encodeCursor(last) : req.query.cursor ?? null,
    });
  } catch {
    if (!res.destroyed) return res.status(500).json({ error: "sync_pull_failed" });
  } finally {
    waiter?.finish();
  }
});

app.use((err, _req, res, _next) => {
  if (err instanceof SyntaxError && err.status === 400) {
    return res.status(400).json({ error: "invalid_json" });
  }
  if (err?.type === "entity.too.large" || err?.status === 413) {
    return res.status(413).json({ error: "request_body_too_large" });
  }
  return res.status(500).json({ error: "internal_error" });
});

const tlsOptions = resolveTlsOptions(process.env);
const protocol = tlsOptions ? "https" : "http";
const server = tlsOptions
  ? createHttpsServer(tlsOptions, app)
  : createHttpServer(app);
async function authenticateProgramSocket(headers) {
  const device = await findDevice(headers.authorization);
  return device && await resolveOperatorSession({ device, get: (name) => headers[name] }) ? device : null;
}
if (programsEnabled) {
  programRealtime = attachProgramRealtime(server, db, authenticateProgramSocket, { skipPath: path => musicEnabled && path?.startsWith("/v1/music/realtime?") });
}
if (musicEnabled) {
  musicRealtime = attachProgramRealtime(server, db, authenticateProgramSocket, { stream: "music",
    skipPath: path => programsEnabled && !path?.startsWith("/v1/music/realtime?"),
    loadEvents: loadMusicEvents, cursorExists: musicCursorExists, acknowledge: acknowledgeMusic,
  });
}
if(process.env.HOUSEMIX_AUTHORITY_APPROVED==="true"){
 const rows=await db`SELECT t.id,a.plan,a.frozen FROM tenants t LEFT JOIN housemix_local_authority a ON a.tenant_id=t.id ORDER BY t.id LIMIT 2`;
 if(rows.length!==1||rows[0].id!==process.env.HOUSEMIX_AUTHORITY_TENANT_ID||rows[0].plan!==process.env.HOUSEMIX_AUTHORITY_PLAN||rows[0].frozen!==false)throw Error("station_authority_not_active");
}
server.listen(port, host, () => {
  console.log(`House Mix local API listening on ${protocol}://${host}:${port}`);
});
let lanServer;
if (lan) {
  lanServer = createSnapshotLanServer({ tls: lanTls, allows: lan.allows, handle: app, programs: programsLanEnabled, music: musicLanEnabled });
  if (programsLanEnabled) {
    lanProgramRealtime = attachProgramRealtime(lanServer, db, authenticateProgramSocket, {
      allowUpgrade: lanServer.allowProgramsUpgrade,
      skipPath: path => musicLanEnabled && path?.startsWith("/v1/music/realtime?"),
    });
  }
  if (musicLanEnabled) {
    lanMusicRealtime = attachProgramRealtime(lanServer, db, authenticateProgramSocket, { stream: "music",
      allowUpgrade: lanServer.allowMusicUpgrade,
      skipPath: path => programsLanEnabled && !path?.startsWith("/v1/music/realtime?"),
      loadEvents: loadMusicEvents, cursorExists: musicCursorExists, acknowledge: acknowledgeMusic,
    });
  }
  lanServer.listen(port, lan.host);
}
async function shutdown() {
  musicRealtime?.close();
  lanMusicRealtime?.close();
  programRealtime?.close();
  lanProgramRealtime?.close();
  server.close();
  lanServer?.close();
  await db.end({ timeout: 5 });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
