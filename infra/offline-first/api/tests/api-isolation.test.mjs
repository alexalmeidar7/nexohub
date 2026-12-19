import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import postgres from "postgres";

const port = Number(process.env.HOUSEMIX_API_TEST_PORT || 18787 + Math.floor(Math.random() * 1000));
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required");
const testDatabase = new URL(databaseUrl);
if (testDatabase.pathname !== "/housemix_test" || !["localhost", "127.0.0.1"].includes(testDatabase.hostname)) {
  throw new Error("Requires a disposable housemix_test database");
}
const sql = postgres(databaseUrl, { max: 5 });
const server = spawn(process.execPath, ["infra/offline-first/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: databaseUrl, HOUSEMIX_API_HOST: "127.0.0.1", HOUSEMIX_API_PORT: String(port) },
  stdio: "inherit",
});
const baseUrl = `http://127.0.0.1:${port}`;
const randomKey = () => crypto.randomBytes(32).toString("base64url");
const digest = (value) => crypto.createHash("sha256").update(value, "utf8").digest();
const auth = (key) => ({ authorization: `Bearer ${key}` });
const post = (path, body, headers = {}) => fetch(baseUrl + path, {
  method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
});

async function waitForServer() {
  for (let i = 0; i < 180; i++) {
    if (server.exitCode !== null) throw new Error(`API exited early: ${server.exitCode}`);
    try { if ((await fetch(baseUrl + "/health")).ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("API did not become healthy");
}
async function issueGrant(tenantId, role, expiresIn = "1 hour") {
  const token = randomKey();
  await sql`
    INSERT INTO device_enrollment_tokens (tenant_id, token_hash, device_role, expires_at, created_by)
    VALUES (${tenantId}, ${digest(token)}, ${role}, now() + ${expiresIn}::interval, 'ci-test')
  `;
  return token;
}

try {
  const suffix = crypto.randomUUID().slice(0, 8);
  const tenantA = `test-alpha-${suffix}`;
  const tenantB = `test-beta-${suffix}`;
  const tenants = await sql`
    INSERT INTO tenants (slug, display_name, status)
    VALUES (${tenantA}, 'CI Alpha', 'active'), (${tenantB}, 'CI Beta', 'active')
    RETURNING id, slug
  `;
  const idA = tenants.find((x) => x.slug === tenantA).id;
  const idB = tenants.find((x) => x.slug === tenantB).id;
  await waitForServer();

  const malformed = await post("/v1/devices/enroll", { enrollment_token: "short", device_key: "short", label: "" });
  assert.equal(malformed.status, 400, "malformed enrollment payload is rejected");
  const unknown = await post("/v1/devices/enroll", { enrollment_token: randomKey(), device_key: randomKey(), label: "Unknown" });
  assert.equal(unknown.status, 401, "unknown enrollment token is rejected");

  const expiredToken = await issueGrant(idA, "workstation", "-1 minute");
  const expired = await post("/v1/devices/enroll", { enrollment_token: expiredToken, device_key: randomKey(), label: "Expired" });
  assert.equal(expired.status, 401, "expired enrollment token is rejected");

  const keyA = randomKey();
  const tokenA = await issueGrant(idA, "primary_server");
  const enrollA = await post("/v1/devices/enroll", {
    enrollment_token: tokenA, device_key: keyA, label: "Alpha primary", device_role: "standby_server", tenant_slug: tenantB,
  });
  const bodyA = await enrollA.json();
  assert.equal(enrollA.status, 201, JSON.stringify(bodyA));
  assert.equal(bodyA.device.tenant_slug, tenantA, "tenant is bound to the grant, not client input");
  assert.equal(bodyA.device.device_role, "primary_server", "role is bound to the grant, not client input");

  const retryA = await post("/v1/devices/enroll", { enrollment_token: tokenA, device_key: keyA, label: "Alpha primary retry" });
  assert.equal(retryA.status, 200, "lost-response retry is idempotent for the same device key");
  assert.equal((await retryA.json()).duplicate, true);
  const reused = await post("/v1/devices/enroll", { enrollment_token: tokenA, device_key: randomKey(), label: "Token thief" });
  assert.equal(reused.status, 409, "consumed token cannot enroll a different device");

  const keyB = randomKey();
  const tokenB = await issueGrant(idB, "workstation");
  const enrollB = await post("/v1/devices/enroll", { enrollment_token: tokenB, device_key: keyB, label: "Beta workstation" });
  const bodyB = await enrollB.json();
  assert.equal(enrollB.status, 201);
  assert.equal(bodyB.device.tenant_slug, tenantB);
  assert.equal(bodyB.device.device_role, "workstation");

  const [tenantC] = await sql`INSERT INTO tenants (slug, display_name) VALUES (${"test-gamma-" + suffix}, 'CI Gamma') RETURNING id`;
  const primaryGrants = await Promise.all([issueGrant(tenantC.id, "primary_server"), issueGrant(tenantC.id, "primary_server")]);
  const primaryEnrollments = await Promise.all(primaryGrants.map((enrollment_token, index) =>
    post("/v1/devices/enroll", { enrollment_token, device_key: randomKey(), label: "Gamma primary " + index })));
  assert.deepEqual(primaryEnrollments.map(response => response.status).sort(), [201, 409]);
  assert.deepEqual(await primaryEnrollments.find(response => response.status === 409).json(),
    { error: "station_primary_already_enrolled" });
  assert.equal((await sql`SELECT id FROM local_devices WHERE tenant_id=${tenantC.id} AND device_role='primary_server'
    AND status='active'`).length, 1);

  const meA = await fetch(baseUrl + "/v1/me", { headers: auth(keyA) });
  assert.equal((await meA.json()).device.tenant_slug, tenantA);
  const meB = await fetch(baseUrl + "/v1/me", { headers: auth(keyB) });
  assert.equal((await meB.json()).device.tenant_slug, tenantB);
  const badAuth = await fetch(baseUrl + "/v1/me", { headers: auth(randomKey()) });
  assert.equal(badAuth.status, 401);
  const missingAuthChanges = await fetch(baseUrl + "/v1/sync/changes");
  assert.equal(missingAuthChanges.status, 401, "sync pull requires device authentication");
  const missingAuthOutbox = await post("/v1/sync/outbox", {});
  assert.equal(missingAuthOutbox.status, 401, "sync push requires device authentication");

  const malformedJson = await fetch(baseUrl + "/v1/sync/outbox", {
    method: "POST", headers: { ...auth(keyA), "content-type": "application/json" }, body: "{"
  });
  assert.equal(malformedJson.status, 400, "malformed JSON is rejected with a client error");
  assert.deepEqual(await malformedJson.json(), { error: "invalid_json" });
  const oversized = await post("/v1/sync/outbox", {
    aggregate_type: "program", aggregate_id: "oversized", operation: "upsert",
    payload: { text: "x".repeat(70 * 1024) }, idempotency_key: "oversized-payload-key"
  }, auth(keyA));
  assert.equal(oversized.status, 413, "request bodies above 64 KiB are rejected");
  assert.deepEqual(await oversized.json(), { error: "request_body_too_large" });

  for (const limit of ["0", "251", "1.5", "not-a-number"]) {
    const invalidLimit = await fetch(baseUrl + "/v1/sync/changes?limit=" + encodeURIComponent(limit), { headers: auth(keyA) });
    assert.equal(invalidLimit.status, 400, `invalid page limit ${limit} is rejected`);
    assert.deepEqual(await invalidLimit.json(), { error: "invalid_page_limit" });
  }
  const malformedCursor = await fetch(baseUrl + "/v1/sync/changes?cursor=not-a-valid-cursor", { headers: auth(keyA) });
  assert.equal(malformedCursor.status, 400, "malformed sync cursors are rejected");
  assert.deepEqual(await malformedCursor.json(), { error: "invalid_sync_cursor" });
  const oversizedCursor = await fetch(baseUrl + "/v1/sync/changes?cursor=" + "a".repeat(513), { headers: auth(keyA) });
  assert.equal(oversizedCursor.status, 400, "oversized sync cursors are rejected");

  const event = {
    aggregate_type: "program", aggregate_id: "program-1", operation: "upsert",
    payload: { name: "Alpha program" }, idempotency_key: "shared-idempotency-key-001",
    tenant_id: bodyB.device.tenant_id,
  };
  const first = await post("/v1/sync/outbox", event, auth(keyA));
  assert.equal(first.status, 202, await first.clone().text());
  const firstBody = await first.json();
  assert.equal(firstBody.event.tenant_id, bodyA.device.tenant_id, "client-supplied tenant_id is ignored");
  const duplicate = await post("/v1/sync/outbox", event, auth(keyA));
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).duplicate, true);
  const beta = await post("/v1/sync/outbox", { ...event, payload: { name: "Beta program" } }, auth(keyB));
  assert.equal(beta.status, 202);
  assert.equal((await beta.json()).event.tenant_id, bodyB.device.tenant_id);

  await new Promise((resolve) => setTimeout(resolve, 25));
  const second = await post("/v1/sync/outbox", {
    aggregate_type: "program", aggregate_id: "program-2", operation: "upsert",
    payload: { name: "Alpha page two" }, idempotency_key: "alpha-second-page-event-002",
  }, auth(keyA));
  assert.equal(second.status, 202);
  const page1Response = await fetch(baseUrl + "/v1/sync/changes?limit=1", { headers: auth(keyA) });
  const page1 = await page1Response.json();
  assert.equal(page1Response.status, 200);
  assert.equal(page1.changes.length, 1);
  assert.equal(page1.changes[0].payload.name, "Alpha program");
  assert.equal(page1.has_more, true);
  const page2Response = await fetch(baseUrl + "/v1/sync/changes?limit=1&cursor=" + encodeURIComponent(page1.next_cursor), { headers: auth(keyA) });
  const page2 = await page2Response.json();
  assert.equal(page2Response.status, 200);
  assert.equal(page2.changes.length, 1);
  assert.equal(page2.changes[0].payload.name, "Alpha page two");
  assert.equal(typeof page2.checkpoint_cursor, "string");
  const foreignCursor = await fetch(baseUrl + "/v1/sync/changes?cursor=" + encodeURIComponent(page2.checkpoint_cursor), { headers: auth(keyB) });
  assert.equal(foreignCursor.status, 400);
  const collision = await post("/v1/sync/outbox", { ...event, payload: { name: "Collision" } }, auth(keyA));
  assert.equal(collision.status, 409);
  const peerKey = randomKey();
  const peerEnrollment = await post("/v1/devices/enroll", {
    enrollment_token: await issueGrant(idA, "workstation"), device_key: peerKey, label: "Alpha workstation",
  });
  assert.equal(peerEnrollment.status, 201);
  const weather = { station: tenantA, xml: "<previsao><cidade>Alpha</cidade></previsao>",
    observed_at: new Date().toISOString(), idempotency_key: crypto.randomUUID() };
  assert.equal((await post("/v1/weather-snapshot", weather, auth(peerKey))).status, 403);
  assert.equal((await post("/v1/weather-snapshot", weather, auth(keyA))).status, 202);
  assert.equal((await post("/v1/weather-snapshot", weather, auth(keyA))).status, 200);
  assert.equal((await post("/v1/weather-snapshot", { ...weather, xml: "<previsao>Different</previsao>" }, auth(keyA))).status, 409);
  const weatherUrl = baseUrl + "/v1/weather-snapshot?station=" + encodeURIComponent(tenantA);
  assert.equal((await fetch(weatherUrl, { headers: auth(keyB) })).status, 403);
  const sharedWeather = await fetch(weatherUrl, { headers: auth(peerKey) });
  assert.equal(sharedWeather.status, 200);
  assert.equal((await sharedWeather.json()).xml, weather.xml);
  const quizSnapshot = {
    station: tenantA, filename: "quiz.xml", xml: "<items><dados><pergunta>Questão</pergunta></dados></items>",
    observed_at: new Date().toISOString(), idempotency_key: crypto.randomUUID(),
  };
  assert.equal((await post("/v1/xml-snapshot", quizSnapshot, auth(peerKey))).status, 403);
  assert.equal((await post("/v1/xml-snapshot", { ...quizSnapshot, filename: "broadcast.xml" }, auth(keyA))).status, 400);
  assert.equal((await post("/v1/xml-snapshot", quizSnapshot, auth(keyA))).status, 202);
  assert.equal((await post("/v1/xml-snapshot", quizSnapshot, auth(keyA))).status, 200);
  const xmlUrl = baseUrl + "/v1/xml-snapshot?station=" + encodeURIComponent(tenantA);
  assert.equal((await fetch(xmlUrl + "&filename=quiz.xml", { headers: auth(keyB) })).status, 403);
  assert.equal((await fetch(xmlUrl + "&filename=roteiro.xml", { headers: auth(peerKey) })).status, 404);
  const quizResponse = await fetch(xmlUrl + "&filename=quiz.xml", { headers: auth(peerKey) });
  assert.equal(quizResponse.status, 200);
  assert.equal((await quizResponse.json()).xml, quizSnapshot.xml);
  let repairReturned = false;
  const awaitingScript = fetch(xmlUrl + "&filename=roteiro.xml&wait_ms=650", { headers: auth(peerKey) })
    .then(response => { repairReturned = true; return response; });
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(repairReturned, false);
  const scriptSnapshot = {
    ...quizSnapshot, filename: "roteiro.xml", xml: "<programaExpress><programa>Local</programa></programaExpress>",
    observed_at: new Date().toISOString(), idempotency_key: crypto.randomUUID(),
  };
  assert.equal((await post("/v1/xml-snapshot", scriptSnapshot, auth(keyA))).status, 202);
  const scriptResponse = await awaitingScript;
  assert.equal(scriptResponse.status, 200);
  assert.equal((await scriptResponse.json()).xml, scriptSnapshot.xml);
  const checkpointUrl = baseUrl + "/v1/sync/changes?cursor=" + encodeURIComponent(page2.checkpoint_cursor);
  const waiting = fetch(checkpointUrl + "&wait_ms=2000", { headers: auth(peerKey) });
  const third = await post("/v1/sync/outbox", {
    ...event, idempotency_key: crypto.randomUUID(), payload: { name: "Alpha resumed" },
  }, auth(keyA));
  assert.equal(third.status, 202);
  const resumed = await (await waiting).json();
  assert.equal(resumed.changes.length, 1);
  assert.equal(resumed.changes[0].payload.name, "Alpha resumed");
  const drained = await (await fetch(baseUrl + "/v1/sync/changes?cursor=" + encodeURIComponent(resumed.checkpoint_cursor), { headers: auth(keyA) })).json();
  assert.equal(drained.changes.length, 0);
  assert.equal(drained.checkpoint_cursor, resumed.checkpoint_cursor);
  assert.equal(page2.has_more, false);
  const betaChanges = await fetch(baseUrl + "/v1/sync/changes", { headers: auth(keyB) });
  const betaBody = await betaChanges.json();
  assert.equal(betaBody.changes.length, 1, "Beta cannot pull Alpha tenant events");
  assert.equal(betaBody.changes[0].payload.name, "Beta program");

  const scriptPath = "infra/offline-first/api/scripts/manage-devices.mjs";
  const list = spawnSync(process.execPath, [scriptPath, "list", tenantB], {
    env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: "utf8"
  });
  assert.equal(list.status, 0, list.stderr);
  const listed = JSON.parse(list.stdout);
  assert.equal(listed.devices.length, 1, "operator list is scoped to the requested tenant");
  assert.equal(listed.devices[0].id, bodyB.device.id);
  assert.equal("device_key_hash" in listed.devices[0], false, "device credentials are never listed");

  const crossTenantRevoke = spawnSync(process.execPath, [scriptPath, "revoke", tenantA, bodyB.device.id], {
    env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: "utf8"
  });
  assert.notEqual(crossTenantRevoke.status, 0, "operator cannot revoke a device through another tenant slug");
  const stillActive = await fetch(baseUrl + "/v1/me", { headers: auth(keyB) });
  assert.equal(stillActive.status, 200, "cross-tenant revoke attempt leaves device active");

  const revoke = spawnSync(process.execPath, [scriptPath, "revoke", tenantB, bodyB.device.id], {
    env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: "utf8"
  });
  assert.equal(revoke.status, 0, revoke.stderr);
  assert.equal(JSON.parse(revoke.stdout).status, "revoked");
  const revoked = await fetch(baseUrl + "/v1/me", { headers: auth(keyB) });
  assert.equal(revoked.status, 401, "CLI revocation disables device credentials immediately");
  const audit = await sql`
    SELECT event_type FROM local_audit_events
    WHERE tenant_id = ${idB} AND device_id = ${bodyB.device.id} AND event_type = 'device.revoked'
  `;
  assert.equal(audit.length, 1, "device revocation is audited exactly once");
  const revokeAgain = spawnSync(process.execPath, [scriptPath, "revoke", tenantB, bodyB.device.id], {
    env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: "utf8"
  });
  assert.equal(revokeAgain.status, 0, revokeAgain.stderr);
  assert.equal(JSON.parse(revokeAgain.stdout).status, "already_revoked");
  assert.equal((await sql`
    SELECT id FROM local_audit_events
    WHERE tenant_id = ${idB} AND device_id = ${bodyB.device.id} AND event_type = 'device.revoked'
  `).length, 1, "repeated revocation does not duplicate audit events");

  const reserveKey = randomKey();
  const reservation = {
    enrollment_token: await issueGrant(idA, "primary_server"), device_key: reserveKey, label: "Replacement primary",
  };
  assert.equal((await post("/v1/devices/enroll", reservation)).status, 409);
  const replacement = { ...weather, observed_at: new Date().toISOString(), idempotency_key: crypto.randomUUID() };
  assert.equal((await post("/v1/weather-snapshot", replacement, auth(reserveKey))).status, 401);
  await sql`UPDATE local_devices SET status = 'revoked' WHERE id = ${bodyA.device.id}`;
  const revokedA = await fetch(baseUrl + "/v1/me", { headers: auth(keyA) });
  assert.equal(revokedA.status, 401, "revoked device credentials stop working immediately");
  assert.equal((await fetch(weatherUrl, { headers: auth(peerKey) })).status, 404, "no snapshot from the revoked primary is reused");
  assert.equal((await post("/v1/devices/enroll", reservation)).status, 201, "a denied grant remains usable after revocation");
  assert.equal((await post("/v1/weather-snapshot", replacement, auth(reserveKey))).status, 202);
  assert.equal((await fetch(weatherUrl, { headers: auth(peerKey) })).status, 200);
  console.log("PASS: enrollment, authentication, tenant isolation, revocation, idempotency, pagination and HTTP input boundaries");
} finally {
  if (server.exitCode === null && server.signalCode === null) {
    await new Promise(resolve => {
      server.once("exit", resolve);
      server.kill("SIGTERM");
    });
  }
  await sql.end();
}
