const assert = require("node:assert/strict");
const { test } = require("node:test");
const { randomUUID } = require("node:crypto");
const { createLocalProgramApi } = require("./local-program-api.cjs");

const environment = owner => ({ HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true", HOUSEMIX_PROGRAMS_API_URL: "http://127.0.0.1:8181",
  HOUSEMIX_PROGRAMS_OWNER_ID: owner, HOUSEMIX_PROGRAMS_DEVICE_KEY: "x".repeat(43) });
const credentials = { email: "synthetic@example.invalid", password: "synthetic-test-only" };
const response = value => new Response(JSON.stringify(value), { status: 200 });

test("native local login checks enrolled tenant before sending operator credentials", async () => {
  const owner = randomUUID(), calls = [];
  const api = createLocalProgramApi(environment(owner), async (url, opts) => {
    calls.push({ route: url.pathname, method: opts.method, body: opts.body });
    return response(url.pathname === "/v1/me" ? { device: { tenant_id: owner, device_role: "workstation" } } : { token: "synthetic" });
  });
  assert.equal((await api.session(credentials)).token, "synthetic");
  assert.deepEqual(calls.map(call => call.route), ["/v1/me", "/v1/operators/login"]);
  assert.equal(calls[0].body, undefined);
  assert.deepEqual(JSON.parse(calls[1].body), credentials);
});

test("incorrect station or standby enrollment cannot send local login password", async () => {
  const owner = randomUUID();
  for (const device of [{ tenant_id: randomUUID(), device_role: "primary_server" }, { tenant_id: owner, device_role: "standby_server" }]) {
    const calls = [];
    const api = createLocalProgramApi(environment(owner), async (url, opts) => {
      calls.push(url.pathname);
      assert.equal(opts.body, undefined);
      return response({ device });
    });
    await assert.rejects(api.session(credentials), /local_programs_device_scope_mismatch/);
    assert.deepEqual(calls, ["/v1/me"]);
  }
});

test("media accepts only complete, hash-verified images and enforces declared size while streaming", async () => {
  const { createHash } = require("node:crypto");
  const content = Buffer.from("synthetic artwork");
  const hash = createHash("sha256").update(content).digest("hex");
  const make = (data, length) => createLocalProgramApi(environment(randomUUID()), async (url, opts) => {
    assert.equal(url.pathname, `/v1/programs/media/${hash}`);
    assert.equal(opts.method, "GET");
    return new Response(data, { headers: { "content-type": "image/png", "content-length": String(length) } });
  });
  assert.equal(await make(content, content.length).media("token", hash), `data:image/png;base64,${content.toString("base64")}`);
  await assert.rejects(make(content, 1).media("token", hash), /program_media_integrity_failure/);
  await assert.rejects(make(content, content.length + 1).media("token", hash), /program_media_integrity_failure/);
  await assert.rejects(make(Buffer.alloc(content.length), content.length).media("token", hash), /program_media_integrity_failure/);
  await assert.rejects(make(content, "1.5").media("token", hash), /program_media_unavailable/);
});

test("commercial native list is bounded and paged, with no cloud fallback", async () => {
  const first = randomUUID(), second = randomUUID(), calls = [];
  const api = createLocalProgramApi(environment(randomUUID()), async (url, options) => {
    calls.push(url.pathname + url.search);
    assert.equal(options.headers["x-housemix-operator-session"], "synthetic");
    return response({rows: [{id: url.search ? second : first, version: 1, data: {texto: "Synthetic"}}], next: url.search ? null : first, canWrite: true, sourceCount: 2, conflicts: 0});
  });
  assert.equal((await api.commercialList("synthetic", "citations")).rows.length, 2);
  assert.deepEqual(calls, ["/v1/programs/commercial/citations", "/v1/programs/commercial/citations?after=" + first]);
  await assert.rejects(api.commercialList("synthetic", "unknown"), /invalid_commercial_domain/);
});

test("interactivity forwards only local allowlisted routes and binds the operator token natively", async () => {
  const calls = [];
  const api = createLocalProgramApi(environment(randomUUID()), async (url, options) => {
    calls.push({ path: url.pathname + url.search, ...options });
    assert.equal(url.origin, "http://127.0.0.1:8181");
    return response({ cursor: "3" });
  });
  const id = randomUUID();
  const operation = { operationId: randomUUID(), choice: 0 };
  assert.deepEqual(await api.interactivity("synthetic", { method: "GET", path: "/changes?after=2", body: { ignored: true } }), { cursor: "3" });
  await api.interactivity("synthetic", { method: "GET", path: "/changes?after=3&wait_ms=25000" });
  await api.interactivity("synthetic", {method:"GET",path:"/activities?kind=quiz&after="+id});
  await api.interactivity("synthetic", { method: "POST", path: "/activities/" + id + "/votes", body: operation });
  const recovery = {operationId:randomUUID(),kind:"quiz"};
  await api.interactivity("synthetic",{method:"POST",path:"/activities/"+id+"/import",body:recovery});
  for (const value of [
    { method: "GET", path: "https://example.invalid/activities" },
    { method: "GET", path: "/activities/../head" },
    { method: "GET", path: "/chat?after=1&tenant=other" },
    { method: "GET", path: "/changes?after=3&wait_ms=25001" },
    { method: "GET", path: "/activities?kind=quiz&tenant=other" },
    { method: "DELETE", path: "/activities/" + id },
    { method: "POST", path: "/chat", body: { message: "a".repeat(10000) } },
  ]) assert.throws(() => api.interactivity("synthetic", value), /invalid_interactivity_request/);
  assert.deepEqual(calls.map(({ path, method, body, headers }) => ({ path, method, body, token: headers["x-housemix-operator-session"] })), [
    { path: "/v1/interactivity/changes?after=2", method: "GET", body: undefined, token: "synthetic" },
    { path: "/v1/interactivity/changes?after=3&wait_ms=25000", method: "GET", body: undefined, token: "synthetic" },
    { path: "/v1/interactivity/activities?kind=quiz&after="+id, method: "GET", body: undefined, token: "synthetic" },
    { path: "/v1/interactivity/activities/" + id + "/votes", method: "POST", body: JSON.stringify(operation), token: "synthetic" },
    { path: "/v1/interactivity/activities/" + id + "/import", method: "POST", body: JSON.stringify(recovery), token: "synthetic" },
  ]);
});

test("desktop modules share the local catalogues, linked scripts, history and campaign media", async () => {
  const calls=[];
  const id=randomUUID();
  const bytes=Buffer.from("synthetic campaign audio");
  const hash=require("node:crypto").createHash("sha256").update(bytes).digest("hex");
  const api=createLocalProgramApi(environment(randomUUID()),async(url,options)=>{
    assert.equal(options.headers["x-housemix-operator-session"],"operator");
    calls.push(url.pathname+url.search);
    if(options.method==="POST")return response({reference:"/__housemix_program_media/"+hash});
    if(url.pathname.endsWith(hash))return new Response(bytes,{headers:{"content-type":"audio/mpeg","content-length":String(bytes.length)}});
    return response({rows:[],next:null,canWrite:true,sourceCount:0,conflicts:0});
  });
  for(const domain of ["presenters","clients","agenda","blitz","campaigns","ads-categories"]){
    await api.commercialList("operator",domain);
  }
  await api.agendaScript("operator",{program:"Jornal & Música",airDate:"2026-12-13"});
  await api.blitzHistory("operator");
  await api.interactivityHistory("operator",{kind:"quiz",after:id});
  await api.commercialReport("operator",id);
  await api.commercialUpload("operator",{domain:"campaigns",mime:"audio/mpeg",bytes});
  assert.match(await api.media("operator",hash),/^data:audio\/mpeg;base64,/);
  assert.deepEqual(calls.slice(6),[
    "/v1/programs/scripts?program=Jornal+%26+M%C3%BAsica&airDate=2026-12-13",
    "/v1/programs/blitz-history",
    "/v1/programs/interaction-history?kind=quiz&after="+id,
    "/v1/programs/ads-report?campaign="+id,
    "/v1/programs/commercial/media?domain=campaigns",
    "/v1/programs/media/"+hash,
  ]);
});

test("studio feeds and teleprompter keep the operator session and use fixed local routes", async () => {
  const calls=[];
  const generation=randomUUID();
  const xml='<?xml version="1.0"?><studio/>';
  const api=createLocalProgramApi(environment(randomUUID()),async(url,options)=>{
    assert.equal(options.headers["x-housemix-operator-session"],"operator");
    calls.push(url.pathname+url.search);
    if(url.pathname.endsWith(".xml"))return new Response(xml,{headers:{
      "content-type":"application/xml; charset=utf-8","content-length":String(Buffer.byteLength(xml)),
    }});
    return response({generation,cursor:"1",events:[]});
  });
  const kinds=["broadcast","studio-images","geral","enquete","batalha","quiz","tclock-shows","vmix-live","logos"];
  for(const feed of kinds)assert.equal(await api.studioXml("operator",feed),xml);
  await api.scriptTicker("operator",generation);
  await api.studioScene("operator",generation);
  await api.teleprompter("operator",{action:"read",after:"0",generation});
  await api.teleprompter("operator",{action:"ensure"});
  await api.teleprompter("operator",{action:"send",event:{event:"tp-command",payload:{action:"pause"}}});
  await assert.rejects(api.studioXml("operator","https://other.invalid/feed.xml"),/invalid_studio_xml/);
  await assert.rejects(api.studioXml("operator","geral.xml"),/invalid_studio_xml/);
  await assert.rejects(api.studioXml("operator","tempo"),/invalid_studio_xml/);
  assert.throws(()=>api.teleprompter("operator",{action:"read",after:"0&scope=other",generation}),/invalid_teleprompter_cursor/);
  assert.deepEqual(calls,[
    ...kinds.map(kind=>"/v1/programs/"+kind+".xml"),
    "/v1/programs/scripts?ticker=1&selected="+generation,
    "/v1/programs/commercial/studio-web/"+generation,
    "/v1/programs/teleprompter-live?after=0&generation="+generation,
    "/v1/programs/teleprompter-active",
    "/v1/programs/teleprompter-live",
  ]);
});

test("usage panel reads only the local telemetry routes, without operator session", async () => {
  const calls = [];
  const api = createLocalProgramApi(environment(randomUUID()), async (url, opts) => {
    calls.push({ route: url.pathname + url.search, method: opts.method, session: opts.headers["x-housemix-operator-session"] });
    return response({ ok: true });
  });
  const id = randomUUID();
  await api.telemetry({ op: "dashboard" });
  await api.telemetry({ op: "errors", month: "2026-12" });
  await api.telemetry({ op: "report", month: "2026-11" });
  await api.telemetry({ op: "resolve", id });
  await api.telemetry({ op: "error", name: "XML atrasado", module: "vmix" });
  assert.deepEqual(calls.map(call => call.method + " " + call.route), [
    "GET /v1/telemetry/dashboard", "GET /v1/telemetry/errors?month=2026-12", "GET /v1/telemetry/report?month=2026-11",
    "POST /v1/telemetry/errors/" + id + "/resolve", "POST /v1/telemetry/errors"]);
  assert.ok(calls.every(call => call.session === undefined));
  for (const bad of [{ op: "delete" }, { op: "errors", month: "2026-13" }, { op: "resolve", id: "../x" }, { op: "error", name: 1, module: "x" }])
    assert.throws(() => api.telemetry(bad), /invalid_/);
});
