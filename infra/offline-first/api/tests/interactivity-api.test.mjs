import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import postgres from "postgres";
import { registerLocalOperatorRoutes } from "../local-operator-routes.mjs";
import { registerInteractivityRoutes, parseActivityOperation, activityTransition } from "../interactivity-routes.mjs";
import { registerListenerVotes,issueLocalListenerInvite } from "../listener-votes.mjs";
import { forwardListenerVote, listenerUpstreams } from "../gateway-listener-votes.mjs";

const digest = value => createHash("sha256").update(value).digest();
const quiz = { expectedVersion: 0, kind: "quiz", title: "Quiz local", state: "draft", choices: ["Primeira", "Segunda"], answer: 0 };

test("validates activity choices and prevents rewriting live outcomes", () => {
  const operationId = randomUUID();
  assert.ok(parseActivityOperation({ ...quiz, operationId }));
  assert.equal(parseActivityOperation({ ...quiz, operationId, choices: ["A", " A "] }), null);
  assert.equal(parseActivityOperation({ ...quiz, operationId, kind: "battle" }), null);
  assert.equal(parseActivityOperation({ ...quiz, operationId, answer: 2 }), null);
  const current = { ...quiz, state: "open", version: 1 };
  assert.equal(activityTransition(current, { ...quiz, expectedVersion: 1, state: "closed" }), true);
  assert.equal(activityTransition(current, { ...quiz, expectedVersion: 1, state: "closed", answer: 1 }), false);
  assert.equal(activityTransition({ ...current, state: "closed" }, { ...quiz, expectedVersion: 1 }), false);
});

test("a long poll releases its waiter and returns no events after session revocation", async () => {
  const routes = new Map();
  const app = Object.fromEntries(["get", "put", "post"].map(method => [
    method, (path, _auth, handler) => routes.set(method + " " + path, handler),
  ]));
  let sessionActive = true;
  let onWait;
  let finished = false;
  const waiting = new Promise(resolve => { onWait = resolve; });
  const db = async strings => strings.join("").includes("FROM local_devices") ? [{ active: true }] : [];
  registerInteractivityRoutes(app, db, () => {}, async () => sessionActive ? { role: "viewer" } : null, {
    waitForChange: () => ({ ready: new Promise(resolve => onWait(resolve)), finish: () => { finished = true; } }),
  });
  const request = { query: { after: "0", wait_ms: "25000" }, device: { id: randomUUID(), tenant_id: randomUUID() } };
  let status = 200;
  let payload;
  const res = { set: () => res, status: code => { status = code; return res; }, json: value => { payload = value; } };
  const response = routes.get("get /v1/interactivity/changes")(request, res);
  const wake = await waiting;
  sessionActive = false;
  wake();
  await response;
  assert.equal(status, 401);
  assert.deepEqual(payload, { error: "invalid_local_session" });
  assert.equal(finished, true);
});

const databaseUrl = process.env.HOUSEMIX_INTERACTIVITY_TEST_DATABASE_URL;
test("persists tenant-scoped interactivity, fences writes and reveals quiz answers on closure", { skip: !databaseUrl }, async () => {
  const url = new URL(databaseUrl);
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname !== "/housemix_test") {
    throw Error("Requires a disposable local housemix_test database");
  }
  const db = postgres(url.toString(), { max: 5 });
  const routes = new Map();
  const app = Object.fromEntries(["get", "put", "post", "delete"].map(method => [
    method, (path, ...handlers) => routes.set(method + " " + path, handlers.at(-1)),
  ]));
  const authenticateDevice = () => {};
  const resolveSession = registerLocalOperatorRoutes(app, db, authenticateDevice);
  let events = 0;
  let onWait;
  let finished = 0;
  const pairingKey=randomBytes(32);
  registerListenerVotes(app, db, authenticateDevice, resolveSession,{pairingKey,onCommitted:()=>{events++;}});
  registerInteractivityRoutes(app, db, authenticateDevice, resolveSession, {
    listenerVotes:true,
    onCommitted: () => { events++; },
    waitForChange: (_tenant, _res, ms) => {
      if (!onWait) return null;
      assert.equal(ms, 25000);
      let wake;
      const ready = new Promise(resolve => { wake = resolve; });
      onWait(wake);
      return { ready, finish: () => { finished++; } };
    },
  });

  async function station() {
    const slug = "test-interactivity-" + randomUUID();
    const [tenant] = await db`INSERT INTO tenants(slug, display_name) VALUES (${slug}, 'Test station') RETURNING id`;
    const [device] = await db`INSERT INTO local_devices (tenant_id, device_key_hash, label, device_role, status)
      VALUES (${tenant.id}, ${randomBytes(32)}, 'Test device', 'primary_server', 'active') RETURNING id, tenant_id, device_role`;
    return device;
  }
  async function login(device, role) {
    const subject = randomUUID();
    const token = randomBytes(32).toString("base64url");
    await db`INSERT INTO local_operator_accounts (tenant_id, user_subject, email, password_verifier, role)
      VALUES (${device.tenant_id}, ${subject}, ${subject + "@example.test"}, 'fixture-only', ${role})`;
    await db`INSERT INTO local_operator_sessions (tenant_id, user_subject, device_id, session_hash, expires_at)
      VALUES (${device.tenant_id}, ${subject}, ${device.id}, ${digest(token)}, now() + interval '5 minutes')`;
    return { device, token, get: header => header === "x-housemix-operator-session" ? token : undefined };
  }
  async function call(actor, route, body, { id, sha, query = {} } = {}) {
    const handler = routes.get(route);
    let status = 200;
    let payload;
    const reply = {
      set: () => reply,
      type: () => reply,
      status: code => { status = code; return reply; },
      sendStatus: code => { status = code; return reply; },
      send: data => { payload = data; return reply; },
      json: data => { payload = data; return reply; },
    };
    await handler({ ...actor, body, query, params: { id, sha, activityId:id } }, reply);
    return { status, payload };
  }
  try {
    const device = await station();
    const [owner, operator, viewer, foreign] = await Promise.all([
      login(device, "owner"), login(device, "operator"), login(device, "viewer"),
      station().then(peer => login(peer, "owner")),
    ]);
    const id = randomUUID();
    const draft = { ...quiz, operationId: randomUUID() };
    const editorRoute = "put /v1/interactivity/activities/:id";
    const listRoute = "get /v1/interactivity/activities";
    const results = "get /v1/interactivity/activities/:id/results";
    const vote = "post /v1/interactivity/activities/:id/votes";
    assert.equal((await call(operator, editorRoute, draft, { id })).status, 403);
    assert.equal((await call(owner, editorRoute, draft, { id })).status, 201);
    assert.equal((await call(owner, editorRoute, draft, { id })).payload.duplicate, true);
    assert.equal((await call(viewer, listRoute)).payload.rows.length, 0);
    assert.equal((await call(owner, editorRoute, { ...draft, expectedVersion: 1, operationId: randomUUID(), state: "open" }, { id })).status, 200);
    assert.equal((await call(viewer, listRoute)).payload.rows[0].answer, null);
    assert.equal((await call(foreign, results, undefined, { id })).status, 404);
    const voteInput = { operationId: randomUUID(), choice: 0 };
    assert.equal((await call(viewer, vote, voteInput, { id })).status, 403);
    assert.equal((await call(operator, vote, voteInput, { id })).status, 201);
    assert.equal((await call(operator, vote, voteInput, { id })).payload.duplicate, true);
    assert.equal((await call(operator, vote, { ...voteInput, operationId: randomUUID() }, { id })).status, 409);
    for(const [start,end,expected] of [[60000,120000,409],[-60000,60000,201],[-120000,-60000,409]]){
      const scheduledId=randomUUID();
      const schedule={from:new Date(Date.now()+start).toISOString(),until:new Date(Date.now()+end).toISOString()};
      assert.equal((await call(owner,editorRoute,{...quiz,operationId:randomUUID(),schedule},{id:scheduledId})).status,201);
      assert.equal((await call(owner,editorRoute,{...quiz,operationId:randomUUID(),expectedVersion:1,state:"open"},{id:scheduledId})).status,200);
      assert.equal((await call(operator,vote,{operationId:randomUUID(),choice:0},{id:scheduledId})).status,expected);
      const publicResult=await call(viewer,results,undefined,{id:scheduledId});
      assert.equal(publicResult.status,start>0?404:200);
      if(end<0)assert.equal(publicResult.payload.answer,0);
      // Close the fixture so that the later Gateway test still selects its original poll.
      assert.equal((await call(owner,editorRoute,{...quiz,operationId:randomUUID(),expectedVersion:2,state:"closed"},{id:scheduledId})).status,200);
    }
    const sourceOwner=randomUUID(), sourceStation=randomUUID();
    await db`INSERT INTO housemix_station_imports(tenant_id,source_station_id,source_owner_id,source_digest)
      VALUES(${device.tenant_id},${sourceStation},${sourceOwner},${"0".repeat(64)})`;
    const mediaBytes=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
    const mediaHash=createHash("sha256").update(mediaBytes).digest("hex");
    await db`INSERT INTO housemix_station_media(tenant_id,sha256,mime,content)
      VALUES(${device.tenant_id},${mediaHash},'image/png',${mediaBytes})`;
    const mediaId=randomUUID();
    const mediaDraft={...quiz,media:{answer:"/__housemix_program_media/"+mediaHash},operationId:randomUUID()};
    assert.equal((await call(owner,editorRoute,{...mediaDraft,media:{answer:"/__housemix_program_media/"+"a".repeat(64)}},{id:mediaId})).status,409);
    assert.equal((await call(owner,editorRoute,mediaDraft,{id:mediaId})).status,201);
    assert.equal((await call(owner,listRoute)).payload.rows.find(row=>row.id===mediaId).media.answer,mediaDraft.media.answer);
    assert.equal((await call(owner,editorRoute,{...quiz,expectedVersion:1,state:"open",operationId:randomUUID()},{id:mediaId})).status,200);
    assert.equal((await call(viewer,listRoute)).payload.rows.find(row=>row.id===mediaId).media,null);
    assert.equal((await call(owner,editorRoute,{...quiz,expectedVersion:2,state:"closed",operationId:randomUUID()},{id:mediaId})).status,200);
    assert.equal((await call(viewer,listRoute)).payload.rows.find(row=>row.id===mediaId).media.answer,mediaDraft.media.answer);
    for(const kind of ["poll","battle","quiz"]){
      const oldId=randomUUID();
      const legacy={pergunta:"Legacy question",resposta1:"A",resposta2:"B",resposta_correta:2,
        artista1_nome:"Artist A",artista2_nome:"Artist B",imagem_resposta:mediaDraft.media.answer,data_quiz:"2026-12-12",horario_inicio:"23:30",horario_fim:"00:30"};
      await db`INSERT INTO housemix_commercial_records(tenant_id,domain,id,version,inactive,data)
        VALUES(${device.tenant_id},${kind+"-history"},${oldId},1,false,${db.json(legacy)})`;
      const route="post /v1/interactivity/activities/:id/import";
      const body={kind,operationId:randomUUID()};
      assert.equal((await call(viewer,route,body,{id:oldId})).status,403);
      assert.equal((await call(foreign,route,body,{id:oldId})).status,404);
      const imported=await call(owner,route,body,{id:oldId});
      assert.equal(imported.status,201);
      assert.equal(imported.payload.id,oldId);
      assert.equal(imported.payload.state,"draft");
      if(kind==="quiz")assert.equal(imported.payload.media.answer,mediaDraft.media.answer);
      assert.equal(new Date(imported.payload.scheduled_until)-new Date(imported.payload.scheduled_from),3600000);
      assert.equal((await call(owner,route,body,{id:oldId})).payload.duplicate,true);
      assert.equal((await call(owner,route,{...body,operationId:randomUUID()},{id:oldId})).status,409);
    }
    const issue = "post /v1/interactivity/listener-credentials";
    const listenerVote = "post /v1/listeners/activities/:activityId/votes";
    const identity = { listenerId: randomUUID() };
    assert.equal((await call(operator, issue, identity)).status,403);
    const issued = await call(owner,issue,identity);
    assert.equal(issued.status,201);
    assert.equal((await call(owner,issue,identity)).status,409);
    const other = await call(foreign,issue,identity);
    const asListener = credential => ({ get: header => header === "authorization" ? `Bearer ${credential}` : undefined });
    const external = { choice:1, operationId:randomUUID() };
    assert.equal((await call(asListener(other.payload.token),listenerVote,external,{id})).status,409);
    const listener = asListener(issued.payload.token);
    await db`INSERT INTO housemix_local_authority(tenant_id,plan,epoch) VALUES(${device.tenant_id},'A',1)`;
    const scope={"x-housemix-vote-tenant":device.tenant_id,"x-housemix-vote-plan":"A","x-housemix-vote-epoch":"1"};
    const makeAssertion=(owner, listener=randomUUID(), lifetime=120)=>{
      const payload=Buffer.from(JSON.stringify({owner,listener,exp:Math.floor(Date.now()/1000)+lifetime})).toString("base64url");
      return payload+"."+createHmac("sha256",pairingKey).update("housemix-listener-pair-v1."+payload).digest("base64url");
    };
    const scoped={get:header=>scope[header]};
    const coverRoute="get /v1/listeners/active-poll/cover/:sha";
    const coverId=randomUUID();
    const coverPoll={kind:"poll",title:"Poll with a cover",choices:["A","B"],media:{cover:"/__housemix_program_media/"+mediaHash}};
    assert.equal((await call(owner,editorRoute,{...coverPoll,operationId:randomUUID(),expectedVersion:0,state:"draft"},{id:coverId})).status,201);
    assert.equal((await call(scoped,coverRoute,undefined,{sha:mediaHash})).status,404);
    const quizProjection=(await call(scoped,"get /v1/listeners/active-quiz")).payload.quiz;
    assert.equal(quizProjection.id,id);
    assert.equal("answer" in quizProjection,false);
    assert.equal("media" in quizProjection,false);
    const quizResultRoute="get /v1/listeners/quiz-results/:id";
    const quizImageRoute="get /v1/listeners/quiz-results/:id/media/:sha";
    assert.equal((await call(scoped,quizResultRoute,undefined,{id})).payload.result,null);
    assert.equal((await call(scoped,quizImageRoute,undefined,{id,sha:mediaHash})).status,404);
    assert.deepEqual((await call(scoped,quizResultRoute,undefined,{id:mediaId})).payload.result,
      {id:mediaId,answer:quiz.choices[quiz.answer],imageHash:mediaHash});
    assert.deepEqual((await call(scoped,quizImageRoute,undefined,{id:mediaId,sha:mediaHash})).payload,mediaBytes);
    const battleId=randomUUID();
    const battle={kind:"battle",title:"Music battle",choices:["A","B"]};
    const battleMediaRoute="get /v1/listeners/active-battle/media/:sha";
    assert.equal((await call(owner,editorRoute,{...battle,operationId:randomUUID(),expectedVersion:0,state:"draft",
      media:{second:"/__housemix_program_media/"+mediaHash}},{id:battleId})).status,201);
    assert.equal((await call(scoped,battleMediaRoute,undefined,{sha:mediaHash})).status,404);
    assert.equal((await call(owner,editorRoute,{...battle,operationId:randomUUID(),expectedVersion:1,state:"open"},{id:battleId})).status,200);
    assert.deepEqual((await call(scoped,"get /v1/listeners/active-battle")).payload.battle.optionHashes,[null,mediaHash]);
    assert.deepEqual((await call(scoped,battleMediaRoute,undefined,{sha:mediaHash})).payload,mediaBytes);
    assert.equal((await call(owner,editorRoute,{...battle,operationId:randomUUID(),expectedVersion:2,state:"closed"},{id:battleId})).status,200);
    assert.equal((await call(scoped,battleMediaRoute,undefined,{sha:mediaHash})).status,404);
    assert.equal((await call(owner,editorRoute,{...coverPoll,operationId:randomUUID(),expectedVersion:1,state:"open"},{id:coverId})).status,200);
    assert.equal((await call(scoped,"get /v1/listeners/active-poll")).payload.poll.coverHash,mediaHash);
    assert.deepEqual((await call(scoped,coverRoute,undefined,{sha:mediaHash})).payload,mediaBytes);
    assert.equal((await call({get:name=>name==="x-housemix-vote-epoch"?"2":scope[name]},coverRoute,undefined,{sha:mediaHash})).status,404);
    assert.equal((await call(owner,editorRoute,{kind:coverPoll.kind,title:coverPoll.title,choices:coverPoll.choices,
      operationId:randomUUID(),expectedVersion:2,state:"closed"},{id:coverId})).status,200);
    assert.equal((await call(scoped,coverRoute,undefined,{sha:mediaHash})).status,404);
    const credentials="post /v1/listeners/pair";
    assert.equal((await call(scoped,credentials,{assertion:makeAssertion(randomUUID())})).status,409);
    const gatewayStations=new Map([["radio-paired",{tenantId:device.tenant_id,ownerId:sourceOwner,
      current:{plan:"A",epoch:"1"},voteUpstreams:listenerUpstreams({A:"https://reserve-fixture.example"}),votesInFlight:0}]]);
    async function gateway(path, method, payload, authorization) {
      let result;
      await forwardListenerVote({url:"/v1/stations/radio-paired"+path,method,headers:{authorization}},
        gatewayStations,async()=>payload,(status,body)=>{result={status,payload:body};},async(url,options)=>{
          const destination=url.pathname.endsWith("/votes")?"post /v1/listeners/activities/:activityId/votes":
            options.method.toLowerCase()+" "+url.pathname;
          const reply=await call({get:header=>options.headers[header]},destination,
            options.body?JSON.parse(options.body):undefined,{id});
          return new Response(JSON.stringify(reply.payload),{status:reply.status});
        });
      return result;
    }
    const invite=issueLocalListenerInvite(pairingKey,sourceOwner,device.tenant_id);
    const guest=await gateway("/listeners/pair","POST",{assertion:invite});
    assert.equal(guest.status,200);
    assert.equal((await gateway("/listeners/pair","POST",{assertion:invite})).status,409);
    assert.equal((await gateway("/listeners/pair","POST",{assertion:issueLocalListenerInvite(pairingKey,sourceOwner,randomUUID())})).status,401);
    const pairedId=randomUUID();
    const firstAssertion=makeAssertion(sourceOwner,pairedId);
    const paired=await gateway("/listeners/pair","POST",{assertion:firstAssertion});
    assert.equal(paired.status,200);
    const beforeVote=await gateway("/listeners/active-quiz","GET",undefined,"Bearer "+paired.payload.token);
    assert.equal(beforeVote.status,200);
    assert.equal(beforeVote.payload.userId,sourceOwner);
    assert.equal(beforeVote.payload.quiz.myChoice,null);
    const pairedVote={operationId:randomUUID(),choice:0};
    const attempts=await Promise.all(Array.from({length:2},()=>gateway(
      "/activities/"+id+"/votes","POST",pairedVote,"Bearer "+paired.payload.token)));
    assert.deepEqual(attempts.map(attempt=>attempt.status).sort(),[200,201]);
    const [forVoter,forPublic]=await Promise.all([
      gateway("/listeners/active-quiz","GET",undefined,"Bearer "+paired.payload.token),
      gateway("/listeners/active-quiz","GET"),
    ]);
    assert.equal(forVoter.payload.quiz.myChoice,0);
    assert.equal(forPublic.payload.quiz.myChoice,null);
    assert.equal(forPublic.payload.quiz.counts[0],beforeVote.payload.quiz.counts[0]+1);
    assert.equal("answer" in forPublic.payload.quiz,false);
    const renewed=await gateway("/listeners/pair","POST",{assertion:makeAssertion(sourceOwner,pairedId,240)});
    assert.equal(renewed.status,200);
    assert.notEqual(renewed.payload.token,paired.payload.token);
    assert.equal((await gateway("/listeners/pair","POST",{assertion:firstAssertion})).status,409);
    assert.equal((await gateway("/activities/"+id+"/votes","POST",pairedVote,"Bearer "+paired.payload.token)).status,401);
    assert.equal((await gateway("/activities/"+id+"/votes","POST",pairedVote,"Bearer "+renewed.payload.token)).status,200);
    const forgedScope = { get: header => header === "x-housemix-vote-tenant" ? foreign.device.tenant_id : listener.get(header) };
    assert.equal((await call(forgedScope,listenerVote,external,{id})).status,401);
    assert.equal((await call(listener,listenerVote,external,{id})).status,201);
    assert.equal((await call(listener,listenerVote,external,{id})).status,200);
    assert.equal((await call(listener,listenerVote,{...external,operationId:randomUUID()},{id})).status,409);
    assert.equal((await call(owner, editorRoute, { ...draft, expectedVersion: 2, operationId: randomUUID(), state: "closed" }, { id })).status, 200);
    assert.deepEqual((await call(viewer, results, undefined, { id })).payload.counts, [2, 1]);
    assert.equal((await call(viewer, results, undefined, { id })).payload.answer, 0);

    const chat = "post /v1/interactivity/chat";
    const message = { operationId: randomUUID(), displayName: "Operador", message: "Mensagem de teste" };
    const sent = await call(operator, chat, message);
    assert.equal(sent.status, 201);
    assert.equal((await call(foreign, chat, { ...message, operationId: randomUUID(), replyTo: sent.payload.id })).status, 409);
    assert.deepEqual((await call(operator, "get /v1/interactivity/chat")).payload.rows.map(row => row.message), [message.message]);
    const changes = (await call(viewer, "get /v1/interactivity/changes")).payload.events;
    assert.equal(changes.length, 29);
    assert.equal(changes.at(-1).id, sent.payload.id);
    assert.equal(changes.some(change => "answer" in change || "request" in change), false);
    assert.equal(events, 29);
    const anonymousVotes=await db`SELECT operation_kind,object_id FROM housemix_interaction_changes
      WHERE tenant_id=${device.tenant_id} AND operator_subject IS NULL`;
    assert.deepEqual([...anonymousVotes],[{operation_kind:"vote",object_id:id},{operation_kind:"vote",object_id:id}]);
    assert.equal((await call(viewer, "get /v1/interactivity/head")).payload.longPoll, true);
    assert.equal((await call(viewer, "get /v1/interactivity/changes", undefined, { query: { wait_ms: "25001" } })).status, 400);
    const waiting = new Promise(resolve => { onWait = resolve; });
    const longPoll = call(viewer, "get /v1/interactivity/changes", undefined, {
      query: { after: changes.at(-1).sequence, wait_ms: "25000" },
    });
    const wake = await waiting;
    await db`UPDATE local_operator_sessions SET revoked_at = now()
      WHERE tenant_id = ${viewer.device.tenant_id} AND session_hash = ${digest(viewer.token)}`;
    wake();
    assert.equal((await longPoll).status, 401);
    assert.equal(finished, 1);

    const pollId=randomUUID();
    await db`INSERT INTO housemix_interaction_activities(tenant_id,id,kind,version,state,title,choices)
      VALUES(${device.tenant_id},${pollId},'poll',1,'open','Fixture poll',${db.json(["A","B"])})`;
    const pairedActor={get:header=>scope[header]??asListener(renewed.payload.token).get(header)};
    assert.equal((await call(pairedActor,listenerVote,{operationId:randomUUID(),choice:1},{id:pollId})).status,201);
    assert.equal((await gateway("/listeners/active-poll","GET",null,"Bearer "+renewed.payload.token)).payload.poll.myChoice,1);
    assert.equal((await gateway("/listeners/active-poll","GET",null)).payload.poll.myChoice,null);
    await db`UPDATE housemix_local_authority SET frozen=true,target_plan='B' WHERE tenant_id=${device.tenant_id}`;
    assert.deepEqual(await call(operator, chat, { ...message, operationId: randomUUID() }), {
      status: 409, payload: { error: "station_authority_frozen" },
    });
    assert.equal((await call(operator, "get /v1/interactivity/chat")).payload.rows.length, 1);
  } finally {
    await db.end();
  }
});
