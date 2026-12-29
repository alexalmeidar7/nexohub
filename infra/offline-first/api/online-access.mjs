// The House Mix opened from outside the station (housemix.nexobrasil.net), through the station's tunnel. It only exists
// while the owner keeps it on (online-tunnel.mjs) and listens only on this computer: the tunnel is the one that reaches it.
// Each phone or computer waits for the owner's authorization once; then it signs in like any computer of the station,
// tied to that account. The Locutor and the vMix Control outside the station also come this way: the vMix is commanded by
// the principal (vmix-command.mjs), only at the addresses registered in the station.
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { stationRoute } from "./snapshot-lan.mjs";
import { checkOperatorPassword } from "./operator-login.mjs";

export const ONLINE_ORIGIN = "https://housemix.nexobrasil.net";
const hash = value => createHash("sha256").update(value, "utf8").digest();
const outside = path => /^\/v1\/(?:devices|operators\/(?:provision|manage|revoke|renew)|telemetry|team\/(?:hello|join))(?:\/|$)/.test(path);
const entered = Symbol("entered");

export function createOnlineAccess(db, app, { origin = process.env.HOUSEMIX_ONLINE_ORIGIN || ONLINE_ORIGIN, now = Date.now } = {}) {
  const tries = new Map(), budget = new Map(), seen = new Map();
  const count = (map, who, limit, period) => { const list = (map.get(who) ?? []).filter(at => at > now() - period); map.set(who, list); if (map.size > 5000) map.clear(); return list.length >= limit; };
  const answer = (res, status, value) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(value)); };
  const read = req => new Promise((resolve, reject) => { let text = ""; req.setEncoding("utf8"); req.on("data", part => { text += part; if (text.length > 4096) { reject(new Error("large")); req.destroy(); } }); req.on("end", () => { try { resolve(JSON.parse(text)); } catch { reject(new Error("json")); } }); req.on("error", reject); });
  // The page asks this while it waits: only the device's own key, never the password again.
  async function stateOf(key) {
    const [device] = await db`SELECT d.status FROM local_devices d JOIN housemix_device_access b ON b.tenant_id=d.tenant_id AND b.device_id=d.id AND b.kind='online' WHERE d.device_key_hash=${hash(key)}`;
    return !device || device.status === "revoked" ? "refused" : device.status === "active" ? "authorized" : "waiting";
  }
  async function ask(req, res) {
    const { device_key: key } = await read(req);
    if (!/^[A-Za-z0-9_-]{43}$/.test(key ?? "")) return answer(res, 400, { error: "invalid_online_request" });
    return answer(res, 200, { state: await stateOf(key) });
  }
  const mark = authorization => {
    const key = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization ?? "")?.[1];
    if (!key || seen.get(key) > now() - 60_000) return;
    if (seen.size > 500) seen.clear();
    seen.set(key, now());
    db`UPDATE housemix_device_access b SET last_seen_at=now() FROM local_devices d WHERE d.tenant_id=b.tenant_id AND d.id=b.device_id AND b.kind='online' AND d.status='active' AND d.device_key_hash=${hash(key)}`.then(result => { if (!result.count) seen.delete(key); }, () => seen.delete(key));
  };
  async function enter(req, res, who) {
    const { email, password, device_key: key, label } = await read(req);
    if (typeof email !== "string" || email.length > 254 || typeof password !== "string" || !password || password.length > 256 || !/^[A-Za-z0-9_-]{43}$/.test(key ?? "") || typeof label !== "string" || !label.trim() || label.length > 80 || /[\p{Cc}\p{Cf}]/u.test(label)) return answer(res, 400, { error: "invalid_online_request" });
    const mail = "e:" + email.trim().toLowerCase();
    // Counted apart from the login inside the station: nobody outside can lock the owner out of the House Mix.
    if (count(tries, who, 10, 900_000) || count(tries, mail, 20, 900_000)) return answer(res, 429, { error: "online_locked" });
    const [station] = await db`SELECT id FROM tenants WHERE status='active' ORDER BY created_at LIMIT 1`;
    const account = station && await checkOperatorPassword(db, station.id, email, password);
    if (!account) { tries.get(who).push(now()); tries.get(mail).push(now()); return answer(res, 401, { error: "invalid_credentials" }); }
    const state = await db.begin(async tx => {
      await tx`SELECT id FROM tenants WHERE id=${station.id} FOR UPDATE`;
      const [device] = await tx`SELECT d.id,d.status,b.user_subject FROM local_devices d JOIN housemix_device_access b ON b.tenant_id=d.tenant_id AND b.device_id=d.id AND b.kind='online' WHERE d.tenant_id=${station.id} AND d.device_key_hash=${hash(key)}`;
      if (device) return device.user_subject !== account.user_subject || device.status === "revoked" ? "refused" : device.status === "active" ? "authorized" : "waiting";
      const [{ total }] = await tx`SELECT count(*)::int AS total FROM local_devices d JOIN housemix_device_access b ON b.tenant_id=d.tenant_id AND b.device_id=d.id AND b.kind='online' WHERE d.tenant_id=${station.id} AND d.status='pending'`;
      if (total >= 20) return "refused";
      const [created] = await tx`INSERT INTO local_devices(tenant_id,device_key_hash,label,device_role,status) VALUES(${station.id},${hash(key)},${label.trim()},'workstation','pending') RETURNING id`;
      await tx`INSERT INTO housemix_device_access(tenant_id,device_id,kind,user_subject) VALUES(${station.id},${created.id},'online',${account.user_subject})`;
      return "waiting";
    });
    if (state === "refused") return answer(res, 403, { state });
    const [about] = await db`SELECT coalesce(p.data->>'nome',t.display_name) AS name FROM tenants t LEFT JOIN housemix_commercial_records p ON p.tenant_id=t.id AND p.domain='station-profile' AND NOT p.inactive WHERE t.id=${station.id} LIMIT 1`;
    return answer(res, 200, { state, station: about?.name ?? "" });
  }
  const server = createServer((req, res) => {
    const path = req.url?.split("?", 1)[0] ?? "", from = req.headers.origin;
    res.setHeader("Vary", "Origin");
    if (from !== origin) return answer(res, 403, { error: "origin_not_allowed" });
    res.setHeader("Access-Control-Allow-Origin", origin);
    if (req.method === "OPTIONS") { res.writeHead(204, { "Access-Control-Allow-Methods": "GET,POST,PUT", "Access-Control-Allow-Headers": "authorization,content-type,x-housemix-operator-session", "Access-Control-Max-Age": "600" }); return res.end(); }
    const who = String(req.headers["cf-connecting-ip"] ?? "tunel").slice(0, 64);
    if (count(budget, who, 1200, 60_000)) return answer(res, 429, { error: "online_busy" });
    budget.get(who).push(now());
    if (req.method === "POST" && path === "/v1/online/enter") return void enter(req, res, who).catch(() => { if (!res.headersSent) answer(res, 400, { error: "invalid_online_request" }); });
    if (req.method === "POST" && path === "/v1/online/state") return void ask(req, res).catch(() => { if (!res.headersSent) answer(res, 503, { error: "online_unavailable" }); });
    if (outside(path) || !stationRoute(req.method, path)) return answer(res, 404, { error: "not_found" });
    delete req.headers.origin;
    mark(req.headers.authorization);
    app(req, res);
  });
  server.requestTimeout = 60_000; server.headersTimeout = 10_000; server.maxConnections = 256;
  // Live changes for the programs outside: the same gate of the requests, once for each connection.
  server.allowUpgrade = req => {
    if (req[entered]) return true;
    if (req.headers.origin !== origin) return false;
    const who = String(req.headers["cf-connecting-ip"] ?? "tunel").slice(0, 64);
    if (count(budget, who, 1200, 60_000)) return false;
    budget.get(who).push(now());
    delete req.headers.origin; mark(req.headers.authorization);
    return req[entered] = true;
  };
  return server;
}
export function startOnlineAccess(db, app, { port = 8793, onError = () => {}, attach = () => [], ...options } = {}) {
  const server = createOnlineAccess(db, app, options), live = attach(server);
  server.on("error", onError); server.listen(port, "127.0.0.1");
  return { stop: () => new Promise(resolve => { for (const item of live) item?.close?.(); server.closeAllConnections?.(); server.close(() => resolve()); }) };
}
