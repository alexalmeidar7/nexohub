// Team access: Locutor, Recepção, Produção, Comercial, OPEC, vMix Control and Player are born ready, each one with its
// e-mail and its own password, which the owner reads and changes in the principal. A new computer enters the station with
// e-mail and password only: both sides prove that they know the password, over the certificate each one is really seeing,
// and it does not travel before the principal is proved.
import { createHash, createHmac, randomBytes, randomInt, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { lanWorkstationEnrollment } from "./snapshot-lan.mjs";
import { teamPassword } from "./operator-login.mjs";
import { hashOperatorPassword, verifierParts, verifyOperatorPassword } from "./local-operator-password.mjs";

const scrypt = promisify(scryptCallback);
export const DOMAIN = "housemix.net";
export const TEAM = Object.freeze({
  locutor: ["musica", "noticias", "telapromo", "testemunhais"],
  recepcao: ["fans", "agenda", "promocoes", "ouvintes", "atendimento"],
  producao: ["apresentadores", "programas", "ouvintes", "previsao", "noticias", "musica", "agenda", "broadcast", "cenario", "batalha", "enquete", "cortevideo"],
  comercial: ["testemunhais", "promocoes", "configtelapromo", "telapromo", "shopping", "propostas", "logos", "preroll"],
  opec: ["testemunhais", "promocoes", "configtelapromo", "telapromo", "shopping", "propostas", "logos", "preroll"],
  // The separate programs of the Downloads page.
  vmix: ["vmix", "telapromo"],
  player: ["player"],
});
export const teamSubject = profile => "equipe:" + profile;
export const teamProfile = subject => typeof subject === "string" && subject.startsWith("equipe:") && Object.hasOwn(TEAM, subject.slice(7)) ? subject.slice(7) : null;
export const teamEmail = (profile, slug) => `${profile}.${String(slug).toLowerCase().replace(/[^a-z0-9]/g, "")}@${DOMAIN}`;
/** "INTERATIVA FM 94.9" → "interativafm". Only for a station whose code is not readable; the old e-mail keeps working (operator-login.mjs). */
export function shortName(name, slug) {
  const code = String(slug).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!/^radio[0-9a-f]{12,}$/.test(code)) return code;
  const words = String(name ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\b\d+(?:[.,]\d+)?(?:\s*fm)?\s*$/, match => /fm/.test(match) ? " fm" : "").replace(/[^a-z0-9]/g, "").slice(0, 24);
  return words.length >= 4 && !/^(?:radio|radiofm|emissora|housemix)$/.test(words) && !/\d{5}/.test(String(name)) ? words : code;
}
const OLD_KEY = /^[2-9A-HJ-NP-Z]{8}$/;
const WORDS = "Antena Aurora Balcao Baile Bolero Cacau Canela Cidade Coral Correio Estrela Farol Festa Girassol Grade Horta Ipanema Jardim Jornal Lagoa Laranja Lenha Limao Lua Madeira Manga Mesa Morena Musica Navio Noite Onda Palco Pandeiro Papagaio Pauta Pedra Ponte Praia Primavera Quintal Recado Rede Rio Rosa Sabado Samba Sereno Sertao Sino Sol Tambor Tarde Trilha Varanda Vento Verao Viola Vitrola Violeta".split(" ").filter(word => word.length >= 4);
/** "Balcao-2846": easy to say by telephone. */
export const newPassword = () => `${WORDS[randomInt(WORDS.length)]}-${randomInt(1000, 10000)}`;
const MODULE = /^[a-z][a-z0-9_:-]{1,40}$/;

// What each function may change. Reading stays open: the screens need the station's programs, logos and song.
const WRITES = {
  presenters: ["apresentadores"], agenda: ["agenda", "blitz"], blitz: ["blitz", "agenda"], clients: ["logos", "clientes"], citations: ["testemunhais"],
  promotions: ["promocoes"], campaigns: ["preroll"], "ads-categories": ["preroll"], broadcast: ["broadcast"], "studio-web": ["cenario"], "studio-images": ["cenario"],
  teleprompters: ["tp"], "promo-screen": ["configtelapromo"], "poll-history": ["enquete"], "battle-history": ["batalha"], "quiz-history": ["quiz"],
  "sorteio-premios": ["sorteios"], "sorteio-sorteios": ["sorteios"], "sorteio-premio-programas": ["sorteios"], ouvintes: ["ouvintes"], channels: ["playerconfig"],
  "vmix-connections": ["vmix"], "vmix-buttons": ["vmix"], "vmix-presets": ["vmix"],
  "station-content": ["site", "atendimento", "redessociais", "noticias"], "station-settings": ["previsao", "cenario", "linkbio", "noticias"],
};
export function teamMayWrite(modules, method, path) {
  const has = list => list.some(name => modules.includes(name));
  if (method === "GET" || method === "HEAD") return true;
  if (/^\/v1\/(?:operators\/(?:login|logout|resume)|telemetry\/|programs\/(?:changes\/checkpoint|blitz-expiry|commercial\/media)$)/.test(path)) return true;
  const domain = /^\/v1\/programs\/commercial\/([a-z-]+)\//.exec(path)?.[1];
  if (domain) return Object.hasOwn(WRITES, domain) && has(WRITES[domain]);
  if (/^\/v1\/programs\/(?:scripts\/|news-text$)/.test(path)) return has(["noticias"]);
  if (path === "/v1/programs/feed") return has(["noticias", "broadcast", "cenario", "previsao"]);
  if (/^\/v1\/programs\/(?:vmix-keys|presenter-swap)$/.test(path)) return has(["telapromo", "vmix"]);
  if (path === "/v1/programs/social") return has(["redessociais"]);
  if (path === "/v1/programs/linkbio-publish") return has(["linkbio"]);
  if (/^\/v1\/programs\/(?:vmix-clicks|vmix-command|vmix-view|vmix-keys\/.+)$/.test(path)) return has(["vmix"]);
  if (/^\/v1\/programs\/teleprompter-/.test(path)) return has(["tp", "noticias"]);
  if (/^\/v1\/programs\/[a-f0-9-]{36}$/i.test(path)) return has(["programas"]);
  if (/^\/v1\/music\//.test(path)) return has(["musica"]);
  if (/^\/v1\/interactivity\/activities\/[a-f0-9-]{36}(?:\/import)?$/i.test(path)) return has(["enquete", "batalha", "quiz"]);
  if (/^\/v1\/interactivity\//.test(path)) return has(["enquete", "batalha", "quiz", "telapromo"]);
  return false;
}

/** The journalism function shares the store of the site: it only changes its own records. */
export const teamMayKeep = (modules, ...kinds) => !modules || ["site", "atendimento", "redessociais"].some(name => modules.includes(name)) || kinds.filter(Boolean).every(kind => String(kind).startsWith("news_"));

export async function ensureTeam(db) {
  for (const { id, slug, name } of await db`SELECT id,slug,display_name AS name FROM tenants WHERE status='active' LIMIT 5`) {
    const [station] = await db`SELECT data->>'nome' AS nome FROM housemix_commercial_records WHERE tenant_id=${id} AND domain='station-profile' AND NOT inactive LIMIT 1`;
    for (const [profile, modules] of Object.entries(TEAM)) {
      await db`INSERT INTO housemix_team_access(tenant_id,profile,access_key,salt,modules) VALUES(${id},${profile},${newPassword()},${randomBytes(16).toString("hex")},${db.array(modules)}::text[]) ON CONFLICT DO NOTHING`;
      const [old] = await db`SELECT access_key FROM housemix_team_access WHERE tenant_id=${id} AND profile=${profile}`;
      if (OLD_KEY.test(old.access_key)) await db`UPDATE housemix_team_access SET access_key=${newPassword()},salt=${randomBytes(16).toString("hex")},updated_at=now() WHERE tenant_id=${id} AND profile=${profile} AND access_key=${old.access_key}`;
      // The password is in housemix_team_access: the login looks for it there (operator-login.mjs).
      await db`INSERT INTO local_operator_accounts(tenant_id,user_subject,email,password_verifier,role,status) VALUES(${id},${teamSubject(profile)},${teamEmail(profile, slug)},'station','operator','active')
        ON CONFLICT (tenant_id,user_subject) DO NOTHING`;
      const short = teamEmail(profile, shortName(station?.nome || name, slug));
      if (short !== teamEmail(profile, slug)) await db`UPDATE local_operator_accounts o SET email=${short} WHERE tenant_id=${id} AND user_subject=${teamSubject(profile)} AND email=${teamEmail(profile, slug)}
        AND NOT EXISTS(SELECT 1 FROM local_operator_accounts x WHERE x.tenant_id=o.tenant_id AND x.email=${short})`;
    }
  }
}

const sha = value => createHash("sha256").update(value).digest("hex");
const mac = (secret, side, parts) => createHmac("sha256", secret).update(JSON.stringify([side, ...parts])).digest();
export const deriveKey = (key, salt) => scrypt(teamPassword(key), Buffer.from(salt, "hex"), 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
export const transcript = ({ nonce, certificate, email, deviceKey, label }) => ["housemix-equipe-2", nonce, certificate, email, sha(deviceKey), label];

export function registerTeamAccess(app, db, authenticateDevice, resolveSession, { certificate = null, pem = null, port = 8787, now = Date.now, isOnline = () => false, online = null } = {}) {
  const nonces = new Map(), failures = new Map(), secrets = new Map();
  const locked = who => { const list = (failures.get(who) ?? []).filter(at => at > now() - 600_000); failures.set(who, list); return list.length >= 8; };
  const failed = who => failures.get(who)?.push(now());
  // Who is this e-mail: a function of the team (its password or the owner's) or an account of the station itself.
  const find = async email => {
    const profile = /^([a-z]+)\./.exec(email)?.[1], team = profile && Object.hasOwn(TEAM, profile) && email.endsWith("@" + DOMAIN);
    if (!team) {
      const [row] = await db`SELECT o.tenant_id,o.user_subject,o.password_verifier,t.slug FROM local_operator_accounts o JOIN tenants t ON t.id=o.tenant_id
        WHERE o.email=${email} AND o.status='active' AND t.status='active' AND o.user_subject NOT LIKE 'equipe:%' LIMIT 1`;
      const parts = row && verifierParts(row.password_verifier);
      return parts ? { tenant: row.tenant_id, slug: row.slug, subject: row.user_subject, profile: null, offers: [{ kind: "station", ...parts }] } : null;
    }
    const [row] = await db`SELECT a.tenant_id,a.profile,a.access_key,a.salt,t.slug FROM housemix_team_access a JOIN tenants t ON t.id=a.tenant_id
      JOIN local_operator_accounts o ON o.tenant_id=a.tenant_id AND o.user_subject=${teamSubject(profile)} AND o.status='active'
      WHERE a.profile=${profile} AND (o.email=${email} OR ${email}=a.profile||'.'||regexp_replace(lower(t.slug),'[^a-z0-9]','','g')||${"@" + DOMAIN}) AND t.status='active' LIMIT 1`;
    if (!row) return null;
    const slot = row.tenant_id + row.profile, version = row.access_key + row.salt;
    if (secrets.get(slot)?.version !== version) secrets.set(slot, { version, secret: await deriveKey(row.access_key, row.salt) });
    const owners = await db`SELECT password_verifier FROM local_operator_accounts WHERE tenant_id=${row.tenant_id} AND role='owner' AND status='active' ORDER BY created_at LIMIT 2`;
    return { tenant: row.tenant_id, slug: row.slug, subject: teamSubject(row.profile), profile: row.profile,
      offers: [{ kind: "team", salt: row.salt, secret: secrets.get(slot).secret }, ...owners.flatMap(owner => { const parts = verifierParts(owner.password_verifier); return parts ? [{ kind: "station", ...parts }] : []; })] };
  };
  const text = (value, max) => typeof value === "string" && value.trim() && value.length <= max && !/[\p{Cc}\p{Cf}]/u.test(value) ? value.trim() : null;
  app.post("/v1/team/hello", (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!certificate || !req[lanWorkstationEnrollment]) return res.status(404).end();
    for (const [nonce, item] of nonces) if (item.until < now()) nonces.delete(nonce);
    if (nonces.size >= 64) return res.status(429).json({ error: "team_busy" });
    const nonce = randomBytes(24).toString("base64url"), email = text(req.body?.email, 254)?.toLowerCase() ?? "";
    // An unknown e-mail gets an answer of the same shape: nobody learns from here which accounts exist.
    const until = now() + 120_000, fake = kind => ({ kind, salt: sha("sem-acesso:" + kind + email).slice(0, 32) });
    find(email).then(row => { nonces.set(nonce, { until });
      res.json({ nonce, version: 2, offers: row ? row.offers.map(({ kind, salt }) => ({ kind, salt })) : /^(?:locutor|recepcao|producao|comercial|opec|vmix|player)\./.test(email) && email.endsWith("@" + DOMAIN) ? [fake("team"), fake("station")] : [fake("station")] }); }, () => res.status(503).json({ error: "team_unavailable" }));
  });
  app.post("/v1/team/join", async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!certificate || !req[lanWorkstationEnrollment]) return res.status(404).end();
    const email = text(req.body?.email, 254)?.toLowerCase(), label = text(req.body?.label, 120), { nonce, device_key: deviceKey, proofs } = req.body ?? {};
    if (!email || !label || typeof nonce !== "string" || !Array.isArray(proofs) || !proofs.length || proofs.length > 3 || !proofs.every(proof => typeof proof === "string" && /^[A-Za-z0-9_-]{43}$/.test(proof)) || !/^[A-Za-z0-9_-]{43}$/.test(deviceKey ?? "")) return res.status(400).json({ error: "invalid_team_request" });
    const item = nonces.get(nonce); nonces.delete(nonce);
    if (!item || item.until < now()) return res.status(409).json({ error: "team_expired" });
    if (locked(email)) return res.status(429).json({ error: "team_locked" });
    try {
      const row = await find(email), parts = transcript({ nonce, certificate, email, deviceKey, label });
      const used = row?.offers.find((offer, at) => { const given = Buffer.from(proofs[at] ?? "", "base64url"), expected = mac(offer.secret, "computador", parts); return given.length === expected.length && timingSafeEqual(given, expected); });
      if (!used) { failed(email); return res.status(401).json({ error: "team_refused" }); }
      const device = await db.begin(async tx => {
        const [binding] = await tx`SELECT p.source_owner_id AS owner FROM housemix_station_imports p JOIN housemix_music_imports m ON m.tenant_id=p.tenant_id AND m.source_owner_id=p.source_owner_id WHERE p.tenant_id=${row.tenant}`;
        if (!binding) return null;
        const [created] = await tx`INSERT INTO local_devices(tenant_id,device_key_hash,label,device_role,status) VALUES(${row.tenant},${createHash("sha256").update(deviceKey).digest()},${label},'workstation','active') RETURNING id`;
        // A computer of the whole station opens any account of it, as the ones linked by code always did.
        if (row.profile) await tx`INSERT INTO housemix_device_access(tenant_id,device_id,kind,user_subject) VALUES(${row.tenant},${created.id},'team',${row.subject})`;
        await tx`INSERT INTO local_audit_events(tenant_id,device_id,event_type,entity_type,entity_id,details) VALUES(${row.tenant},${created.id},'device.enrolled','device',${created.id},${tx.json({ team: row.profile, label })})`;
        return { tenant: row.tenant, slug: row.slug, sourceOwner: binding.owner, profile: row.profile };
      });
      if (!device) return res.status(409).json({ error: "workstation_station_not_ready" });
      failures.delete(email);
      return res.status(201).json({ device, offer: row.offers.indexOf(used), proof: mac(used.secret, "principal", [...parts, device.tenant, device.sourceOwner, device.slug]).toString("base64url") });
    } catch { return res.status(503).json({ error: "team_unavailable" }); }
  });

  // A team account only changes what its functions allow, whatever the screen shows.
  app.use(["/v1/programs", "/v1/music", "/v1/interactivity"], async (req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD" || !req.get("x-housemix-operator-session")) return next();
    try {
      const [row] = await db`SELECT o.user_subject,a.modules FROM local_operator_sessions s JOIN local_operator_accounts o ON o.tenant_id=s.tenant_id AND o.user_subject=s.user_subject
        LEFT JOIN housemix_team_access a ON a.tenant_id=o.tenant_id AND 'equipe:'||a.profile=o.user_subject
        WHERE s.session_hash=${createHash("sha256").update(req.get("x-housemix-operator-session")).digest()} AND s.user_subject LIKE 'equipe:%' LIMIT 1`;
      if (row && !teamMayWrite(row.modules ?? [], req.method, req.baseUrl + req.path)) return res.status(403).json({ error: "team_write_forbidden" });
      if (row) req.teamModules = row.modules ?? [];
      next();
    } catch { res.status(503).json({ error: "database_unavailable" }); }
  });

  app.get("/v1/team/me", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const account = await resolveSession(req);
      if (!account) return res.status(401).json({ error: "invalid_local_session" });
      const profile = teamProfile(account.user_subject);
      if (!profile) return res.json({ team: null });
      const [row] = await db`SELECT modules FROM housemix_team_access WHERE tenant_id=${req.device.tenant_id} AND profile=${profile}`;
      return res.json({ team: { profile, modules: row?.modules ?? [] } });
    } catch { return res.status(503).json({ error: "team_unavailable" }); }
  });
  // What a program needs to work inside and outside the station: the identity of the principal in the network and the
  // address of the station on the internet, when the owner has it on.
  app.get("/v1/team/link", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const account = await resolveSession(req);
      if (!account) return res.status(401).json({ error: "invalid_local_session" });
      const [row] = await db`SELECT t.slug,p.source_owner_id AS owner FROM tenants t JOIN housemix_station_imports p ON p.tenant_id=t.id WHERE t.id=${req.device.tenant_id}`;
      if (!row) return res.status(409).json({ error: "workstation_station_not_ready" });
      const state = online ? await online.status(req.device.tenant_id) : null;
      return res.json({ tenant: req.device.tenant_id, slug: row.slug, sourceOwner: row.owner, team: teamProfile(account.user_subject), certificate: pem, port, host: state?.host ?? null });
    } catch { return res.status(503).json({ error: "team_unavailable" }); }
  });
  const owner = handler => [authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const account = await resolveSession(req);
      if (!account) return res.status(401).json({ error: "invalid_local_session" });
      const [bound] = await db`SELECT kind FROM housemix_device_access WHERE tenant_id=${req.device.tenant_id} AND device_id=${req.device.id}`;
      if (!["owner", "admin"].includes(account.role) || bound) return res.status(403).json({ error: "operator_management_required" });
      return await handler(req, res, req.device.tenant_id, account);
    } catch { return res.status(503).json({ error: "team_unavailable" }); }
  }];
  app.get("/v1/team", ...owner(async (_req, res, tenant) => {
    // A station loaded after the server started gets its accesses now.
    await ensureTeam(db);
    const rows = await db`SELECT a.profile,a.access_key,a.modules,o.email FROM housemix_team_access a JOIN local_operator_accounts o ON o.tenant_id=a.tenant_id AND o.user_subject='equipe:'||a.profile WHERE a.tenant_id=${tenant}`;
    const devices = await db`SELECT d.id,d.label,d.status,d.created_at,b.last_seen_at,b.kind,b.user_subject,o.email FROM housemix_device_access b JOIN local_devices d ON d.tenant_id=b.tenant_id AND d.id=b.device_id
      LEFT JOIN local_operator_accounts o ON o.tenant_id=b.tenant_id AND o.user_subject=b.user_subject WHERE b.tenant_id=${tenant} AND d.status<>'revoked' ORDER BY d.created_at LIMIT 200`;
    const seen = row => ({ id: row.id, label: row.label, online: isOnline(tenant, row.id), since: row.created_at });
    const order = Object.keys(TEAM);
    return res.json({ online: online ? await online.status(tenant) : null,
      profiles: rows.sort((a, b) => order.indexOf(a.profile) - order.indexOf(b.profile)).map(row => ({ profile: row.profile, email: row.email, password: row.access_key, modules: row.modules,
        computers: devices.filter(d => d.kind === "team" && d.user_subject === teamSubject(row.profile)).map(seen) })),
      devices: devices.filter(d => d.kind === "online").map(d => ({ ...seen(d), email: d.email, waiting: d.status === "pending", used: d.last_seen_at })) });
  }));
  app.put("/v1/team/online", ...owner(async (req, res, tenant) => {
    if (!online || typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "invalid_online_request" });
    return res.json(await online.set(tenant, req.body.enabled));
  }));
  app.put("/v1/team/:profile", ...owner(async (req, res, tenant) => {
    const { modules } = req.body ?? {};
    if (!Object.hasOwn(TEAM, req.params.profile) || !Array.isArray(modules) || modules.length > 80 || !modules.every(name => typeof name === "string" && MODULE.test(name))) return res.status(400).json({ error: "invalid_team_modules" });
    await db`UPDATE housemix_team_access SET modules=${db.array([...new Set(modules)])}::text[],updated_at=now() WHERE tenant_id=${tenant} AND profile=${req.params.profile}`;
    return res.json({ ok: true });
  }));
  // The password of a function, or the one of the whole station. The computers already connected go on open.
  app.post("/v1/team/:profile/password", ...owner(async (req, res, tenant, account) => {
    const { password, current } = req.body ?? {}, { profile } = req.params;
    if (profile === "radio") {
      if (typeof password !== "string" || password.length < 10 || password.length > 128) return res.status(400).json({ error: "invalid_new_password" });
      const [mine] = await db`SELECT password_verifier FROM local_operator_accounts WHERE tenant_id=${tenant} AND user_subject=${account.user_subject} AND status='active'`;
      if (locked("senha:" + tenant)) return res.status(429).json({ error: "team_locked" });
      if (!mine || !await verifyOperatorPassword(current, mine.password_verifier)) { failed("senha:" + tenant); return res.status(403).json({ error: "wrong_current_password" }); }
      await db`UPDATE local_operator_accounts SET password_verifier=${await hashOperatorPassword(password)},failed_attempts=0,locked_until=NULL WHERE tenant_id=${tenant} AND user_subject=${account.user_subject}`;
      return res.json({ ok: true });
    }
    if (!Object.hasOwn(TEAM, profile)) return res.status(400).json({ error: "invalid_team_profile" });
    const next = password === undefined ? newPassword() : text(password, 64);
    if (!next || teamPassword(next).length < 8) return res.status(400).json({ error: "invalid_new_password" });
    await db`UPDATE housemix_team_access SET access_key=${next},salt=${randomBytes(16).toString("hex")},updated_at=now() WHERE tenant_id=${tenant} AND profile=${profile}`;
    return res.json({ ok: true, password: next });
  }));
  app.post("/v1/team/devices/:id/:action", ...owner(async (req, res, tenant) => {
    const { id, action } = req.params;
    if (!/^[a-f0-9-]{36}$/i.test(id) || !["approve", "remove"].includes(action)) return res.status(400).json({ error: "invalid_team_device" });
    const rows = await db`UPDATE local_devices d SET status=${action === "approve" ? "active" : "revoked"} FROM housemix_device_access b WHERE b.tenant_id=d.tenant_id AND b.device_id=d.id AND d.tenant_id=${tenant} AND d.id=${id}
      AND (${action === "remove"} OR (d.status='pending' AND b.kind='online')) RETURNING d.id`;
    if (action === "remove" && rows.length) await db`UPDATE local_operator_sessions SET revoked_at=now() WHERE tenant_id=${tenant} AND device_id=${id} AND revoked_at IS NULL`;
    return res.status(rows.length ? 200 : 404).json({ ok: rows.length === 1 });
  }));
}
