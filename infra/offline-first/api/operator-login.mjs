import crypto from "node:crypto";
import { verifyOperatorPassword, normalizeOperatorEmail } from "./local-operator-password.mjs";

const digest = (s) => crypto.createHash("sha256").update(s, "utf8").digest();
export const SESSION_HOURS = 12;
const publicUser = (row) => ({ subject: row.user_subject, email: row.email, role: row.role, status: row.status });

// One local login for every entry point (local API route, package load, login screen through the worker).
// The result says why a login failed (reason, never the password): email_not_found, inactive, wrong_password,
// locked. Five wrong passwords lock the account for 5 minutes. session=false: only the remembered token.
export async function operatorLogin(sql, { tenantId, deviceId, email: rawEmail, password, remember = false, session = true }) {
  let email;
  try { email = normalizeOperatorEmail(rawEmail); } catch { return { reason: "invalid_email" }; }
  if (typeof password !== "string" || password.length > 256) return { reason: "invalid_password_format" };
  return sql.begin(async (tx) => {
    const rows = await tx`
      SELECT user_subject, email, role, status, password_verifier, failed_attempts, locked_until
      FROM local_operator_accounts WHERE tenant_id = ${tenantId} AND email = ${email} FOR UPDATE`;
    if (!rows.length) return { reason: "email_not_found" };
    const row = rows[0];
    if (row.status !== "active") return { reason: "inactive" };
    if (row.locked_until && new Date(row.locked_until) > new Date()) return { reason: "locked", locked: true };
    if (!await verifyOperatorPassword(password, row.password_verifier)) {
      const [after] = await tx`
        UPDATE local_operator_accounts
        SET failed_attempts = failed_attempts + 1,
            locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN now() + interval '5 minutes' ELSE NULL END
        WHERE tenant_id = ${tenantId} AND user_subject = ${row.user_subject}
        RETURNING locked_until`;
      return after?.locked_until ? { reason: "locked", locked: true } : { reason: "wrong_password" };
    }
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
