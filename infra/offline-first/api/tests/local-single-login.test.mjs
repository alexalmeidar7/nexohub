// Runs only against disposable databases. Never point DATABASE_URL or HMD_LOCAL_DATABASE to a real station.
// The case reported after an emergency package load: the local password created during the load must open
// every module with one login; a wrong e-mail, a wrong password and the 5-minute lock each give their own
// reason; "Esqueci a senha local" changes only the password and ends the old sessions.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import postgres from "postgres";
import { hashOperatorPassword } from "../local-operator-password.mjs";
import { operatorLogin } from "../operator-login.mjs";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl || !databaseUrl.includes("housemix_test")) throw new Error("Only the disposable housemix_test DB is accepted");
const db = postgres(databaseUrl, { max: 4, onnotice: () => {} });
const port = 22000 + Math.floor(Math.random() * 1000);
const url = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["infra/offline-first/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: databaseUrl, HOUSEMIX_API_HOST: "127.0.0.1", HOUSEMIX_API_PORT: String(port),
    HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true" },
  stdio: "inherit",
});
const key = () => crypto.randomBytes(32).toString("base64url");
const digest = (s) => crypto.createHash("sha256").update(s).digest();
const post = (path, body, deviceKey, token) => fetch(url + path, {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${deviceKey}`,
    ...(token ? { "x-housemix-operator-session": token } : {}) },
  body: JSON.stringify(body),
});
async function waitReady() {
  for (let i = 0; i < 180; i++) {
    if (server.exitCode !== null) throw new Error("Local API terminated");
    try { if ((await fetch(url + "/health")).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error("Local API did not become healthy");
}
async function station(sql, slug) {
  const [tenant] = await sql`INSERT INTO tenants (slug, display_name, status) VALUES (${slug}, 'Single Login Test', 'active') RETURNING id`;
  const owner = crypto.randomUUID(), deviceKey = key(), deviceId = crypto.randomUUID();
  // What the package load writes: the owner, the password exactly as typed, the primary server device.
  const password = "  Senha Ção~Ü\"@ 2026  ";
  await sql`INSERT INTO tenant_memberships (tenant_id, user_subject, role) VALUES (${tenant.id}, ${owner}, 'owner')`;
  await sql`INSERT INTO local_operator_accounts (tenant_id, user_subject, email, password_verifier, role, status)
    VALUES (${tenant.id}, ${owner}, 'owner-station@example.invalid', ${await hashOperatorPassword(password)}, 'owner', 'active')`;
  await sql`INSERT INTO local_devices (id, tenant_id, device_key_hash, label, device_role, status)
    VALUES (${deviceId}, ${tenant.id}, ${digest(deviceKey)}, 'primary', 'primary_server', 'active')`;
  return { tenantId: tenant.id, owner, deviceKey, deviceId, password };
}
const counts = async (sql, tenantId) => (await sql`SELECT
  (SELECT count(*)::int FROM local_operator_accounts WHERE tenant_id = ${tenantId}) AS accounts,
  (SELECT count(*)::int FROM tenant_memberships WHERE tenant_id = ${tenantId}) AS members,
  (SELECT count(*)::int FROM local_devices WHERE tenant_id = ${tenantId}) AS devices`)[0];

try {
  await waitReady();
  const s = await station(db, `single-login-${crypto.randomUUID().slice(0, 8)}`);

  // The same string that was saved: spaces, accents, symbols and upper case kept; e-mail case and spaces ignored.
  const ok = await operatorLogin(db, { tenantId: s.tenantId, deviceId: s.deviceId, email: "  OWNER-Station@Example.Invalid ",
    password: s.password, remember: true, session: false });
  assert.equal(ok.ok, true);
  assert.equal(typeof ok.resume, "string");
  assert.equal(ok.token, undefined, "the login screen keeps only the remembered token");
  // Changed strings are a different password, never silently accepted.
  for (const changed of [s.password.trim(), s.password.normalize("NFD"), s.password.toLowerCase()]) {
    assert.equal((await operatorLogin(db, { tenantId: s.tenantId, deviceId: s.deviceId, email: "owner-station@example.invalid", password: changed })).reason, "wrong_password");
  }
  // A sub-user of the station (the package creates only the owner's local account).
  assert.equal((await operatorLogin(db, { tenantId: s.tenantId, deviceId: s.deviceId, email: "sub-user@example.invalid", password: s.password })).reason, "email_not_found");
  // The three wrong passwords above were counted: one good login clears them.
  assert.equal((await operatorLogin(db, { tenantId: s.tenantId, deviceId: s.deviceId, email: "owner-station@example.invalid", password: s.password })).ok, true);

  // Every module gets its own session from the one login, with no e-mail or password.
  const music = await post("/v1/operators/resume", {}, s.deviceKey, ok.resume);
  assert.equal(music.status, 200, await music.clone().text());
  const programs = await post("/v1/operators/resume", {}, s.deviceKey, ok.resume);
  assert.equal(programs.status, 200);
  const [m, p] = [await music.json(), await programs.json()];
  assert.notEqual(m.token, p.token);
  assert.equal(m.user.role, "owner");
  const me = await fetch(url + "/v1/programs", { headers: { authorization: `Bearer ${s.deviceKey}`, "x-housemix-operator-session": p.token } });
  assert.equal(me.status, 200, "the module session opens Programas");
  // Another computer's key cannot use the remembered token.
  const strangerKey = key();
  assert.equal((await post("/v1/operators/resume", {}, strangerKey, ok.resume)).status, 401);
  assert.equal((await post("/v1/operators/resume", {}, s.deviceKey, "not-a-token")).status, 401);

  // Wrong password through the API: its own reason, then the 5-minute lock with its own error.
  const wrong = await post("/v1/operators/login", { email: "owner-station@example.invalid", password: "wrong password 1" }, s.deviceKey);
  assert.equal(wrong.status, 401);
  assert.deepEqual(await wrong.json(), { error: "invalid_credentials", reason: "wrong_password" });
  let last;
  for (let i = 0; i < 4; i++) last = await post("/v1/operators/login", { email: "owner-station@example.invalid", password: "wrong password 1" }, s.deviceKey);
  assert.equal(last.status, 429);
  assert.equal((await last.json()).error, "local_login_locked");
  const stillLocked = await post("/v1/operators/login", { email: "owner-station@example.invalid", password: s.password }, s.deviceKey);
  assert.equal(stillLocked.status, 429, "the right password waits for the 5 minutes too");

  // The worker (the desktop's login screen and "Esqueci a senha local") on its own disposable station database.
  const workerUrl = process.env.HMD_LOCAL_DATABASE;
  if (workerUrl) {
    const u = new URL(workerUrl);
    assert.equal(u.hostname === "127.0.0.1" && u.port === "55433" && u.pathname === "/housemix_local", true);
    const wdb = postgres(workerUrl, { max: 2, onnotice: () => {} });
    try {
      assert.equal((await wdb`SELECT count(*)::int AS n FROM tenants`)[0].n, 0, "worker database must start empty");
      const w = await station(wdb, "single-login-worker");
      const before = await counts(wdb, w.tenantId);
      const run = (input) => new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ["infra/offline-first/api/scripts/activate-worker.mjs"], { env: { ...process.env, HMD_LOCAL_DATABASE: workerUrl } });
        let out = "";
        child.stdout.on("data", c => { out += c; });
        child.on("error", reject);
        child.on("close", () => {
          const lines = out.trim().split("\n").map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
          resolve(lines.find(l => "result" in l || "error" in l));
        });
        child.stdin.end(JSON.stringify(input));
      });
      const signed = await run({ action: "local-login", owner: w.owner, email: "Owner-Station@example.invalid", password: w.password });
      assert.equal(signed.result.ok, true);
      assert.equal(signed.result.email, "owner-station@example.invalid");
      assert.equal((await run({ action: "local-email", owner: w.owner })).result.email, "owner-station@example.invalid");
      assert.deepEqual((await run({ action: "local-login", owner: w.owner, email: "sub-user@example.invalid", password: w.password })).result,
        { ok: false, reason: "email_not_found", locked: false });
      for (let i = 0; i < 4; i++) await run({ action: "local-login", owner: w.owner, email: "owner-station@example.invalid", password: "wrong password 1" });
      const locked = (await run({ action: "local-login", owner: w.owner, email: "owner-station@example.invalid", password: "wrong password 1" })).result;
      assert.deepEqual(locked, { ok: false, reason: "locked", locked: true });

      // "Esqueci a senha local": the new password works at once (lock cleared), the old one and old sessions do not.
      assert.equal((await run({ action: "reset-password", owner: w.owner, password: "short" })).error, "password");
      assert.equal((await run({ action: "reset-password", owner: w.owner, password: "Nova senha local 2026" })).result.ok, true);
      assert.equal((await wdb`SELECT count(*)::int AS n FROM local_operator_sessions WHERE tenant_id = ${w.tenantId} AND revoked_at IS NULL`)[0].n, 0);
      assert.equal((await run({ action: "local-login", owner: w.owner, email: "owner-station@example.invalid", password: w.password })).result.reason, "wrong_password");
      assert.equal((await run({ action: "local-login", owner: w.owner, email: "owner-station@example.invalid", password: "Nova senha local 2026" })).result.ok, true);
      assert.deepEqual(await counts(wdb, w.tenantId), before, "no station row added or removed");
      console.log("worker local login, reasons, lock and password reset");
    } finally { await wdb.end({ timeout: 3 }); }
  } else console.log("worker part skipped (no HMD_LOCAL_DATABASE)");
  console.log("single local login: same password string, reasons, module sessions and lock");
} finally {
  server.kill();
  await db.end({ timeout: 3 });
}
