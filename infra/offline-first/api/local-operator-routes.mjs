import crypto from "node:crypto";
import { hashOperatorPassword, verifyOperatorPassword, normalizeOperatorEmail } from "./local-operator-password.mjs";
import { operatorLogin } from "./operator-login.mjs";

const digest = (s) => crypto.createHash("sha256").update(s, "utf8").digest();
const SESSION_HOURS = 12;
// The station computer stays on for days: sessions opened by its remembered login last 30 days and are
// extended while in use, so nothing stops on air because a session expired.
const STATION_HOURS = 30 * 24;

function validSubject(subject) {
  return typeof subject === "string" && subject.length >= 1 && subject.length <= 160;
}
function publicUser(row) {
  return { subject: row.user_subject, email: row.email, role: row.role, status: row.status };
}

/**
 * Local-only auth endpoints. The existing network-config module still rejects
 * LAN/public binding. Client devices must enroll before these calls.
 * This is not a Supabase JWT and must never be presented as one.
 */
export function registerLocalOperatorRoutes(app, db, authenticateDevice) {
  app.post("/v1/operators/provision", authenticateDevice, async (req, res) => {
    if (req.device.device_role !== "primary_server") {
      return res.status(403).json({ error: "primary_server_required" });
    }
    const { subject, password, role, email: rawEmail } = req.body || {};
    if (!validSubject(subject) || !["owner", "admin", "operator", "viewer"].includes(role)) {
      return res.status(400).json({ error: "invalid_operator" });
    }
    let email, verifier;
    try {
      email = normalizeOperatorEmail(rawEmail);
      verifier = await hashOperatorPassword(password);
    } catch {
      return res.status(400).json({ error: "invalid_operator" });
    }
    try {
      const result = await db`
        INSERT INTO local_operator_accounts
          (tenant_id, user_subject, email, password_verifier, role, status, updated_at)
        VALUES (${req.device.tenant_id}, ${subject}, ${email}, ${verifier}, ${role}, 'active', now())
        ON CONFLICT (tenant_id, user_subject) DO NOTHING
        RETURNING user_subject, email, role, status
      `;
      if (!result.length) return res.status(409).json({ error: "operator_already_exists" });
      return res.status(201).json({ user: publicUser(result[0]) });
    } catch {
      return res.status(500).json({ error: "operator_provision_failed" });
    }
  });

  app.post("/v1/operators/login", authenticateDevice, async (req, res) => {
    const { email, password, remember } = req.body || {};
    try {
      const result = await operatorLogin(db, { tenantId: req.device.tenant_id, deviceId: req.device.id, email, password, remember: remember === true });
      res.set("Cache-Control", "no-store");
      // The reason (never the password) goes back to the desktop for its log; the screen shows one message.
      if (result.locked) return res.status(429).json({ error: "local_login_locked", reason: result.reason });
      if (!result.ok) return res.status(401).json({ error: result.reason === "other_access" ? "team_other_access" : "invalid_credentials", reason: result.reason });
      const { ok: _ok, ...body } = result;
      return res.json({ authenticated: true, local: true, ...body });
    } catch {
      return res.status(503).json({ error: "local_auth_unavailable" });
    }
  });

  const resolveSession = async (req, sql = db) => {
    const token = req.get("x-housemix-operator-session");
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{40,64}$/.test(token)) return null;
    const rows = await sql`
      SELECT a.user_subject, a.email, a.role, a.status,
        (s.expires_at > now() + interval '1 day' AND s.expires_at < now() + (${STATION_HOURS - 24} * interval '1 hour')) AS renewable
      FROM local_operator_sessions s
      JOIN local_operator_accounts a ON a.tenant_id = s.tenant_id AND a.user_subject = s.user_subject
      WHERE s.tenant_id = ${req.device.tenant_id}
        AND s.device_id = ${req.device.id}
        AND s.session_hash = ${digest(token)}
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
        AND a.status = 'active'
      LIMIT 1
    `;
    if (rows[0] && rows[0].renewable) {
      // At most once a day; includes the remembered login of the same account on this computer.
      await sql`UPDATE local_operator_sessions SET expires_at = now() + (${STATION_HOURS} * interval '1 hour')
        WHERE tenant_id = ${req.device.tenant_id} AND device_id = ${req.device.id} AND user_subject = ${rows[0].user_subject}
          AND revoked_at IS NULL AND expires_at > now() + interval '1 day'
          AND expires_at < now() + (${STATION_HOURS - 24} * interval '1 hour')`;
    }
    if(rows[0]&&req.path)req.operatorVerified=true;
    return rows[0] || null;
  };

  // A new station session from the remembered token (same account, same device), without the password.
  app.post("/v1/operators/resume", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const result = await db.begin(async (tx) => {
        const account = await resolveSession(req, tx);
        if (!account) return null;
        const token = crypto.randomBytes(32).toString("base64url");
        await tx`
          INSERT INTO local_operator_sessions
            (tenant_id, session_hash, user_subject, device_id, expires_at)
          VALUES
            (${req.device.tenant_id}, ${digest(token)}, ${account.user_subject}, ${req.device.id},
             now() + (${STATION_HOURS} * interval '1 hour'))
        `;
        return { token, user: publicUser(account) };
      });
      if (!result) return res.status(401).json({ error: "invalid_local_session" });
      return res.json({ authenticated: true, local: true, ...result });
    } catch {
      return res.status(503).json({ error: "local_auth_unavailable" });
    }
  });

  app.get("/v1/operators/session", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const account = await resolveSession(req);
      if (!account) return res.status(401).json({ error: "invalid_local_session" });
      return res.json({ authenticated: true, local: true, user: publicUser(account) });
    } catch {
      return res.status(503).json({ error: "local_auth_unavailable" });
    }
  });

  const isCurrentPrimary = async (req, sql) => {
    const [primary] = await sql`SELECT id FROM local_devices
      WHERE tenant_id = ${req.device.tenant_id} AND status = 'active' AND device_role = 'primary_server'
      ORDER BY created_at, id LIMIT 1 FOR SHARE`;
    return primary?.id === req.device.id;
  };

  app.get("/v1/operators/manage", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const after = req.query.after ?? "";
    if (after !== "" && !validSubject(after)) return res.status(400).json({ error: "invalid_operator_cursor" });
    try {
      if (req.device.device_role !== "primary_server" || !await isCurrentPrimary(req, db)) {
        return res.status(403).json({ error: "primary_server_required" });
      }
      const actor = await resolveSession(req);
      if (!actor) return res.status(401).json({ error: "invalid_local_session" });
      if (!["owner", "admin"].includes(actor.role)) {
        return res.status(403).json({ error: "operator_management_required" });
      }
      const rows = await db`SELECT user_subject, email, role, status FROM local_operator_accounts
        WHERE tenant_id = ${req.device.tenant_id} AND status = 'active'
          AND user_subject <> ${actor.user_subject} AND user_subject > ${after} AND user_subject NOT LIKE 'equipe:%'
          AND (${actor.role} = 'owner' OR role IN ('operator', 'viewer'))
        ORDER BY user_subject LIMIT 51`;
      const users = rows.slice(0, 50).map(publicUser);
        const devices = after ? undefined : await db`
          SELECT d.label, d.device_role AS role, count(s.device_id)::int AS sessions
          FROM local_devices d LEFT JOIN local_operator_sessions s
            ON s.device_id=d.id AND s.tenant_id=d.tenant_id
            AND s.revoked_at IS NULL AND s.expires_at>now()
          WHERE d.tenant_id=${req.device.tenant_id} AND d.status='active'
          GROUP BY d.id,d.label,d.device_role ORDER BY d.label,d.id`;
        return res.json({ users, devices, next: rows.length > 50 ? users.at(-1).subject : null });
    } catch {
      return res.status(503).json({ error: "local_auth_unavailable" });
    }
  });

  app.post("/v1/operators/revoke", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.device.device_role !== "primary_server") {
      return res.status(403).json({ error: "primary_server_required" });
    }
    const { subject } = req.body || {};
    if (!validSubject(subject)) return res.status(400).json({ error: "invalid_operator" });

    const tenantId = req.device.tenant_id;
    try {
      const result = await db.begin(async tx => {
        const [tenant] = await tx`SELECT id FROM tenants WHERE id = ${tenantId} AND status = 'active' FOR UPDATE`;
        if (!tenant) return { status: 403, error: "primary_server_required" };
        if (!await isCurrentPrimary(req, tx)) return { status: 403, error: "primary_server_required" };
        const actor = await resolveSession(req, tx);
        if (!actor) return { status: 401, error: "invalid_local_session" };
        if (!["owner", "admin"].includes(actor.role) || actor.user_subject === subject) {
          return { status: 403, error: "operator_management_required" };
        }
        const [target] = await tx`SELECT user_subject, email, role, status FROM local_operator_accounts
          WHERE tenant_id = ${tenantId} AND user_subject = ${subject} FOR UPDATE`;
        if (!target) return { status: 404, error: "operator_not_found" };
        if (actor.role === "admin" && !["operator", "viewer"].includes(target.role)) {
          return { status: 403, error: "operator_management_required" };
        }
        if (target.status === "active") {
          await tx`UPDATE local_operator_accounts SET status = 'disabled', updated_at = now()
            WHERE tenant_id = ${tenantId} AND user_subject = ${subject}`;
        }
        await tx`UPDATE local_operator_sessions SET revoked_at = now()
          WHERE tenant_id = ${tenantId} AND user_subject = ${subject} AND revoked_at IS NULL`;
        return { status: 200, user: publicUser({ ...target, status: "disabled" }) };
      });
      if (result.error) return res.status(result.status).json({ error: result.error });
      return res.json({ user: result.user });
    } catch {
      return res.status(503).json({ error: "local_auth_unavailable" });
    }
  });

  // Optional renewal only for an already valid local primary session. No
  // password is retained; revoked/expired sessions cannot be revived.
  if(process.env.HOUSEMIX_PRIMARY_SESSION_RENEWAL_APPROVED==="true"){
    app.post("/v1/operators/renew",authenticateDevice,async(req,res)=>{
      res.set("Cache-Control","no-store");
      if(req.device.device_role!=="primary_server")return res.status(403).json({error:"primary_server_required"});
      const token=req.get("x-housemix-operator-session");
      if(typeof token!=="string"||!/^[A-Za-z0-9_-]{40,64}$/.test(token))return res.status(401).json({error:"invalid_local_session"});
      try{
        const result=await db.begin(async tx=>{
          const [tenant]=await tx`SELECT id FROM tenants WHERE id=${req.device.tenant_id} AND status='active' FOR UPDATE`;
          const [primary]=await tx`SELECT id FROM local_devices WHERE tenant_id=${req.device.tenant_id} AND status='active' AND device_role='primary_server' ORDER BY created_at,id LIMIT 1 FOR SHARE`;
          if(!tenant||primary?.id!==req.device.id)return null;
          const user=await resolveSession(req,tx);
          if(!user||!["owner","admin","operator"].includes(user.role))return null;
          const [updated]=await tx`UPDATE local_operator_sessions SET expires_at=now()+interval '12 hours'
            WHERE tenant_id=${req.device.tenant_id} AND device_id=${req.device.id} AND session_hash=${digest(token)} AND revoked_at IS NULL AND expires_at>now()
            RETURNING expires_at`;
          return updated;
        });
        if(!result)return res.status(401).json({error:"invalid_local_session"});
        res.json({expires_at:result.expires_at});
      }catch{res.status(503).json({error:"local_auth_unavailable"});}
    });
  }

  app.post("/v1/operators/logout", authenticateDevice, async (req, res) => {
    const token = req.get("x-housemix-operator-session");
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{40,64}$/.test(token)) {
      return res.status(401).json({ error: "invalid_local_session" });
    }
    try {
      await db`
        UPDATE local_operator_sessions SET revoked_at = now()
        WHERE tenant_id = ${req.device.tenant_id} AND device_id = ${req.device.id}
          AND session_hash = ${digest(token)} AND revoked_at IS NULL
      `;
      return res.json({ ok: true });
    } catch {
      return res.status(503).json({ error: "local_auth_unavailable" });
    }
  });
  return resolveSession;
}
