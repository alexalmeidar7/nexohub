import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import postgres from "postgres";
import {TELEMETRY_SCHEMA, classifyRequest, createTelemetry} from "../telemetry.mjs";

const normalize = sql => sql.replace(/--.*$/gm, "").replace(/\b(BEGIN|COMMIT);/g, "").replace(/\s+/g, " ").trim();

test("runtime schema matches migration 032", async () => {
  const file = await readFile(new URL("../../schema/032_local_telemetry.sql", import.meta.url), "utf8");
  assert.equal(normalize(TELEMETRY_SCHEMA), normalize(file));
  assert.doesNotMatch(file, /\b(DROP|TRUNCATE)\b|^\s*DELETE\b/im);
  assert.doesNotMatch(file, /ON DELETE CASCADE/i);
});

test("requests are classified by destination", () => {
  assert.equal(classifyRequest("/xml/radio/musica.xml"), "vmix");
  assert.equal(classifyRequest("/v1/music/state", {device_role: "standby_server"}), "plano_b");
  assert.equal(classifyRequest("/v1/music/state", {device_role: "primary_server"}), "principal");
  assert.equal(classifyRequest("/v1/music/state", {device_role: "workstation", label: "Fire TV sala"}), "app_tv");
  assert.equal(classifyRequest("/v1/programs", {device_role: "workstation"}), "secundario");
  assert.equal(classifyRequest("/public/player"), "player");
});

const url = process.env.HOUSEMIX_TELEMETRY_TEST_DATABASE_URL ?? process.env.DATABASE_URL;
test("counters, presence and errors persist per day without one query per request", {skip: !url && "DATABASE_URL not set"}, async () => {
  const db = postgres(url, {max: 2, onnotice: () => {}});
  try {
    const tenant = randomUUID(), other = randomUUID();
    for (const id of [tenant, other])
      await db`INSERT INTO tenants (id, slug, display_name) VALUES (${id}, ${"t-" + id.slice(0, 8)}, 'Teste')`;
    let clock = new Date("2026-12-20T12:00:00Z");
    const telemetry = createTelemetry(db, {now: () => clock});
    await telemetry.ensure();
    await telemetry.ensure();
    const device = {id: randomUUID(), tenant_id: tenant, device_role: "primary_server", label: "Estúdio"};
    for (let i = 0; i < 25; i += 1) telemetry.record({tenant, device, path: "/v1/music/state", bytes: 100});
    telemetry.record({tenant, device, path: "/v1/programs/" + randomUUID(), bytes: 50, status: 503});
    telemetry.record({tenant, device, path: "/v1/programs/" + randomUUID(), bytes: 50, status: 503});
    telemetry.record({tenant: other, device: {...device, id: randomUUID(), tenant_id: other}, path: "/v1/music/state", bytes: 9});
    await telemetry.flush();
    clock = new Date("2026-12-21T12:00:00Z");
    telemetry.record({tenant, device, path: "/v1/music/state", bytes: 10});
    await telemetry.flush();

    const board = await telemetry.dashboard(tenant, "2026-12");
    assert.deepEqual(board.daily.map(day => [day.day, day.reads, day.bytes, day.errors]),
      [["2026-12-20", 27, 2600, 2], ["2026-12-21", 1, 10, 0]]);
    assert.equal(board.today.reads, 1);
    assert.equal(board.devices.length, 1);
    assert.equal(board.devices[0].kind, "principal");
    assert.equal(board.devices[0].reading, "/v1/music/state");
    assert.equal(board.errors.open, 1, "repeated failures keep a single open entry");
    assert.equal(board.errors.pendingDelivery, 1);
    assert.deepEqual(board.errorDays, ["2026-12-20"]);
    assert.ok(board.databaseBytes > 0);

    const manual = await telemetry.addError(tenant, {name: "XML atrasado", module: "vmix", device: "vmix-1"});
    assert.equal((await telemetry.listErrors(tenant, "2026-12")).length, 2);
    assert.equal((await telemetry.listErrors(tenant, "2026-11")).length, 0);
    assert.equal(await telemetry.resolveError(other, manual), false, "another station cannot resolve it");
    assert.equal(await telemetry.resolveError(tenant, manual), true);
    const [row] = await db`SELECT status, resolved_at FROM housemix_error_log WHERE id = ${manual}`;
    assert.equal(row.status, "resolved");
    assert.ok(row.resolved_at);

    assert.deepEqual(await telemetry.deliverPending(undefined), {sent: 0, pending: true});
    const [{pending}] = await db`SELECT count(*)::int AS pending FROM housemix_error_log WHERE tenant_id = ${tenant} AND delivery = 'pending'`;
    assert.equal(pending, 2, "without the super admin bridge nothing leaves the queue");
    const delivered = [];
    await telemetry.deliverPending(async item => { if (item.tenantId === tenant) delivered.push(item.name); });
    const [{left}] = await db`SELECT count(*)::int AS left FROM housemix_error_log WHERE tenant_id = ${tenant} AND delivery = 'pending'`;
    assert.equal(left, 0);
    assert.equal(delivered.length, 2);

    const report = await telemetry.report(tenant, "2026-12");
    assert.equal(report.usage.reduce((sum, item) => sum + item.reads, 0), 28);
    assert.equal((await telemetry.dashboard(other, "2026-12")).daily[0].reads, 1, "stations are isolated");
  } finally {
    await db.end();
  }
});
