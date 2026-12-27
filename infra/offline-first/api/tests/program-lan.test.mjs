import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { createPrivateKey, randomBytes, randomUUID, X509Certificate } from "node:crypto";
import { WebSocket } from "ws";
import { createSnapshotLanServer, lanWorkstationEnrollment } from "../snapshot-lan.mjs";
import { attachProgramRealtime } from "../program-realtime.mjs";
import clientModule from "../../../../desktop/local-program-api.cjs";
import musicModule from "../../../../desktop/local-music-api.cjs";
import tlsModule from "../../../../desktop/local-program-tls.cjs";
import lanDiscovery from "../../../../desktop/lan-discovery.cjs";
import workstationPairing from "../../../../desktop/workstation-pairing.cjs";
import { resolveTlsOptions } from "../tls-config.mjs";

test("explicit LAN pairing reaches only the workstation enrollment handler", async t => {
  const dir = mkdtempSync(join(tmpdir(), "housemix-workstation-lan-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cert = join(dir, "cert.pem"), key = join(dir, "key.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key,
    "-out", cert, "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1,IP:127.0.0.2"], { stdio: "ignore" });
  const pem = readFileSync(cert);
  const server = createSnapshotLanServer({
    tls: { cert: pem, key: readFileSync(key) }, allows: peer => peer === "127.0.0.1", programs: true, enrollment: true,
    handle(req, res) { res.writeHead(req[lanWorkstationEnrollment] ? 201 : 500).end(); },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const transport = tlsModule.pinnedProgramFetch({ ca: pem });
  const base = `https://127.0.0.1:${server.address().port}`;
  assert.equal((await transport(new URL(base + "/v1/devices/enroll"), { method: "POST" })).status, 201);
  assert.equal((await transport(new URL(base + "/v1/devices/enroll"), { method: "POST", headers: { origin: "https://fixture.invalid" } })).status, 404);
  assert.equal((await transport(new URL(base + "/v1/devices/workstation-invites"), { method: "POST" })).status, 404);
  const tenant = randomUUID(), sourceOwner = randomUUID();
  const savedLocation = join(dir, "synthetic-profile.enc");
  const requests = [];
  let responseTenant = tenant;
  let loseResponse = true;
  const pairing = workstationPairing.createWorkstationPairing({
    filename: savedLocation,
    encryption: { encryptString: value => Buffer.from(value), decryptString: bytes => bytes.toString() },
    discover: async () => new URL("https://192.168.12.22:8787/"),
    transport: tls => async (url, request) => {
      assert.equal(url.pathname, "/v1/devices/enroll");
      assert.equal(tls.rejectUnauthorized, true);
      requests.push(JSON.parse(request.body));
      if (loseResponse) { loseResponse = false; throw Error("lost_response"); }
      return Response.json({ device: { device_role: "workstation", tenant_id: responseTenant,
        source_owner_id: sourceOwner, tenant_slug: "synthetic-station" } });
    },
  });
  const input = { invite: randomBytes(32).toString("base64url"), label: "S1", certificate: pem.toString() };
  await assert.rejects(pairing.pair(input), /lost_response/);
  assert.equal((await pairing.load()).status, "pending");
  assert.deepEqual(await pairing.pair(input), { slug: "synthetic-station" });
  assert.deepEqual(requests[0], requests[1]);
  const saved = await pairing.load();
  const env = workstationPairing.workstationEnvironment(saved, {});
  assert.equal(saved.invite, undefined);
  assert.equal(env.HOUSEMIX_PROGRAMS_OWNER_ID, tenant);
  assert.equal(env.HOUSEMIX_MUSIC_SOURCE_OWNER_ID, sourceOwner);
  assert.equal(env.HOUSEMIX_PROGRAMS_API_URL, undefined);
  await assert.rejects(pairing.pair(input), /workstation_already_paired/);
  responseTenant = randomUUID();
  const recovery = { ...input, invite: randomBytes(32).toString("base64url"), replacePrevious: true };
  await assert.rejects(pairing.pair(recovery), /workstation_recovery_station_mismatch/);
  assert.deepEqual(await pairing.load(), saved);
  responseTenant = tenant;
  loseResponse = true;
  recovery.invite = randomBytes(32).toString("base64url");
  await assert.rejects(pairing.pair(recovery), /lost_response/);
  assert.deepEqual(await pairing.load(), saved);
  assert.equal((await pairing.pendingAttempt()).status, "pending");
  assert.deepEqual(await pairing.pair(recovery), { slug: saved.slug });
  assert.deepEqual(requests.at(-1), requests.at(-2));
  assert.notEqual((await pairing.load()).deviceKey, saved.deviceKey);
  assert.equal(await pairing.pendingAttempt(), null);
});

test("LAN discovery accepts a response only from the pinned certificate for the active challenge and peer IP", t => {
  const dir = mkdtempSync(join(tmpdir(), "housemix-discovery-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cert = join(dir, "cert.pem"), key = join(dir, "key.pem");
  const peer = "192.168.12.20";
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key,
    "-out", cert, "-days", "1", "-subj", "/CN=Station", "-addext", "subjectAltName=IP:" + peer], { stdio: "ignore" });
  const nonce = randomBytes(32).toString("base64url");
  const options = { nonce, peer, port: 8080, certificate: new X509Certificate(readFileSync(cert)) };
  const signed = lanDiscovery.signAdvertisement({ nonce, address: peer, port: 8080 }, createPrivateKey(readFileSync(key)));
  assert.equal(lanDiscovery.verifyAdvertisement(signed, options)?.href, "https://192.168.12.20:8080/");
  assert.equal(lanDiscovery.verifyAdvertisement(signed, { ...options, nonce: randomBytes(32).toString("base64url") }), null);
  assert.equal(lanDiscovery.verifyAdvertisement(signed, { ...options, peer: "192.168.12.21" }), null);
  assert.equal(lanDiscovery.verifyAdvertisement(signed, { ...options, port: 8081 }), null);
  const [payload, proof] = JSON.parse(signed);
  const modified = JSON.stringify([payload, (proof[0] === "A" ? "B" : "A") + proof.slice(1)]);
  assert.equal(lanDiscovery.verifyAdvertisement(modified, options), null);
  const preEnrolled = {
    HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true",
    HOUSEMIX_PROGRAMS_LAN_APPROVED: "true",
    HOUSEMIX_PROGRAMS_LAN_CERT_FILE: cert,
    HOUSEMIX_PROGRAMS_LAN_PORT: "8080",
    HOUSEMIX_PROGRAMS_OWNER_ID: randomUUID(),
    HOUSEMIX_PROGRAMS_DEVICE_KEY: "x".repeat(43),
  };
  const api = clientModule.createLocalProgramApi(preEnrolled);
  assert.equal(api.serverHostname, undefined);
  // A linked secondary writes to the principal, but never acts as the principal itself.
  assert.equal(api.localWriterAllowed, true);
  assert.equal(api.loopback, false);
  assert.throws(() => api.inviteWorkstation("x"), /requires_primary/);
  assert.throws(() => clientModule.createLocalProgramApi({ ...preEnrolled, HOUSEMIX_PROGRAMS_LAN_APPROVED: "false" }),
    /programs_lan_requires_pinned_tls/);
});

test("a managed identity stays pinned after a private IP change", t => {
  const dir = mkdtempSync(join(tmpdir(), "housemix-managed-discovery-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cert = join(dir, "cert.pem"), key = join(dir, "key.pem");
  const hostname = `housemix-${randomUUID().replaceAll("-", "")}.invalid`;
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key,
    "-out", cert, "-days", "1", "-subj", `/CN=${hostname}`, "-addext", "subjectAltName=DNS:" + hostname], { stdio: "ignore" });
  const pem = readFileSync(cert, "utf8");
  const certificate = new X509Certificate(pem);
  const privateKey = readFileSync(key, "utf8");
  assert.equal(resolveTlsOptions({ HOUSEMIX_API_TLS: "true", HOUSEMIX_TLS_CERT_PEM: pem,
    HOUSEMIX_TLS_KEY_PEM: privateKey }).cert, pem);
  const tls = tlsModule.privateProgramTls(undefined, { HOUSEMIX_PROGRAMS_LAN_APPROVED: "true", HOUSEMIX_PROGRAMS_LAN_CERT_PEM: pem });
  const nonce = randomBytes(32).toString("base64url");
  for (const peer of ["192.168.12.20", "10.17.5.49"]) {
    const signed = lanDiscovery.signAdvertisement({ nonce, address: peer, port: 8787 }, createPrivateKey(privateKey));
    assert.equal(lanDiscovery.verifyAdvertisement(signed, { nonce, peer, port: 8787, certificate })?.hostname, peer);
    assert.equal(tls.checkServerIdentity(peer, certificate.toLegacyObject()), undefined);
  }
  assert.ok(tls.checkServerIdentity("8.8.8.8", certificate.toLegacyObject()));
  assert.match(tls.checkServerIdentity("192.168.12.20", { fingerprint256: "different" }).message, /mismatch/);
});

test("Programs pilot TLS supports authenticated clients but not enrollment, backup or browser routes", { timeout: 10000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "housemix-program-lan-"));
  const cert = join(dir, "cert.pem"), key = join(dir, "key.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key,
    "-out", cert, "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1,IP:127.0.0.2"], { stdio: "ignore" });
  const tenant = randomUUID(), device = { id: randomUUID(), tenant_id: tenant, device_role: "workstation" };
  const deviceKey = "x".repeat(43), token = "local-test-session";
  const auth = h => h.authorization === "Bearer " + deviceKey;
  let allowed = true;
  const server = createSnapshotLanServer({ tls: { cert: readFileSync(cert), key: readFileSync(key) },
    allows: peer => allowed && peer === "127.0.0.1", programs: true, handle(req, res) {
      res.setHeader("Content-Type", "application/json");
      if (!auth(req.headers)) { res.writeHead(401).end(JSON.stringify({ error: "invalid_device" })); return; }
      if (req.url === "/v1/me") return res.end(JSON.stringify({ device }));
      if (req.url === "/v1/operators/login") { req.resume(); return res.end(JSON.stringify({ token })); }
      if (req.headers["x-housemix-operator-session"] !== token) return res.writeHead(401).end(JSON.stringify({ error: "invalid_session" }));
      res.end(JSON.stringify({ cursor: "0", programs: [] }));
    } });
  const rt = attachProgramRealtime(server, async () => [], async headers => auth(headers) &&
    headers["x-housemix-operator-session"] === token ? device : null, { allowUpgrade: server.allowProgramsUpgrade });
  let ws;
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = "https://127.0.0.1:" + server.address().port;
    const env = { HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true", HOUSEMIX_PROGRAMS_LAN_APPROVED: "true",
      HOUSEMIX_PROGRAMS_LAN_CERT_FILE: cert, HOUSEMIX_PROGRAMS_API_URL: base,
      HOUSEMIX_PROGRAMS_DEVICE_KEY: deviceKey, HOUSEMIX_PROGRAMS_OWNER_ID: tenant };
    const api = clientModule.createLocalProgramApi(env);
    assert.equal((await api.session({ email: "test@example.invalid", password: "test" })).token, token);
    assert.deepEqual(await api.read(token), { cursor: "0", programs: [] });
    const tls = tlsModule.privateProgramTls(new URL(base), env);
    const request = tlsModule.pinnedProgramFetch(tls);
    const call = (path, method = "GET", headers = {}) => request(new URL(path, base), { method, headers });
    assert.equal((await call("/v1/devices/enroll", "POST")).status, 404);
    for (const [method, path] of [["GET", "/v1/programs/backup-checkpoint"], ["GET", "/v1/backups/files-restore"], ["GET", "/v1/operators/manage"],
      ["POST", "/v1/operators/provision"], ["POST", "/v1/operators/revoke"], ["POST", "/v1/devices/workstation-invites"],
      ["POST", `/v1/devices/station/${randomUUID()}/revoke`], ["PUT", "/v1/music"], ["DELETE", "/v1/programs"]])
      assert.equal((await call(path, method)).status, 404, method + " " + path);
    // Every screen of the House Mix reads and writes through these: refused only for lack of a session (401), never hidden.
    for (const [method, path] of [["GET", "/v1/programs/commercial/clients"], ["GET", "/v1/programs/scripts-full"], ["GET", "/v1/programs/geral.xml"],
      ["GET", "/v1/programs/logos.xml"], ["GET", "/v1/devices/station"], ["POST", "/v1/operators/resume"], ["POST", "/v1/programs/commercial/media"],
      ["PUT", `/v1/programs/commercial/vmix-buttons/${randomUUID()}`], ["PUT", `/v1/programs/scripts/${randomUUID()}`], ["PUT", `/v1/programs/${randomUUID()}`],
      ["POST", `/v1/programs/scripts/${randomUUID()}/fm-xml`]])
      assert.equal((await call(path, method)).status, 401, method + " " + path);
    assert.equal((await call("/v1/programs", "GET", { origin: "https://example.invalid" })).status, 404);
    assert.equal((await call("/v1/programs")).status, 401);
    await assert.rejects(fetch(base + "/v1/me"));
    ws = new WebSocket(base.replace("https:", "wss:") + "/v1/programs/realtime?after=0",
      { ...tls, headers: { authorization: "Bearer " + deviceKey, "x-housemix-operator-session": token } });
    await once(ws, "open");
    ws.terminate();
    allowed = false;
    assert.equal((await call("/v1/programs")).status, 403);
    ws = new WebSocket(base.replace("https:", "wss:") + "/v1/programs/realtime?after=0",
      { ...tls, headers: { authorization: "Bearer " + deviceKey, "x-housemix-operator-session": token } });
    await assert.rejects(once(ws, "open"), /403/);
    assert.throws(() => clientModule.createLocalProgramApi({ ...env, HOUSEMIX_PROGRAMS_API_URL: "http://192.168.1.10" }), /pinned_tls/);
    assert.throws(() => clientModule.createLocalProgramApi({ ...env, HOUSEMIX_PROGRAMS_API_URL: "https://192.168.1.10", HOUSEMIX_PROGRAMS_LAN_APPROVED: "" }), /pinned_tls/);
  } finally {
    ws?.terminate();
    rt.close();
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Music TLS pilot exposes read-only routes and authenticated independent WebSocket", {timeout:10000}, async()=>{
  const dir=mkdtempSync(join(tmpdir(),"housemix-music-lan-")),cert=join(dir,"cert.pem"),key=join(dir,"key.pem");
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-keyout",key,"-out",cert,"-days","1","-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.1,IP:127.0.0.2"],{stdio:"ignore"});
  const tenant=randomUUID(),device={id:randomUUID(),tenant_id:tenant,device_role:"workstation"};
  const deviceKey="m".repeat(43),token="music-test-session",auth=h=>h.authorization==="Bearer "+deviceKey;
  let peerAllowed=true;
  const server=createSnapshotLanServer({tls:{cert:readFileSync(cert),key:readFileSync(key)},allows:p=>peerAllowed&&p==="127.0.0.1",music:true,handle(req,res){
    res.setHeader("Content-Type","application/json");
    if(!auth(req.headers))return res.writeHead(401).end(JSON.stringify({error:"invalid_device"}));
    if(req.url==="/v1/me")return res.end(JSON.stringify({device}));
    if(req.url==="/v1/operators/login"){req.resume();return res.end(JSON.stringify({token,user:{role:"viewer"}}));}
    if(req.headers["x-housemix-operator-session"]!==token)return res.writeHead(401).end(JSON.stringify({error:"invalid_session"}));
    res.end(JSON.stringify({cursor:"0",state:null,history:[]}));
  }});
  const realtime=attachProgramRealtime(server,async()=>[],async h=>auth(h)&&h["x-housemix-operator-session"]===token?device:null,
    {stream:"music",allowUpgrade:server.allowMusicUpgrade,loadEvents:async()=>[]});
  let ws;
  try{
    server.listen(0,"127.0.0.1");await once(server,"listening");
    const base="https://127.0.0.1:"+server.address().port;
    const env={HOUSEMIX_ENABLE_LOCAL_MUSIC:"true",HOUSEMIX_MUSIC_API_URL:base,HOUSEMIX_MUSIC_TENANT_ID:tenant,
      HOUSEMIX_MUSIC_DEVICE_KEY:deviceKey,HOUSEMIX_MUSIC_LAN_APPROVED:"true",HOUSEMIX_MUSIC_LAN_CERT_FILE:cert};
    const api=musicModule.createLocalMusicApi(env);
    assert.equal((await api.session({email:"test@example.invalid",password:"test"})).token,token);
    assert.deepEqual(await api.read(token),{cursor:"0",state:null,history:[]});
    const tls=tlsModule.privateProgramTls(new URL(base),{HOUSEMIX_PROGRAMS_LAN_APPROVED:"true",HOUSEMIX_PROGRAMS_LAN_CERT_FILE:cert});
    const call=(path,method="GET",headers={})=>tlsModule.pinnedProgramFetch(tls)(new URL(path,base),{method,headers});
    const headers={authorization:"Bearer "+deviceKey,"x-housemix-operator-session":token};
    for(const path of ["/v1/music","/v1/music/replay","/v1/operators/provision"])assert.equal((await call(path,"PUT",headers)).status,404);
    assert.equal((await call("/v1/programs","GET",headers)).status,404);
    assert.equal((await call("/v1/music","GET",{...headers,origin:"https://example.invalid"})).status,404);
    assert.equal((await call("/v1/music")).status,401);
    ws=new WebSocket(base.replace("https:","wss:")+"/v1/music/realtime?after=0",{...tls,headers});
    await once(ws,"open");ws.terminate();
    peerAllowed=false;assert.equal((await call("/v1/music","GET",headers)).status,403);
    assert.throws(()=>musicModule.createLocalMusicApi({...env,HOUSEMIX_MUSIC_API_URL:"http://192.168.1.10"}),/pinned_tls/);
    const remote=musicModule.createLocalMusicApi({...env,HOUSEMIX_MUSIC_API_URL:"https://192.168.1.10"});
    assert.equal(remote.localWriterAllowed,true);
    assert.equal(remote.loopback,false);
    assert.throws(()=>remote.write(token,{}),/music_lan_read_only/);
  }finally{ws?.terminate();realtime.close();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});}
});
