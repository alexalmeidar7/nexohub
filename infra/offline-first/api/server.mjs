import crypto from "node:crypto";
import { hostname, networkInterfaces } from "node:os";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import express from "express";
import postgres from "postgres";
import { registerLocalOperatorRoutes } from "./local-operator-routes.mjs";
import { publicMusicProjection } from "./gateway-music.mjs";
import { publicSchedule } from "./gateway-schedule.mjs";
import { registerInteractivityRoutes } from "./interactivity-routes.mjs";
import { registerListenerVotes } from "./listener-votes.mjs";
import { registerMusicCatalog } from "./music-catalog.mjs";
import { registerMusicRoutes, loadMusicEvents, musicCursorExists, acknowledgeMusic } from "./music-routes.mjs";
import { startBlitzExpiry } from "./commercial-routes.mjs";
import { startVmixSchedule } from "./vmix-scheduler.mjs";
import { registerProgramRoutes } from "./program-routes.mjs";
import { localHmoBrowser } from "./hmo-browser.mjs";
import { registerLocalGoogleCalendar } from "./local-google-calendar.mjs";
import { registerPublicLocalAds } from "./public-local-ads.mjs";
import { acknowledgeScripts, loadScriptEvents, scriptCursorExists } from "./script-routes.mjs";
import { acknowledgeCommercial, loadCommercialEvents, commercialCursorExists } from "./commercial-routes.mjs";
import { attachProgramRealtime } from "./program-realtime.mjs";
import { createSmartDistribution } from "./smart-distribution.mjs";
import { startStationBackup,startScheduledAdsReplay,startScheduledInteractivityReplay } from "./scheduled-backup.mjs";
import { registerLocalBackupRoutes } from "./local-backup-routes.mjs";
import { startNexoStream } from "./nexo-stream.mjs";
import { evidencePublisher } from "./nexo-evidence.mjs";
import { createTelemetry } from "./telemetry.mjs";
import { startTvPublic } from "./tv-public.mjs";
import { seedKnownChannels } from "./tv-channel-seed.mjs";
import { storeEmbeddedLogos } from "./station-logo.mjs";
import { fillTexts, hideBlockedOnAir } from "./music-texts.mjs";
import { registerLinkBioState, startMasterSync } from "./master-sync.mjs";
import { ensureTeam, registerTeamAccess } from "./team-access.mjs";
import { createOnlineStation } from "./online-tunnel.mjs";
import { registerFeedRoute } from "./feed-route.mjs";
import { startMusicCleaning } from "./music-cleaning.mjs";
import { registerVmixScores } from "./vmix-scores.mjs";
import { registerVmixKeys } from "./vmix-keys.mjs";
import { registerVmixView } from "./vmix-view.mjs";
import { registerStationPeople } from "./station-people.mjs";
import { registerPresenterSwap } from "./presenter-swap.mjs";
import { registerSocial } from "./social-routes.mjs";
import { registerVmixCommand } from "./vmix-command.mjs";
import { createAudience, registerAudience } from "./audience.mjs";
import { registerNewsText } from "./news-text.mjs";
import { applySchemaUpgrades } from "./schema-upgrades.mjs";
import { resolveApiHost, resolveLocalDatabase, resolveSnapshotLan } from "./network-config.mjs";
import { resolveTlsOptions } from "./tls-config.mjs";
import { createSnapshotLanServer, lanWorkstationEnrollment } from "./snapshot-lan.mjs";
import replicaPolicy from "../../../desktop/xml-replica-policy.cjs";
import lanDiscovery from "../../../desktop/lan-discovery.cjs";

const required = ["DATABASE_URL"];
for (const key of required) {
  if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
}

const host = resolveApiHost(process.env);
const computerName = hostname();
const serverName = /^[a-z0-9][a-z0-9._-]{0,252}$/i.test(computerName) ? computerName : null;
const port = Number(process.env.HOUSEMIX_API_PORT || 8787);
const lan = resolveSnapshotLan(process.env, networkInterfaces());
const lanTls = lan ? resolveTlsOptions({
  HOUSEMIX_API_TLS: "true",
  HOUSEMIX_TLS_CERT_FILE: process.env.HOUSEMIX_SNAPSHOT_LAN_CERT_FILE,
  HOUSEMIX_TLS_KEY_FILE: process.env.HOUSEMIX_SNAPSHOT_LAN_KEY_FILE,
  HOUSEMIX_TLS_CERT_PEM: process.env.HOUSEMIX_SNAPSHOT_LAN_CERT_PEM,
  HOUSEMIX_TLS_KEY_PEM: process.env.HOUSEMIX_SNAPSHOT_LAN_KEY_PEM,
}) : null;
delete process.env.HOUSEMIX_SNAPSHOT_LAN_KEY_PEM;
const databaseUrl = resolveLocalDatabase(process.env.DATABASE_URL);
const db = postgres(databaseUrl, { max: 10, idle_timeout: 20, connect_timeout: 5 });
const evidence=evidencePublisher(db,process.env);
try {
  const upgraded = await applySchemaUpgrades(db);
  if (upgraded.length) console.log("House Mix local schema upgraded: " + upgraded.join(", "));
} catch (error) {
  // The real reason goes to the station log (through the host); never the connection string.
  console.warn("House Mix local schema upgrade unavailable: " +
    String(error?.message ?? error).replace(/postgres(?:ql)?:\/\/\S+/gi, "postgres://***").replace(/[\r\n]+/g, " ").slice(0, 300));
}
const telemetry=createTelemetry(db,{onError:()=>console.warn("House Mix local telemetry unavailable")});
const app = express();
if (process.env.HOUSEMIX_HMO_BROWSER_ORIGIN) {
  app.use(localHmoBrowser({origin:process.env.HOUSEMIX_HMO_BROWSER_ORIGIN,deviceKey:process.env.HOUSEMIX_HMO_BROWSER_DEVICE_KEY}));
}
const changeWaiters = new Map();
let waitersCount = 0;
app.disable("x-powered-by");
// A full script carries its blocks and texts; every other body keeps the 64 kB limit.
const smallJson = express.json({ limit: "64kb", strict: true }), scriptJson = express.json({ limit: "1mb", strict: true });
app.use((req, res, next) => (/^\/v1\/programs\/(?:scripts|commercial\/[a-z-]+)\/[^/]+$/.test(req.path) ? scriptJson : smallJson)(req, res, next));
app.use(telemetry.middleware);

const hash = (value) => crypto.createHash("sha256").update(value, "utf8").digest();
const constantTimeEqual = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

app.get("/health", async (_req, res) => {
  try {
    await db`SELECT 1`;
    res.set("X-HouseMix-Local-Process", String(process.pid));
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
               e.consumed_device_id, e.revoked_at, e.created_by, t.slug AS tenant_slug, t.status AS tenant_status
        FROM device_enrollment_tokens e
        JOIN tenants t ON t.id = e.tenant_id
        WHERE e.token_hash = ${hash(enrollment_token)}
        FOR UPDATE OF e
      `;
      if (grants.length !== 1) return { kind: "invalid" };
      const grant = grants[0];
      if (req[lanWorkstationEnrollment] && grant.device_role !== "workstation") return { kind: "invalid" };
      if (grant.tenant_status !== "active" || grant.revoked_at) return { kind: "invalid" };
      if (grant.created_by?.startsWith("primary-device:")) {
        const [issuer] = await snapshotPrimary(tx, grant.tenant_id);
        if (issuer?.id !== grant.created_by.split(":", 3)[1]) return { kind: "invalid" };
      }
      let sourceOwner;
      if (req[lanWorkstationEnrollment]) {
        const [binding] = await tx`SELECT p.source_owner_id FROM housemix_station_imports p
          JOIN housemix_music_imports m ON m.tenant_id = p.tenant_id AND m.source_owner_id = p.source_owner_id
            AND m.source_station_id = p.source_station_id WHERE p.tenant_id = ${grant.tenant_id}`;
        if (!binding) return { kind: "not_ready" };
        sourceOwner = binding.source_owner_id;
      }
      const keyHash = hash(device_key);
      if (grant.consumed_at) {
        if (Date.now() - new Date(grant.consumed_at).getTime() > 86_400_000) return { kind: "invalid" };
        const existing = await tx`
          SELECT id, tenant_id, label, device_role, status
          FROM local_devices
          WHERE tenant_id = ${grant.tenant_id} AND id = ${grant.consumed_device_id}
            AND device_key_hash = ${keyHash} AND status = 'active'
        `;
        return existing.length === 1
          ? { kind: "retry", device: existing[0], tenant_slug: grant.tenant_slug, sourceOwner }
          : { kind: "consumed" };
      }
      if (new Date(grant.expires_at).getTime() <= Date.now()) return { kind: "invalid" };
      if (grant.device_role === "primary_server") {
        // Distinct enrollment tokens can be used concurrently. Serialize on
        // the station so a second token cannot create a second active primary.
        const [station] = await tx`
          SELECT status FROM tenants WHERE id = ${grant.tenant_id} FOR UPDATE
        `;
        if (station?.status !== "active") return { kind: "invalid" };
        const [primary] = await tx`
          SELECT id FROM local_devices
          WHERE tenant_id = ${grant.tenant_id} AND device_role = 'primary_server' AND status = 'active'
          LIMIT 1
        `;
        if (primary) return { kind: "primary_exists" };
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
      return { kind: "created", device: inserted[0], tenant_slug: grant.tenant_slug, sourceOwner };
    });
    if (result.kind === "invalid") return res.status(401).json({ error: "invalid_or_expired_enrollment_token" });
    if (result.kind === "consumed") return res.status(409).json({ error: "enrollment_token_already_used" });
    if (result.kind === "not_ready") return res.status(409).json({ error: "workstation_station_not_ready" });
    if (result.kind === "primary_exists") return res.status(409).json({ error: "station_primary_already_enrolled" });
    return res.status(result.kind === "retry" ? 200 : 201).json({
      device: { ...result.device, tenant_slug: result.tenant_slug, ...(result.sourceOwner ? { source_owner_id: result.sourceOwner } : {}) },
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
    evidence?.observe(req,res);
    next();
  } catch {
    return res.status(503).json({ error: "database_unavailable" });
  }
}

const resolveOperatorSession = registerLocalOperatorRoutes(app, db, authenticateDevice);
await ensureTeam(db).catch(() => console.warn("House Mix team access not prepared"));
let master = null;
// House Mix Online: off until the owner turns it on, in the principal.
const online = process.env.HOUSEMIX_ENABLE_LOCAL_PROGRAMS === "true" && process.env.HOUSEMIX_ENABLE_LOCAL_MUSIC === "true" && process.env.HOUSEMIX_ONLINE !== "false" ? createOnlineStation(db, app, {
  ...(process.env.HOUSEMIX_MASTER_URL ? { url: process.env.HOUSEMIX_MASTER_URL } : {}), attach: attachOnlineRealtime, onError: reason => console.warn("House Mix online: " + reason) }) : null;
registerStationPeople(app, db, authenticateDevice, resolveOperatorSession, { isOnline: (tenant, id) => distribution.devices(tenant).includes(id) });
registerTeamAccess(app, db, authenticateDevice, resolveOperatorSession, {
  online,
  certificate: lanTls?.cert ? crypto.createHash("sha256").update(new crypto.X509Certificate(lanTls.cert).raw).digest("hex") : null,
  pem: lanTls?.cert ? String(lanTls.cert).trim() : null, port,
  isOnline: (tenant, id) => distribution.devices(tenant).includes(id),
});
telemetry.register(app, authenticateDevice);
if(process.env.HOUSEMIX_HMO_GOOGLE_CLIENT_ID)registerLocalGoogleCalendar(app,db,authenticateDevice,resolveOperatorSession,{
  origin:process.env.HOUSEMIX_HMO_BROWSER_ORIGIN,clientId:process.env.HOUSEMIX_HMO_GOOGLE_CLIENT_ID,
  clientSecret:process.env.HOUSEMIX_HMO_GOOGLE_CLIENT_SECRET,storageKey:process.env.HOUSEMIX_HMO_GOOGLE_STORAGE_KEY,
});
const interactivityEnabled = process.env.HOUSEMIX_ENABLE_LOCAL_INTERACTIVITY === "true";
const listenerVotes = interactivityEnabled && process.env.HOUSEMIX_ENABLE_LISTENER_VOTES === "true";
const notifyInteractivity = tenant => {
  for (const wake of changeWaiters.get("interactivity:" + tenant) || []) wake();
};
if (listenerVotes) registerListenerVotes(app, db, authenticateDevice, resolveOperatorSession, {
  onCommitted: notifyInteractivity,
  pairingKey: /^[a-f0-9]{64}$/.test(process.env.HOUSEMIX_LISTENER_PAIRING_KEY ?? "")
    ? Buffer.from(process.env.HOUSEMIX_LISTENER_PAIRING_KEY,"hex") : undefined,
});
if (interactivityEnabled) registerInteractivityRoutes(app, db, authenticateDevice, resolveOperatorSession, {
  listenerVotes,
  isActiveDevice: isActiveRequestDevice,
  waitForChange: (tenant, res, ms) => waitForTenantChange("interactivity:" + tenant, res, ms),
  onCommitted: notifyInteractivity,
});
registerLocalBackupRoutes(app, db, authenticateDevice, resolveOperatorSession);
app.get("/v1/devices/station", authenticateDevice, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    if (!await resolveOperatorSession(req)) return res.status(401).json({ error: "invalid_local_session" });
    const rows = await db`SELECT id, label, device_role FROM local_devices WHERE tenant_id = ${req.device.tenant_id}
      AND status = 'active' AND device_role IN ('primary_server','workstation')
      AND NOT EXISTS (SELECT 1 FROM housemix_device_access b WHERE b.tenant_id = local_devices.tenant_id AND b.device_id = local_devices.id) ORDER BY device_role, created_at, id`;
    const online = new Set(distribution.devices(req.device.tenant_id));
    let rank = 0;
    return res.json({ computers: rows.map(row => ({ id: row.id, label: row.label, primary: row.device_role === "primary_server",
      badge: row.device_role === "primary_server" ? "P" : "S" + ++rank, mine: row.id === req.device.id, online: online.has(row.id) })) });
  } catch { return res.status(503).json({ error: "station_computers_unavailable" }); }
});
app.post("/v1/devices/station/:id/revoke", authenticateDevice, async (req, res) => {
  if (req.device.device_role !== "primary_server") return res.status(403).json({ error: "primary_server_required" });
  try {
    const account = await resolveOperatorSession(req);
    if (!["owner", "admin"].includes(account?.role)) return res.status(403).json({ error: "primary_server_required" });
    const rows = await db`UPDATE local_devices SET status = 'revoked' WHERE tenant_id = ${req.device.tenant_id}
      AND id::text = ${String(req.params.id).toLowerCase()} AND device_role = 'workstation' AND status = 'active' RETURNING id`;
    return res.status(rows.length ? 200 : 404).json({ revoked: rows.length === 1 });
  } catch { return res.status(503).json({ error: "station_computers_unavailable" }); }
});
app.post("/v1/devices/workstation-invites", authenticateDevice, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (req.device.device_role !== "primary_server") return res.status(403).json({ error: "primary_server_required" });
  const token = crypto.randomBytes(32).toString("base64url");
  try {
    const result = await db.begin(async tx => {
      const tenant = req.device.tenant_id;
      const [station] = await tx`SELECT id FROM tenants WHERE id = ${tenant} AND status = 'active' FOR UPDATE`;
      const account = await resolveOperatorSession(req, tx);
      const [primary] = await snapshotPrimary(tx, tenant);
      if (!station || primary?.id !== req.device.id || !["owner", "admin"].includes(account?.role)) return null;
      const [pending] = await tx`SELECT count(*)::int AS total FROM device_enrollment_tokens
        WHERE tenant_id = ${tenant} AND device_role = 'workstation' AND consumed_at IS NULL
          AND revoked_at IS NULL AND expires_at > now()`;
      if (pending.total >= 16) return { limited: true };
      const [grant] = await tx`INSERT INTO device_enrollment_tokens
        (tenant_id, token_hash, device_role, expires_at, created_by)
        VALUES (${tenant}, ${hash(token)}, 'workstation', now() + interval '15 minutes',
          ${`primary-device:${req.device.id}:${account.user_subject}`})
        RETURNING expires_at`;
      return grant;
    });
    if (!result) return res.status(403).json({ error: "workstation_invite_not_authorized" });
    if (result.limited) return res.status(429).json({ error: "workstation_invite_capacity" });
    return res.status(201).json({ enrollment_token: token, expires_at: result.expires_at });
  } catch {
    return res.status(503).json({ error: "workstation_invite_unavailable" });
  }
});
const distribution = createSmartDistribution();
let lastVerifiedBackup = null;
let lastAdsReplay = null;
const programsEnabled = process.env.HOUSEMIX_ENABLE_LOCAL_PROGRAMS === "true";
let programRealtime, lanProgramRealtime, musicRealtime, lanMusicRealtime;
let scriptRealtime, lanScriptRealtime, commercialRealtime, lanCommercialRealtime;
const musicEnabled = process.env.HOUSEMIX_ENABLE_LOCAL_MUSIC === "true";
const musicLanEnabled = process.env.HOUSEMIX_MUSIC_LAN_APPROVED === "true";
if (musicLanEnabled && (!lan || !musicEnabled)) throw new Error("Music LAN requires an approved private TLS listener.");
function wakeMusic(tenant) {
  distribution.publish(tenant, "music");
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
const audience = createAudience(db);
if (programsEnabled) {
  if(process.env.HOUSEMIX_PUBLIC_LOCAL_ADS_APPROVED==="true")registerPublicLocalAds(app,db);
  registerVmixScores(app, db, authenticateDevice, resolveOperatorSession);
  registerVmixKeys(app, db, authenticateDevice, resolveOperatorSession);
  registerVmixView(app, authenticateDevice, resolveOperatorSession);
  registerPresenterSwap(app, db, authenticateDevice, resolveOperatorSession, { changed: tenant => master?.touch(tenant) });
  registerVmixCommand(app, db, authenticateDevice, resolveOperatorSession);
  registerAudience(app, db, authenticateDevice, resolveOperatorSession, audience);
  registerSocial(app, db, authenticateDevice, resolveOperatorSession, process.env.HOUSEMIX_MASTER_URL ? { url: process.env.HOUSEMIX_MASTER_URL } : {});
  registerLinkBioState(app, authenticateDevice, resolveOperatorSession, () => master);
  registerFeedRoute(app, authenticateDevice, resolveOperatorSession);
  registerNewsText(app, db, authenticateDevice, resolveOperatorSession, process.env.HOUSEMIX_MASTER_URL ? { url: process.env.HOUSEMIX_MASTER_URL } : {});
  registerProgramRoutes(app, db, authenticateDevice, resolveOperatorSession,
    (tenant, res, ms) => waitForTenantChange(`programs:${tenant}`, res, ms),
    (tenant) => {
      for (const wake of changeWaiters.get(`programs:${tenant}`) || []) wake();
      distribution.publish(tenant, "programs"); master?.touch(tenant);
    }, distribution, {
      wait:(tenant,res,ms)=>waitForTenantChange(`commercial:${tenant}`,res,ms),
      wake:tenant=>{for(const wake of changeWaiters.get(`commercial:${tenant}`)||[]) wake(); master?.touch(tenant);}
    });
}

app.get("/v1/distribution", authenticateDevice, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    if (!await resolveOperatorSession(req)) return res.status(401).json({ error: "invalid_local_session" });
    const tenant = req.device.tenant_id;
    const [imports] = await db`
      SELECT EXISTS (SELECT 1 FROM housemix_station_imports WHERE tenant_id = ${tenant}) AS "programsImported",
             EXISTS (SELECT 1 FROM housemix_music_imports WHERE tenant_id = ${tenant}) AS "musicImported",
             (SELECT count(*)::int FROM housemix_imported_program_sources WHERE tenant_id = ${tenant}) AS programs,
             (SELECT count(*)::int FROM housemix_imported_presenters WHERE tenant_id = ${tenant}) AS presenters,
             (SELECT count(*)::int FROM housemix_music_source_rows WHERE tenant_id = ${tenant}) AS "musicRows",
             (SELECT count(*)::int FROM housemix_station_media WHERE tenant_id = ${tenant}) AS files
    `;
    const devices = await db`SELECT id, label, device_role FROM local_devices WHERE tenant_id = ${tenant}
      AND status = 'active' AND device_role IN ('primary_server','workstation')
      AND NOT EXISTS (SELECT 1 FROM housemix_device_access b WHERE b.tenant_id = local_devices.tenant_id AND b.device_id = local_devices.id) ORDER BY device_role, created_at, id`;
    const online = new Set(distribution.devices(tenant));
    let rank = 0;
    const computers = devices.map(row => ({ label: row.label, badge: row.device_role === "primary_server" ? "P" : "S" + ++rank,
      primary: row.device_role === "primary_server", mine: row.id === req.device.id, online: online.has(row.id),
      ...distribution.delivered(tenant, row.id) }));
    return res.json({
      computers,
      ...distribution.presence(tenant),
      ...distribution.activity(tenant),
      serverName,
      postgresReady: true,
      imports,
      lastVerifiedBackup: tenant === process.env.HOUSEMIX_BACKUP_TENANT_ID ? lastVerifiedBackup : null,
      lastAdsReplay: tenant === process.env.HOUSEMIX_AUTHORITY_TENANT_ID ? lastAdsReplay : null,
    });
  } catch {
    return res.status(503).json({ error: "distribution_status_unavailable" });
  }
});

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
if (programsEnabled && process.env.HOUSEMIX_AUTHORITY_APPROVED === "true" &&
    process.env.HOUSEMIX_GATEWAY_SCHEDULE_APPROVED === "true") {
  app.get("/v1/gateway/schedule", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.device.device_role !== "primary_server") return res.status(403).json({ error: "gateway_primary_required" });
    const tenantId = req.device.tenant_id;
    try {
      const snapshot = await db.begin("isolation level repeatable read read only", async tx => {
        const [primary] = await snapshotPrimary(tx, tenantId);
        const [authority] = await tx`SELECT plan, epoch::text, frozen FROM housemix_local_authority WHERE tenant_id = ${tenantId}`;
        if (primary?.id !== req.device.id || !authority || authority.frozen ||
            authority.plan !== process.env.HOUSEMIX_AUTHORITY_PLAN) return null;
        const [journal] = await tx`SELECT coalesce(max(sequence), 0)::text AS cursor FROM housemix_program_events WHERE tenant_id = ${tenantId}`;
        const rows = await tx`SELECT id, data FROM housemix_local_programs WHERE tenant_id = ${tenantId}
          AND data->>'estudio' ILIKE '%fm%' AND data->>'ativo' = 'true' AND data->>'deleted_at' IS NULL
          ORDER BY id LIMIT 501`;
        return { tenantId, authorityEpoch: authority.epoch, cursor: journal.cursor, programs: publicSchedule(rows) };
      });
      if (!snapshot || !await isActiveRequestDevice(req)) return res.status(403).json({ error: "gateway_primary_required" });
      res.json(snapshot);
    } catch {
      if (!res.destroyed) res.status(503).json({ error: "gateway_source_unavailable" });
    }
  });
}
// P is the principal; the secondaries are S1, S2… in the order they were linked (same rule as online).
app.get("/v1/me", authenticateDevice, async (req, res) => {
  let badge = req.device.device_role === "primary_server" ? "P" : null;
  if (req.device.device_role === "workstation") {
    try {
      const linked = await db`SELECT id FROM local_devices WHERE tenant_id = ${req.device.tenant_id}
        AND device_role = 'workstation' AND status = 'active'
        AND NOT EXISTS (SELECT 1 FROM housemix_device_access b WHERE b.tenant_id = local_devices.tenant_id AND b.device_id = local_devices.id) ORDER BY created_at, id`;
      const rank = linked.findIndex(row => row.id === req.device.id);
      if (rank >= 0) badge = "S" + (rank + 1);
    } catch { /* The badge never stops the connection. */ }
  }
  res.json({ device: { ...req.device, badge } });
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
      distribution.publishSnapshot(req.device.tenant_id, filename);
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
    const load = () => distribution.readSnapshot(req.device.tenant_id, filename, () => db`
      SELECT o.payload FROM sync_outbox o
      WHERE o.tenant_id = ${req.device.tenant_id} AND o.aggregate_type = ${aggregate} AND o.aggregate_id = ${filename}
        AND o.origin_device_id = (${snapshotPrimary(db, req.device.tenant_id)})
        AND o.created_at >= now() - interval '100 seconds'
        AND o.payload->>'observed_at' >= ${new Date(Date.now() - replicaPolicy.snapshotMaxAge(filename)).toISOString()}
      ORDER BY o.payload->>'observed_at' DESC, o.created_at DESC LIMIT 1
    `);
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
const scriptStream = path => path?.startsWith("/v1/scripts/realtime?");
const musicStream = path => path?.startsWith("/v1/music/realtime?");
const commercialStream = path => path?.startsWith("/v1/commercial/realtime?");
function attachScriptRealtime(listener, allowUpgrade) {
  return attachProgramRealtime(listener, db, authenticateProgramSocket, {
    distribution, allowUpgrade, stream: "scripts", skipPath: path => !scriptStream(path),
    loadEvents: loadScriptEvents, cursorExists: scriptCursorExists, acknowledge: acknowledgeScripts,
  });
}
function attachCommercialRealtime(listener, allowUpgrade) {
  return attachProgramRealtime(listener, db, authenticateProgramSocket, {
    distribution, allowUpgrade, stream: "commercial", skipPath: path => !commercialStream(path),
    loadEvents: loadCommercialEvents, cursorExists: commercialCursorExists, acknowledge: acknowledgeCommercial,
  });
}
// The Locutor and the vMix Control outside the station follow the same live changes, through its tunnel.
function attachOnlineRealtime(listener) {
  const allowUpgrade = listener.allowUpgrade;
  return [attachCommercialRealtime(listener, allowUpgrade), attachScriptRealtime(listener, allowUpgrade),
    attachProgramRealtime(listener, db, authenticateProgramSocket, { distribution, allowUpgrade, skipPath: path => commercialStream(path) || scriptStream(path) || musicStream(path) }),
    attachProgramRealtime(listener, db, authenticateProgramSocket, { distribution, allowUpgrade, stream: "music", skipPath: path => !musicStream(path),
      loadEvents: loadMusicEvents, cursorExists: musicCursorExists, acknowledge: acknowledgeMusic })];
}
if (programsEnabled) {
  commercialRealtime = attachCommercialRealtime(server);
  scriptRealtime = attachScriptRealtime(server);
  programRealtime = attachProgramRealtime(server, db, authenticateProgramSocket, {
    distribution, skipPath: path => commercialStream(path) || scriptStream(path) || (musicEnabled && musicStream(path)),
  });
}
if (musicEnabled) {
  musicRealtime = attachProgramRealtime(server, db, authenticateProgramSocket, { distribution, stream: "music",
    skipPath: path => programsEnabled && !musicStream(path),
    loadEvents: loadMusicEvents, cursorExists: musicCursorExists, acknowledge: acknowledgeMusic,
  });
}
if(process.env.HOUSEMIX_AUTHORITY_APPROVED==="true"){
 const rows=await db`SELECT t.id,a.plan,a.frozen FROM tenants t LEFT JOIN housemix_local_authority a ON a.tenant_id=t.id ORDER BY t.id LIMIT 2`;
 if(rows.length!==1||rows[0].id!==process.env.HOUSEMIX_AUTHORITY_TENANT_ID||rows[0].plan!==process.env.HOUSEMIX_AUTHORITY_PLAN||rows[0].frozen!==false)throw Error("station_authority_not_active");
}
let stopBackup = () => {};
let stopNexo=()=>{};
let stopAdsReplay = () => {};
let stopInteractivityReplay = () => {};
let stopBlitzExpiry = () => {};
let stopMaster = () => {};
let stopVmix = async () => {};
let stopTv = async () => {};
let stopOnline = async () => {};
let stopCleaning = async () => {};
let stopAudience = async () => {};
server.listen(port, host, () => {
  const scheduler = startVmixSchedule(db,process.env).catch(()=>{
    console.error("House Mix vMix scheduler disabled due to invalid configuration");
    return async()=>{};
  });
  stopVmix = async () => (await scheduler)();
  console.log(`House Mix local API listening on ${protocol}://${host}:${port}`);
  // The TV app reads the station through its own read-only listener (the tunnel points here, never at the API).
  if (programsEnabled && musicEnabled && process.env.HOUSEMIX_TV_PUBLIC !== "false") {
    seedKnownChannels(db).catch(() => console.warn("House Mix player channels unavailable"));
    const tv = startTvPublic(db, { port: Number(process.env.HOUSEMIX_TV_PORT || 8791),
      onError: error => console.warn("House Mix TV data unavailable: " + (error?.code ?? "error")) });
    stopTv = tv.stop;
  }
  if (online) { stopOnline = online.stop; void online.start().catch(() => console.warn("House Mix online not started")); }
  if (programsEnabled && musicEnabled) {
    stopCleaning = startMusicCleaning(db, async tenant => { if (await hideBlockedOnAir(db, tenant, null)) wakeMusic(tenant); }).stop;
    // Curiosities shared by all stations and the public Link Bio page. Only the principal runs this server.
    fillTexts(db).catch(() => console.warn("House Mix music texts not prepared")).then(() => {
      if (process.env.HOUSEMIX_MASTER === "false") return;
      master = startMasterSync(db, { ...(process.env.HOUSEMIX_MASTER_URL ? { url: process.env.HOUSEMIX_MASTER_URL } : {}), wake: wakeMusic,
        onError: error => console.warn("House Mix master table: " + String(error?.message ?? error).replace(/[^A-Za-z0-9_ .-]/g, "").slice(0, 80)) });
      stopMaster = master.stop;
    });
  }
  if (programsEnabled) {
    if (process.env.HOUSEMIX_AUDIENCE !== "false") stopAudience = audience.start(() => console.warn("House Mix audience unavailable")).stop;
    storeEmbeddedLogos(db).catch(() => console.warn("House Mix station logo not moved to the image store"));
    stopBlitzExpiry = startBlitzExpiry(db, tenant => {
      distribution.publish(tenant, "commercial");
      for (const wake of changeWaiters.get(`commercial:${tenant}`) || []) wake();
    }, () => console.warn("House Mix Blitz expiration unavailable"),
    process.env.HOUSEMIX_AUTHORITY_APPROVED === "true" ? process.env.HOUSEMIX_AUTHORITY_PLAN : undefined);
  }
  stopNexo=startNexoStream(process.env,db);
  evidence?.start();
  telemetry.start();
  stopBackup = startStationBackup(process.env, databaseUrl, {
    db,
    onError: () => console.warn("House Mix station backup unavailable"),
    onVerified: completedAt => { lastVerifiedBackup = completedAt; },
    stationSlug: async tenant => {
      const [station] = await db`SELECT slug FROM tenants WHERE id = ${tenant} AND status = 'active'`;
      return station?.slug;
    },
  });
  stopAdsReplay=startScheduledAdsReplay(process.env,{
    onError:()=>console.warn("House Mix reserve ADS replay unavailable"),
    onReplay:status=>{lastAdsReplay=status;},
  });
  stopInteractivityReplay=startScheduledInteractivityReplay(process.env,{
    onError:()=>console.warn("House Mix reserve interactivity replay unavailable"),
  });
});
let lanServer;
let stopDiscovery = () => {};
if (lan) {
  lanServer = createSnapshotLanServer({
    tls: lanTls, allows: lan.allows, handle: app, programs: programsLanEnabled, music: musicLanEnabled,
    enrollment: process.env.HOUSEMIX_LAN_WORKSTATION_ENROLLMENT_APPROVED === "true",
    interactivity: interactivityEnabled,
  });
  if (programsLanEnabled) {
    lanCommercialRealtime = attachCommercialRealtime(lanServer, lanServer.allowProgramsUpgrade);
    lanScriptRealtime = attachScriptRealtime(lanServer, lanServer.allowProgramsUpgrade);
    lanProgramRealtime = attachProgramRealtime(lanServer, db, authenticateProgramSocket, {
      distribution,
      allowUpgrade: lanServer.allowProgramsUpgrade,
      skipPath: path => commercialStream(path) || scriptStream(path) || (musicLanEnabled && musicStream(path)),
    });
  }
  if (musicLanEnabled) {
    lanMusicRealtime = attachProgramRealtime(lanServer, db, authenticateProgramSocket, { distribution, stream: "music",
      allowUpgrade: lanServer.allowMusicUpgrade,
      skipPath: path => programsLanEnabled && !musicStream(path),
      loadEvents: loadMusicEvents, cursorExists: musicCursorExists, acknowledge: acknowledgeMusic,
    });
  }
  // A problem on the network never stops the station's own database and screens.
  lanServer.on("error", error => console.warn("House Mix LAN unavailable: " + (error?.code ?? "error")));
  lanServer.listen(port, lan.host, () => {
    if (musicLanEnabled || programsLanEnabled) {
      stopDiscovery = lanDiscovery.advertiseLocalServer({
        host: lan.host, port, allows: lan.allows, key: lanTls.key,
        onError: () => console.warn("House Mix LAN discovery unavailable"),
      });
    }
  });
}
async function shutdown() {
  await stopVmix();
  await stopTv();
  await stopOnline();
  await stopCleaning();
  await stopAudience();
  stopDiscovery();
  stopBackup();
  stopNexo();
  evidence?.stop();
  await telemetry.stop();
  stopAdsReplay();
  stopInteractivityReplay();
  stopBlitzExpiry();
  stopMaster();
  musicRealtime?.close();
  lanMusicRealtime?.close();
  commercialRealtime?.close();
  lanCommercialRealtime?.close();
  scriptRealtime?.close();
  lanScriptRealtime?.close();
  programRealtime?.close();
  lanProgramRealtime?.close();
  server.close();
  lanServer?.close();
  await db.end({ timeout: 5 });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
