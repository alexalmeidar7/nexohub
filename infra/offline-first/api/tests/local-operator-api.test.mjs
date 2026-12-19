// Runs only against the disposable CI database. Never point DATABASE_URL to production.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, unlink, rmdir, rm } from "node:fs/promises";
import { backupProgramsThroughCheckpoint } from "../program-backup-checkpoint.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { WebSocket } from "ws";
import { openLocalJournalReplica } from "../../../../desktop/local-journal-replica.cjs";
import { createLocalProgramApi } from "../../../../desktop/local-program-api.cjs";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl || !databaseUrl.includes("housemix_test")) {
  throw new Error("Local operator integration test only accepts disposable housemix_test DB");
}
const db = postgres(databaseUrl, { max: 4 });
const replicaPath = await mkdtemp(join(tmpdir(), "housemix-program-replica-"));
const replicaFile = join(replicaPath, "programs");
const port = Number(process.env.HOUSEMIX_API_TEST_PORT || 21000 + Math.floor(Math.random() * 1000));
const url = `http://${process.env.HOUSEMIX_API_TEST_LOOPBACK === "127.0.0.3" ? "127.0.0.3" : "127.0.0.1"}:${port}`;
const server = spawn(process.execPath, [process.env.HOUSEMIX_API_TEST_ENTRY || "infra/offline-first/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: databaseUrl, HOUSEMIX_API_HOST: "127.0.0.1", HOUSEMIX_API_PORT: String(port),
    HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true" },
  stdio: "inherit",
});
const key = () => crypto.randomBytes(32).toString("base64url");
const digest = (s) => crypto.createHash("sha256").update(s).digest();
const auth = (k, token) => ({
  authorization: `Bearer ${k}`,
  ...(token ? { "x-housemix-operator-session": token } : {}),
});
const post = (path, body, headers) => fetch(url + path, {
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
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
async function enroll(tenantId, role) {
  const token = key(), deviceKey = key();
  await db`
    INSERT INTO device_enrollment_tokens (tenant_id, token_hash, device_role, expires_at, created_by)
    VALUES (${tenantId}, ${digest(token)}, ${role}, now() + interval '1 hour', 'ci-operator-test')
  `;
  const response = await post("/v1/devices/enroll", { enrollment_token: token, device_key: deviceKey, label: role });
  assert.equal(response.status, 201, await response.text());
  return deviceKey;
}
try {
  const suffix = crypto.randomUUID().slice(0, 8);
  const slugs = [`operator-a-${suffix}`, `operator-b-${suffix}`];
  const tenants = await db`
    INSERT INTO tenants (slug, display_name, status)
    VALUES (${slugs[0]}, 'Operator Test A', 'active'),
           (${slugs[1]}, 'Operator Test B', 'active')
    RETURNING id, slug
  `;
  await waitReady();
  const idA = tenants.find(t => t.slug === slugs[0]).id;
  const idB = tenants.find(t => t.slug === slugs[1]).id;
  const primaryA = await enroll(idA, "primary_server");
  const workstationA = await enroll(idA, "workstation");
  const workstationB = await enroll(idB, "workstation");

  const creds = { email: "Operator@Test.Example", password: "StrongPassword!2026" };
  const forbidden = await post("/v1/operators/provision", {
    subject: "operator-one", ...creds, role: "operator",
  }, auth(workstationA));
  assert.equal(forbidden.status, 403, "only primary server may provision local operators");

  const created = await post("/v1/operators/provision", {
    subject: "operator-one", ...creds, role: "operator",
  }, auth(primaryA));
  assert.equal(created.status, 201, await created.text());
  const again = await post("/v1/operators/provision", {
    subject: "operator-one", ...creds, role: "operator",
  }, auth(primaryA));
  assert.equal(again.status, 409, "provisioning is immutable by default");

  const bad = await post("/v1/operators/login", { ...creds, password: "Wrong!" }, auth(workstationA));
  assert.equal(bad.status, 401);
  const crossTenant = await post("/v1/operators/login", creds, auth(workstationB));
  assert.equal(crossTenant.status, 401, "cannot authenticate across tenants");

  const login = await post("/v1/operators/login", creds, auth(workstationA));
  const body = await login.json();
  assert.equal(login.status, 200, JSON.stringify(body));
  assert.equal(body.local, true);
  assert.equal(body.user.email, "operator@test.example");
  assert.equal(body.user.role, "operator");
  assert.equal(Object.hasOwn(body.user, "password_verifier"), false);

  const ownSession = await fetch(url + "/v1/operators/session", {
    headers: auth(workstationA, body.token),
  });
  assert.equal(ownSession.status, 200);
  const foreignSession = await fetch(url + "/v1/operators/session", {
    headers: auth(workstationB, body.token),
  });
  assert.equal(foreignSession.status, 401, "offline session is tied to device and tenant");

  const admin = { email: "Admin@Test.Example", password: creds.password };
  assert.equal((await post("/v1/operators/provision", {
    subject: "admin-one", ...admin, role: "admin",
  }, auth(primaryA))).status, 201);
  const adminLogin = await post("/v1/operators/login", admin, auth(primaryA));
  assert.equal(adminLogin.status, 200);
  const adminHeaders = auth(primaryA, (await adminLogin.json()).token);
  const invitePath = "/v1/devices/workstation-invites";
  assert.equal((await post(invitePath, {}, auth(primaryA))).status, 403);
  assert.equal((await post(invitePath, {}, auth(workstationA, body.token))).status, 403);
  const inviteResponse = await post(invitePath, {}, adminHeaders);
  assert.equal(inviteResponse.status, 201);
  assert.equal(inviteResponse.headers.get("cache-control"), "no-store");
  const invite = await inviteResponse.json();
  assert.match(invite.enrollment_token, /^[A-Za-z0-9_-]{43}$/);
  const enrolled = await post("/v1/devices/enroll", {
    enrollment_token: invite.enrollment_token,
    device_key: crypto.randomBytes(32).toString("base64url"),
    label: "Synthetic paired workstation",
  });
  assert.equal(enrolled.status, 201);
  const paired = (await enrolled.json()).device;
  assert.equal(paired.tenant_id, idA);
  assert.equal(paired.device_role, "workstation");
  const native = createLocalProgramApi({
    HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true",
    HOUSEMIX_PROGRAMS_API_URL: url,
    HOUSEMIX_PROGRAMS_OWNER_ID: idA,
    HOUSEMIX_PROGRAMS_DEVICE_KEY: primaryA,
  });
  const nativeSession = await native.session(admin);
  const mediaBytes = Buffer.from("synthetic artwork");
  const mediaSha = crypto.createHash("sha256").update(mediaBytes).digest("hex");
  await db`
    INSERT INTO housemix_station_imports (tenant_id, source_station_id, source_owner_id, source_digest)
    VALUES (${idA}, ${crypto.randomUUID()}, ${crypto.randomUUID()}, ${mediaSha})
  `;
  await db`
    INSERT INTO housemix_station_media (tenant_id, sha256, mime, content)
    VALUES (${idA}, ${mediaSha}, 'image/png', ${mediaBytes})
  `;
  assert.equal(await native.media(nativeSession.token, mediaSha), `data:image/png;base64,${mediaBytes.toString("base64")}`);
  const mediaPath = `/v1/programs/media/${mediaSha}`;
  assert.equal((await fetch(url + mediaPath, { headers: auth(primaryA) })).status, 401);
  const otherRole = await enroll(idB, "primary_server");
  assert.equal((await post("/v1/operators/provision", { subject: "other-owner", ...admin, role: "owner" }, auth(otherRole))).status, 201);
  const otherLogin = await post("/v1/operators/login", admin, auth(workstationB));
  assert.equal(otherLogin.status, 200);
  const foreignHeaders = auth(workstationB, (await otherLogin.json()).token);
  assert.equal((await fetch(url + mediaPath, { headers: foreignHeaders })).status, 404);
  const readerHeaders = auth(workstationA, body.token);
  await db`INSERT INTO housemix_commercial_imports (tenant_id,domain,source_count,source_digest) VALUES (${idA},'citations',0,${mediaSha}),(${idA},'promotions',0,${mediaSha})`;
  const commercialOperation = {domain:'citations',id:crypto.randomUUID(),operationId:crypto.randomUUID(),expectedVersion:0,inactive:false,data:{texto:'Synthetic citation',data_inicio:'2026-12-09',data_fim:'2026-12-31',programa_ids:[]}};
  const commercialPath = '/v1/programs/commercial/citations/' + commercialOperation.id;
  const commercialWrite = (headers,body) => fetch(url+commercialPath,{method:'PUT',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await commercialWrite(readerHeaders,commercialOperation)).status,403);
  assert.equal((await native.commercialSave(nativeSession.token,commercialOperation)).version,1);
  assert.equal((await native.commercialSave(nativeSession.token,commercialOperation)).duplicate,true);
  assert.equal((await native.commercialList(nativeSession.token,'citations')).rows[0].id,commercialOperation.id);
  assert.equal((await fetch(url+'/v1/programs/commercial/citations',{headers:foreignHeaders})).status,409);
  assert.equal((await commercialWrite(adminHeaders,{...commercialOperation,operationId:crypto.randomUUID()})).status,409);
  assert.equal((await native.commercialSave(nativeSession.token,{...commercialOperation,operationId:crypto.randomUUID(),expectedVersion:1,inactive:true,data:null})).inactive,true);
  assert.equal((await native.commercialList(nativeSession.token,'citations')).rows.length,0);
  const imageFixture=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
  const reference=await native.commercialUpload(nativeSession.token,{bytes:imageFixture,mime:'image/png'});
  assert.equal(reference,'/__housemix_program_media/'+crypto.createHash('sha256').update(imageFixture).digest('hex'));
  const scriptId = crypto.randomUUID();
  const scriptPath = "/v1/programs/scripts/" + scriptId;
  const scriptWrite = {
    id: scriptId, operationId: crypto.randomUUID(), expectedVersion: 0,
    data: { title: "Synthetic script", program: "News", studio: "FM",
      airDate: "2020-12-09", airTime: "12:30", text: "Synthetic > text", inactive: false },
  };
  assert.equal((await native.saveScript(nativeSession.token, scriptWrite)).version, 1);
  const xml = await native.scriptFmXml(nativeSession.token, { id: scriptId, version: 1 });
  assert.equal(xml.slug, slugs[0]);
  assert.match(xml.xml, /<roteiro_texto>Synthetic &gt; text<\/roteiro_texto>/);
  assert.equal((await post(scriptPath + "/fm-xml", { version: 1 }, readerHeaders)).status, 403);
  assert.equal((await native.saveScript(nativeSession.token, scriptWrite)).duplicate, true);
  assert.equal((await fetch(url + scriptPath, { headers: foreignHeaders })).status, 404);
  await db`INSERT INTO housemix_local_script_sources
    (tenant_id, script_id, digest, applied_version, source_record, media_references)
    VALUES (${idA}, ${scriptId}, ${mediaSha}, 1, '{}'::jsonb,
      ${db.json([{ source: "https://synthetic.invalid/example", sha256: mediaSha }])})`;
  const scriptReader = await (await fetch(url + scriptPath, { headers: readerHeaders })).json();
  assert.deepEqual(scriptReader.data, scriptWrite.data);
  assert.deepEqual(scriptReader.images, [mediaSha]);
  assert.equal(JSON.stringify(scriptReader).includes("synthetic.invalid"), false);
  const scriptIndex = await native.scripts(nativeSession.token);
  assert.equal(scriptIndex.canWrite, true);
  assert.equal(Object.hasOwn(scriptIndex.rows[0].data, "text"), false);
  const write = (headers, operation) => fetch(url + scriptPath, {
    method: "PUT", headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ operationId: operation.operationId, expectedVersion: operation.expectedVersion, data: operation.data }),
  });
  const deactivate = { ...scriptWrite, operationId: crypto.randomUUID(), expectedVersion: 1,
    data: { ...scriptWrite.data, inactive: true } };
  assert.equal((await write(readerHeaders, deactivate)).status, 403);
  assert.equal((await write(adminHeaders, { ...deactivate, expectedVersion: 0 })).status, 409);
  assert.equal((await native.saveScript(nativeSession.token, deactivate)).data.inactive, true);
  assert.equal((await post(scriptPath + "/fm-xml", { version: 1 }, adminHeaders)).status, 409);
  assert.equal((await post(scriptPath + "/fm-xml", { version: 2 }, adminHeaders)).status, 422);
  const revisions = await db`SELECT data FROM housemix_local_script_revisions
    WHERE tenant_id = ${idA} AND script_id = ${scriptId} ORDER BY version`;
  assert.deepEqual(revisions.map(row => row.data.inactive), [false, true]);
  const programId = crypto.randomUUID();
  const operation = {
    operation_id: crypto.randomUUID(), expected_version: 0,
    program: { nome: "Synthetic", estudio: "FM", horario_inicio: "22:00", horario_fim: "01:00",
      dias_semana: ["Segunda"], ativo: true },
  };
  const put = (headers, payload = operation) => fetch(url + "/v1/programs/" + programId, {
    method: "PUT", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(payload),
  });
  const read = (path, headers = readerHeaders) => fetch(url + path, { headers });
  assert.equal((await read("/v1/programs", auth(workstationB, body.token))).status, 401);
  assert.equal((await put(readerHeaders)).status, 403);
  assert.deepEqual(await (await read("/v1/programs")).json(), { cursor: "0", programs: [], presenters: [] });
  const waiting = read("/v1/programs/changes?after=0&wait_ms=5000");
  const written = await put(adminHeaders);
  const committed = await written.json();
  assert.equal(written.status, 201, JSON.stringify(committed));
  const delivered = await (await waiting).json();
  assert.equal(delivered.cursor, "1");
  assert.equal(delivered.events[0].id, committed.event.id);
  const retry = await put(adminHeaders);
  assert.deepEqual(await retry.json(), { ...committed, duplicate: true });
  assert.equal((await put(adminHeaders, { ...operation, operation_id: crypto.randomUUID() })).status, 409);
  const updates = await Promise.all([1, 2].map(index => put(adminHeaders, {
    operation_id: crypto.randomUUID(), expected_version: 1, program: { ...operation.program, nome: `Update ${index}` },
  })));
  assert.deepEqual(updates.map(result => result.status).sort(), [200, 409]);
  const replay = await (await read("/v1/programs/changes?after=1")).json();
  assert.equal(replay.cursor, "2");
  assert.equal(replay.events[0].version, 2);
  assert.equal((await read("/v1/programs/changes?after=3")).status, 409);
  const snapshot = await (await read("/v1/programs")).json();
  assert.equal(snapshot.cursor, replay.cursor);
  assert.equal(snapshot.programs[0].version, 2);
  const acknowledge = (cursor) => fetch(url + "/v1/programs/changes/checkpoint", {
    method: "PUT", headers: { ...readerHeaders, "content-type": "application/json" }, body: JSON.stringify({ cursor }),
  });
  assert.deepEqual(await (await acknowledge("2")).json(), { cursor: "2" });
  assert.deepEqual(await (await acknowledge("1")).json(), { cursor: "2" });
  assert.equal((await acknowledge("3")).status, 409);
  const connect = (after, headers, stream = "programs") => {
    const ws = new WebSocket(url.replace("http", "ws") + `/v1/${stream}/realtime?after=` + after, { headers });
    let receive;
    const messages = [];
    ws.on("message", raw => {
      const message = JSON.parse(raw.toString());
      if (receive) {
        receive(message);
        receive = null;
      } else messages.push(message);
    });
    const next = () => messages.length ? Promise.resolve(messages.shift()) : new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("missing journal frame")), 3000);
      receive = message => { clearTimeout(timer); resolve(message); };
    });
    return { ws, next };
  };
  const scriptWatcher = connect("0", readerHeaders, "scripts");
  try {
    const frame = await scriptWatcher.next();
    assert.equal(frame.type, "scripts");
    assert.deepEqual(frame.events, [1, 2].map(version => ({ script_id: scriptId, version, sequence: String(version) })));
    scriptWatcher.ws.send(JSON.stringify({ type: "ack", cursor: frame.cursor }));
    assert.deepEqual(await scriptWatcher.next(), { type: "confirmed", cursor: "2" });
    assert.equal((await native.saveScript(nativeSession.token, {
      ...scriptWrite, expectedVersion: 2, operationId: crypto.randomUUID(),
    })).version, 3);
    const next = await scriptWatcher.next();
    assert.equal(next.cursor, "3");
    scriptWatcher.ws.send(JSON.stringify({ type: "ack", cursor: next.cursor }));
    assert.deepEqual(await scriptWatcher.next(), { type: "confirmed", cursor: "3" });
  } finally {
    scriptWatcher.ws.terminate();
  }
  const scriptReplay = connect("2", readerHeaders, "scripts");
  try {
    assert.equal((await scriptReplay.next()).cursor, "3");
  } finally {
    scriptReplay.ws.terminate();
  }
  const denied = connect("0", auth(workstationB, body.token));
  assert.equal(await new Promise(resolve => denied.ws.once("error", error => resolve(error.message))), "Unexpected server response: 401");
  const encryption = {
    encryptString: (data) => Buffer.from(data),
    decryptString: (data) => data.toString(),
  };
  const fileConsumer = () => openLocalJournalReplica(replicaFile, encryption, {
    scope: idA,
    applyEvent: (rows, event) => [...rows.filter(row => row.program_id !== event.program_id), event],
  });
  await fileConsumer().installSnapshot({ cursor: "0", rows: [] });
  const firstConnection = connect("0", readerHeaders);
  try {
    const frame = await firstConnection.next();
    assert.equal(frame.type, "programs");
    assert.deepEqual(frame.events.map(event => event.sequence), ["1", "2"]);
    await fileConsumer().applyPage(frame);
  } finally {
    firstConnection.ws.terminate();
  }
  const secondConnection = connect("0", readerHeaders);
  const observer = connect("2", adminHeaders);
  try {
    const frame = await secondConnection.next();
    const consumer = fileConsumer();
    assert.equal((await consumer.read()).rows[0].version, 2);
    const receipt = await consumer.applyPage(frame);
    assert.equal((await consumer.read()).rows.length, 1);
    secondConnection.ws.send(JSON.stringify({ type: "ack", ...receipt }));
    assert.deepEqual(await secondConnection.next(), { type: "confirmed", cursor: "2" });
    assert.equal((await put(adminHeaders, { operation_id: crypto.randomUUID(), expected_version: 2,
      program: { ...operation.program, nome: "Live" } })).status, 200);
    const live = await secondConnection.next();
    const independentlyDelivered = await observer.next();
    assert.deepEqual(independentlyDelivered, live);
    assert.equal(live.cursor, "3");
    assert.equal(live.events[0].data.nome, "Live");
    await assert.rejects(consumer.applyPage({ cursor: "4", events: [{ ...live.events[0], sequence: "4" }] }), /journal_sequence_gap/);
    const persisted = await consumer.applyPage(live);
    secondConnection.ws.send(JSON.stringify({ type: "ack", ...persisted }));
    observer.ws.send(JSON.stringify({ type: "ack", cursor: independentlyDelivered.cursor }));
    assert.deepEqual(await secondConnection.next(), { type: "confirmed", cursor: "3" });
    assert.deepEqual(await observer.next(), { type: "confirmed", cursor: "3" });
    const [acknowledged] = await db`
      SELECT count(*)::int AS total FROM housemix_program_checkpoints WHERE tenant_id = ${idA} AND sequence = 3
    `;
    assert.equal(acknowledged.total, 2);
  } finally {
    secondConnection.ws.terminate();
    observer.ws.terminate();
  }
  const legacyPresenter = crypto.randomUUID();
  const fullProgram = {
    ...operation.program,
    apresentador_id: legacyPresenter,
    apresentadores_ids: [legacyPresenter],
    variavel: true,
    data_variavel: "2026-12-09",
    selo: "/media/selo.webp",
    capa: "/media/capa.webp",
    thumb: "/media/thumb.webp",
    classificacao_etaria: "Livre",
    tipo_programa: "Musical",
    ativo: false,
    deleted_at: "2026-12-09T12:00:00Z",
  };
  const nativeReplica = fileConsumer();
  let stopNative;
  const receivedByNative = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("native watcher did not apply event")), 5000);
    stopNative = native.watch(nativeSession.token, nativeReplica, snapshot => {
      if (snapshot.cursor !== "4") return;
      clearTimeout(timeout);
      resolve(snapshot);
    }, () => {});
  });
  try {
    const updated = await native.write(nativeSession.token, {
      id: programId, expected_version: 3, operation_id: crypto.randomUUID(), program: fullProgram,
    });
    assert.equal(updated.event.version, 4);
    const applied = await receivedByNative;
    assert.deepEqual(applied.programs[0].data, { ...fullProgram, descricao: null });
    assert.deepEqual((await native.read(nativeSession.token)).programs[0].data, applied.programs[0].data);
  } finally {
    stopNative();
  }
  const standby = await enroll(idA, "standby_server");
  const standbyLogin = await post("/v1/operators/login", admin, auth(standby));
  assert.equal(standbyLogin.status, 200);
  const standbyHeaders = auth(standby, (await standbyLogin.json()).token);
  const standbyOperator = await post("/v1/operators/login", creds, auth(standby));
  assert.equal(standbyOperator.status, 200);
  assert.equal((await read("/v1/programs/backup-checkpoint", adminHeaders)).status, 403);
  assert.equal((await read("/v1/programs/backup-checkpoint", auth(standby, (await standbyOperator.json()).token))).status, 403);
  assert.equal((await read("/v1/programs/backup-checkpoint", auth(standby))).status, 401);
  assert.equal((await put(standbyHeaders, { ...operation, expected_version: 4, operation_id: crypto.randomUUID() })).status, 403);
  const backupDirectory = await mkdtemp(join(tmpdir(), "housemix-ci-backup-"));
  const backupKey = crypto.randomBytes(32);
  try {
    const get = async path => {
      const response = await read(path, standbyHeaders);
      assert.equal(response.status, 200);
      return response.json();
    };
    const archived = await backupProgramsThroughCheckpoint({
      directory: backupDirectory, key: backupKey, tenantId: idA,
      loadCheckpoint: () => get("/v1/programs/backup-checkpoint"),
      loadPage: after => get("/v1/programs/changes?after=" + after),
    });
    assert.equal(archived.cursor, "4");
    assert.equal(archived.verified, true);
    assert.equal(archived.programs, 1);
  } finally {
    backupKey.fill(0);
    await rm(backupDirectory, { recursive: true, force: true });
  }
  console.log("PASS: Programs permissions, transactional journal, replay, retries, concurrent versions and verified standby backup");

  const logout = await post("/v1/operators/logout", {}, auth(workstationA, body.token));
  assert.equal(logout.status, 200);
  const afterLogout = await fetch(url + "/v1/operators/session", {
    headers: auth(workstationA, body.token),
  });
  assert.equal(afterLogout.status, 401);

  const relogin = await post("/v1/operators/login", creds, auth(workstationA));
  assert.equal(relogin.status, 200);
  const newer = await relogin.json();
  const revokePath = "/v1/operators/revoke";
  const managePath = "/v1/operators/manage";
  const inventory = await read(managePath,adminHeaders);
  assert.equal(inventory.status,200);
  const {devices}=await inventory.json();
  assert.ok(devices.some(d=>d.role==="primary_server"&&d.sessions>=1));
  assert.ok(devices.every(d=>Object.keys(d).sort().join(",")==="label,role,sessions"));
  const revokeRequest = { subject: "operator-one" };
  assert.equal((await post(revokePath, revokeRequest, auth(primaryA))).status, 401);
  assert.equal((await read(managePath, auth(primaryA))).status, 401);
  assert.equal((await post(revokePath, revokeRequest, auth(workstationA, newer.token))).status, 403);
  assert.equal((await read(managePath, auth(workstationA, newer.token))).status, 403);
  const operatorOnPrimary = await post("/v1/operators/login", creds, auth(primaryA));
  assert.equal(operatorOnPrimary.status, 200);
  assert.equal((await post(revokePath, { subject: "admin-one" },
    auth(primaryA, (await operatorOnPrimary.json()).token))).status, 403);
  assert.equal((await post(revokePath, { subject: "admin-one" }, adminHeaders)).status, 403);
  assert.equal((await post(revokePath, { subject: "other-owner" }, adminHeaders)).status, 404);
  const activeOperators = await native.listOperators(nativeSession.token);
  assert.deepEqual(activeOperators, {
    devices: (await (await read(managePath,adminHeaders)).json()).devices,
    users: [{ subject: "operator-one", email: "operator@test.example", role: "operator", status: "active" }],
    next: null,
  });
  assert.deepEqual(await native.listOperators(nativeSession.token, "operator-one"), { users: [], next: null });
  const disabled = await post(revokePath, revokeRequest, adminHeaders);
  assert.equal(disabled.status, 200);
  assert.equal(disabled.headers.get("cache-control"), "no-store");
  assert.equal((await disabled.json()).user.status, "disabled");
  assert.equal((await post(revokePath, revokeRequest, adminHeaders)).status, 200);
  assert.equal((await native.revokeOperator(nativeSession.token, revokeRequest.subject)).user.status, "disabled");
  const afterRevocation=await native.listOperators(nativeSession.token);
  assert.deepEqual(afterRevocation, { users: [], next: null, devices:(await (await read(managePath,adminHeaders)).json()).devices });
  assert.ok(afterRevocation.devices.reduce((n,d)=>n+d.sessions,0)<activeOperators.devices.reduce((n,d)=>n+d.sessions,0));
  const revoked = await fetch(url + "/v1/operators/session", {
    headers: auth(workstationA, newer.token),
  });
  assert.equal(revoked.status, 401, "local revocation takes effect without cloud access");
  assert.equal((await post("/v1/operators/login", creds, auth(workstationA))).status, 401);
  const [revokedSessions] = await db`SELECT count(*)::int AS active FROM local_operator_sessions
    WHERE tenant_id = ${idA} AND user_subject = 'operator-one' AND revoked_at IS NULL`;
  assert.equal(revokedSessions.active, 0);
  console.log("PASS: offline login, session binding, isolation and revocation");
} finally {
  if (server.exitCode === null && server.signalCode === null) {
    await new Promise(resolve => {
      server.once("exit", resolve);
      server.kill("SIGTERM");
    });
  }
  await db.end({ timeout: 5 });
  await unlink(replicaFile).catch(error => { if (error.code !== "ENOENT") throw error; });
  await rmdir(replicaPath);
}
