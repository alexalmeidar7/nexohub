import crypto from "node:crypto";
import { verifyOperatorPassword, normalizeOperatorEmail } from "./local-operator-password.mjs";

const digest = (s) => crypto.createHash("sha256").update(s, "utf8").digest();
export const SESSION_HOURS = 12;
const publicUser = (row) => ({ subject: row.user_subject, email: row.email, role: row.role, status: row.status });

/** The first e-mail of a team access had the code of the station (opec.radio4ac9…@housemix.net). It keeps working after the short one. */
async function accountEmail(sql, tenantId, email) {
  const [, profile, code] = /^([a-z]+)\.([a-z0-9]+)@housemix\.net$/.exec(email) ?? [];
  if (!profile) return email;
  const [row] = await sql`SELECT o.email FROM local_operator_accounts o JOIN tenants t ON t.id = o.tenant_id WHERE o.tenant_id = ${tenantId} AND o.user_subject = ${"equipe:" + profile}
    AND regexp_replace(lower(t.slug), '[^a-z0-9]', '', 'g') = ${code}`;
  return row?.email ?? email;
}
/** The password of a team is typed by many hands: capitals, accents, spaces and the hyphen do not matter. */
export const teamPassword = value => String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
// A team account (team-access.mjs) has the password of its function; the owner's opens it too.
async function samePassword(tx, tenantId, row, password) {
  if (!row.user_subject.startsWith("equipe:")) return verifyOperatorPassword(password, row.password_verifier);
  const [own] = await tx`SELECT access_key FROM housemix_team_access WHERE tenant_id = ${tenantId} AND profile = ${row.user_subject.slice(7)}`, typed = teamPassword(password);
  if (own && typed.length >= 8 && crypto.timingSafeEqual(digest(typed), digest(teamPassword(own.access_key)))) return true;
  for (const owner of await tx`SELECT password_verifier FROM local_operator_accounts WHERE tenant_id = ${tenantId} AND role = 'owner' AND status = 'active' ORDER BY created_at LIMIT 5`) {
    if (await verifyOperatorPassword(password, owner.password_verifier)) return true;
  }
  return false;
}
/** Only checks the password, for the entrance from outside the station: no session, no counter of wrong passwords. */
export async function checkOperatorPassword(sql, tenantId, rawEmail, password) {
  let email;
  try { email = normalizeOperatorEmail(rawEmail); } catch { return null; }
  email = await accountEmail(sql, tenantId, email);
  const [row] = await sql`SELECT user_subject, email, role, password_verifier FROM local_operator_accounts WHERE tenant_id = ${tenantId} AND email = ${email} AND status = 'active'`;
  return row && await samePassword(sql, tenantId, row, password) ? row : null;
}

// One local login for every entry point (local API route, package load, login screen through the worker).
// The result says why a login failed (reason, never the password): email_not_found, inactive, wrong_password,
// locked. Five wrong passwords lock the account for 5 minutes. session=false: only the remembered token.
export async function operatorLogin(sql, { tenantId, deviceId, email: rawEmail, password, remember = false, session = true }) {
  let email;
  try { email = normalizeOperatorEmail(rawEmail); } catch { return { reason: "invalid_email" }; }
  if (typeof password !== "string" || password.length > 256) return { reason: "invalid_password_format" };
  return sql.begin(async (tx) => {
    email = await accountEmail(tx, tenantId, email);
    const rows = await tx`
      SELECT user_subject, email, role, status, password_verifier, failed_attempts, locked_until
      FROM local_operator_accounts WHERE tenant_id = ${tenantId} AND email = ${email} FOR UPDATE`;
    if (!rows.length) return { reason: "email_not_found" };
    const row = rows[0];
    if (row.status !== "active") return { reason: "inactive" };
    if (row.locked_until && new Date(row.locked_until) > new Date()) return { reason: "locked", locked: true };
    if (!await samePassword(tx, tenantId, row, password)) {
      const [after] = await tx`
        UPDATE local_operator_accounts
        SET failed_attempts = failed_attempts + 1,
            locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN now() + interval '5 minutes' ELSE NULL END
        WHERE tenant_id = ${tenantId} AND user_subject = ${row.user_subject}
        RETURNING locked_until`;
      return after?.locked_until ? { reason: "locked", locked: true } : { reason: "wrong_password" };
    }
    // A computer linked with a team key, or authorized from outside, only opens the account it was linked with.
    const [{ ready }] = await tx`SELECT to_regclass('housemix_device_access') IS NOT NULL AS ready`;
    const [bound] = ready && deviceId ? await tx`SELECT user_subject FROM housemix_device_access WHERE tenant_id = ${tenantId} AND device_id = ${deviceId}` : [];
    if (bound && bound.user_subject !== row.user_subject) return { reason: "other_access" };
    await tx`UPDATE local_operator_accounts SET failed_attempts = 0, locked_until = NULL, last_login_at = now()
      WHERE tenant_id = ${tenantId} AND user_subject = ${row.user_subject}`;
    const insert = async (hours) => {
      const token = crypto.randomBytes(32).toString("base64url");
      await tx`INSERT INTO local_operator_sessions (tenant_id, session_hash, user_subject, device_id, expires_at)
        VALUES (${tenantId}, ${digest(token)}, ${row.user_subject}, ${deviceId}, now() + (${hours} * interval '1 hour'))`;
      return token;
    };
    // "Mantenha-me conectado": a device-bound token (30 days) that only mints new sessions; the desktop keeps it
    // encrypted by Windows, never the password.
    const token = session ? await insert(SESSION_HOURS) : undefined;
    const resume = remember ? await insert(30 * 24) : undefined;
    return { ok: true, user: publicUser(row), ...(token ? { token } : {}), ...(resume ? { resume } : {}) };
  });
}
