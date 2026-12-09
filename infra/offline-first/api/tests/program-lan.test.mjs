import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { createSnapshotLanServer } from "../snapshot-lan.mjs";
import { attachProgramRealtime } from "../program-realtime.mjs";
import clientModule from "../../../../desktop/local-program-api.cjs";
import musicModule from "../../../../desktop/local-music-api.cjs";
import tlsModule from "../../../../desktop/local-program-tls.cjs";

test("Programs pilot TLS supports authenticated clients but not enrollment, backup or browser routes", { timeout: 10000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "housemix-program-lan-"));
  const cert = join(dir, "cert.pem"), key = join(dir, "key.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key,
    "-out", cert, "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1"], { stdio: "ignore" });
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
    assert.equal((await call("/v1/programs/backup-checkpoint")).status, 404);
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
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-keyout",key,"-out",cert,"-days","1","-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.1"],{stdio:"ignore"});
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
    assert.equal(remote.localWriterAllowed,false);
    assert.throws(()=>remote.write(token,{}),/music_lan_read_only/);
  }finally{ws?.terminate();realtime.close();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});}
});
