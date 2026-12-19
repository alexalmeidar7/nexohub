import assert from "node:assert/strict";
import {createHash,generateKeyPairSync,randomBytes,randomUUID} from "node:crypto";
import {createServer} from "node:http";
import express from "express";
import postgres from "postgres";
import {executeTakeover,applyTakeoverProof} from "../station-takeover.mjs";
import {freezeStation,readyStation,activateStation,frozenDigest} from "../station-authority.mjs";
import {planAuthorityTransfer} from "../authority-control.mjs";
import {registerJournalRoutes,reconcileReturn,signJournalRequest} from "../return-reconcile.mjs";

const disposable=(value,name)=>{
  const url=new URL(value);
  if(url.pathname!=="/"+name||!["localhost","127.0.0.1"].includes(url.hostname))throw Error("disposable_database_required");
  return postgres(url.href,{max:4,onnotice:()=>{}});
};
const A=disposable(process.env.DATABASE_URL,"housemix_test");
const B=disposable(process.env.DATABASE_URL_B,"housemix_test_b");
const tenantId=randomUUID();
const keyA=generateKeyPairSync("ed25519"),keyB=generateKeyPairSync("ed25519"),admin=generateKeyPairSync("ed25519");
const nodes={A:keyA.publicKey,B:keyB.publicKey};
const dev={primary:randomUUID(),standby:randomUUID(),workstation:randomUUID()};
const hash=v=>createHash("sha256").update(v,"utf8").digest();
const ids={kept:randomUUID(),bEdit:randomUUID(),both:randomUUID(),aOnlyEdit:randomUUID(),bDelete:randomUUID(),bNew:randomUUID(),aNew:randomUUID()};
const program=(nome)=>({nome});

// The same history on both nodes stands for a verified restore point.
async function seed(db){
  await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenantId},${"return-"+tenantId},'Synthetic return')`;
  for(const [id,role] of [[dev.primary,"primary_server"],[dev.standby,"standby_server"],[dev.workstation,"workstation"]])
    await db`INSERT INTO local_devices(id,tenant_id,device_key_hash,label,device_role,status)
      VALUES(${id},${tenantId},${hash(id)},${role},${role},'active')`;
  // The journal is installed before history exists, so restore copies it.
  await db`INSERT INTO housemix_local_authority(tenant_id,plan,epoch) VALUES(${tenantId},'A',1)`;
}
async function writeHistory(db){
  for(const id of [ids.kept,ids.bEdit,ids.both,ids.aOnlyEdit,ids.bDelete])
    await db`INSERT INTO housemix_local_programs(tenant_id,id,version,data) VALUES(${tenantId},${id},1,${db.json(program("Base "+id.slice(0,4)))})`;
}
const listen=app=>new Promise(r=>{const s=createServer(app).listen(0,"127.0.0.1",()=>r(s))});

let server;
try{
  await seed(A);await seed(B);
  await writeHistory(A);
  const journalA=await A`SELECT * FROM sync_outbox WHERE tenant_id=${tenantId} ORDER BY journal_seq`;
  assert.equal(journalA.length,5,"A journals every business write");
  assert.ok(journalA.every(e=>e.aggregate_type.startsWith("row:")&&e.source_plan==="A"&&e.authority_epoch==="1"&&e.origin_device_id===dev.primary));
  // B receives A's rows and journal verbatim, as a verified restore point
  // would; its own journal stays silent while the copy is written.
  await B.begin(async tx=>{
    await tx`SELECT set_config('housemix.journal_suppress','on',true)`;
    for(const r of await A`SELECT * FROM housemix_local_programs WHERE tenant_id=${tenantId}`)
      await tx`INSERT INTO housemix_local_programs ${tx(r)}`;
    for(const e of journalA)await tx`INSERT INTO sync_outbox ${tx(e)}`;
    await tx`UPDATE housemix_local_authority SET frozen=true,target_plan='B' WHERE tenant_id=${tenantId}`;
  });
  assert.equal(await A.begin(tx=>frozenDigest(tx,tenantId)),await B.begin(tx=>frozenDigest(tx,tenantId)));

  // Abrupt loss of A: takeover on B with a workstation attestation.
  const taken=await executeTakeover(B,{tenantId,plan:"B",sourcePlan:"A",nodeKey:keyB.privateKey,sourcePublicKey:keyA.publicKey,
    workstationId:dev.workstation,attestation:{sourceEpoch:"1",probes:4,downForMs:25_000,nonce:randomBytes(32).toString("base64url")},
    peerDownSince:Date.now()-60_000});
  assert.equal(taken.epoch,"2");
  assert.ok(taken.forkPoint.formerJournalSeq,"fork point records the former writer's journal position");

  // A kept writing while isolated.
  await A`UPDATE housemix_local_programs SET version=2,data=${A.json(program("A isolado"))} WHERE tenant_id=${tenantId} AND id=${ids.both}`;
  await A`UPDATE housemix_local_programs SET version=2,data=${A.json(program("So A mudou"))} WHERE tenant_id=${tenantId} AND id=${ids.aOnlyEdit}`;
  await A`INSERT INTO housemix_local_programs(tenant_id,id,version,data) VALUES(${tenantId},${ids.aNew},1,${A.json(program("Novo em A"))})`;
  await A`INSERT INTO sync_outbox(tenant_id,origin_device_id,aggregate_type,aggregate_id,operation,payload,idempotency_key)
    VALUES(${tenantId},${dev.workstation},'nota','n1','upsert',${A.json({texto:'feed-a-isolado'})},'feed-a-isolado')`;
  // B operates as authority.
  await B`INSERT INTO sync_outbox(tenant_id,origin_device_id,aggregate_type,aggregate_id,operation,payload,idempotency_key)
    VALUES(${tenantId},${dev.workstation},'nota','n1','upsert',${B.json({texto:'feed-b-1'})},'feed-b-1')`;
  await B`UPDATE housemix_local_programs SET version=2,data=${B.json(program("B editou"))} WHERE tenant_id=${tenantId} AND id=${ids.bEdit}`;
  await B`UPDATE housemix_local_programs SET version=3,data=${B.json(program("B venceu"))} WHERE tenant_id=${tenantId} AND id=${ids.both}`;
  await B`INSERT INTO housemix_local_programs(tenant_id,id,version,data) VALUES(${tenantId},${ids.bNew},1,${B.json(program("Novo em B"))})`;
  await B`UPDATE housemix_local_programs SET version=4,data=${B.json(program("B editou de novo"))} WHERE tenant_id=${tenantId} AND id=${ids.bEdit}`;
  await B`DELETE FROM housemix_local_programs WHERE tenant_id=${tenantId} AND id=${ids.bDelete}`;
  const bJournal=await B`SELECT count(*)::int n FROM sync_outbox WHERE tenant_id=${tenantId} AND source_plan='B' AND authority_epoch=2`;
  assert.equal(bJournal[0].n,5);
  // Journal entries never reach the device change feed.
  const feed=await B`SELECT count(*)::int n FROM sync_outbox WHERE tenant_id=${tenantId} AND aggregate_type NOT LIKE 'row:%'`;
  assert.equal(feed[0].n,1,'only the device entry is visible to the change feed');

  // A returns and learns the takeover.
  assert.equal((await applyTakeoverProof(A,{tenantId,plan:"A",record:taken.record,nodes})).state,"superseded");

  const app=express();app.use(express.json({limit:"1mb"}));
  registerJournalRoutes(app,B,{tenantId,plan:"B",nodes});
  server=await listen(app);
  const base=`http://127.0.0.1:${server.address().port}`;
  const call=async(method,path,body)=>{
    const r=await fetch(base+path,{method,headers:{...signJournalRequest({method,path,node:"A",nodeKey:keyA.privateKey}),
      ...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
    const json=await r.json();if(!r.ok)throw Error(json.error);return json;
  };
  const remote={
    journal:q=>call("GET","/v1/authority/journal?"+new URLSearchParams(q)),
    keys:keys=>call("POST","/v1/authority/keys",{keys}),
    rows:items=>call("POST","/v1/authority/rows",{items}),
  };
  // Unsigned or wrongly signed requests are refused.
  assert.equal((await fetch(base+"/v1/authority/journal")).status,401);
  const forged=await fetch(base+"/v1/authority/journal",{headers:signJournalRequest({path:"/v1/authority/journal",node:"A",nodeKey:keyB.privateKey})});
  assert.equal(forged.status,401);

  const first=await reconcileReturn(A,{tenantId,plan:"A",remote});
  assert.equal(first.state,"caught_up");
  assert.equal(first.report.divergent,4);
  assert.equal(first.report.feed,1);
  assert.equal(first.report.pending,2,"B deletion and A-only row wait for approval");
  const second=await reconcileReturn(A,{tenantId,plan:"A",remote});
  assert.equal(second.report.applied,0);assert.equal(second.report.divergent,0);assert.equal(second.report.feed,0);
  assert.ok(second.report.duplicates>=5,"already applied entries are skipped");
  const rows=Object.fromEntries((await A`SELECT id,version,data->>'nome' nome FROM housemix_local_programs WHERE tenant_id=${tenantId}`).map(r=>[r.id,r]));
  assert.equal(rows[ids.bEdit].nome,"B editou de novo");assert.equal(rows[ids.bEdit].version,4);
  assert.equal(rows[ids.both].nome,"B venceu");
  assert.equal(rows[ids.bNew].nome,"Novo em B");
  assert.equal(rows[ids.aOnlyEdit].nome,"Base "+ids.aOnlyEdit.slice(0,4),"A-only edit converges to B's version");
  assert.ok(rows[ids.bDelete],"deletion is never applied automatically");
  assert.ok(rows[ids.aNew],"row only A has is kept");
  const [copies]=await A`SELECT count(*)::int n FROM sync_outbox WHERE tenant_id=${tenantId} AND source_plan='B'`;
  assert.equal(copies.n,5,"each B entry copied exactly once");
  const divergence=await A`SELECT table_name,row_key->>'id' id FROM housemix_return_divergence WHERE tenant_id=${tenantId}`;
  assert.deepEqual(new Set(divergence.filter(d=>d.table_name!=='sync_outbox').map(d=>d.id)),new Set([ids.both,ids.aOnlyEdit,ids.aNew]));
  const [isolatedFeed]=await A`SELECT count(*)::int n FROM housemix_return_divergence WHERE tenant_id=${tenantId} AND table_name='sync_outbox'`;
  assert.equal(isolatedFeed.n,1,'feed entry A wrote alone is preserved as divergence');
  const pend=await A`SELECT reason,row_key->>'id' id FROM housemix_return_pending WHERE tenant_id=${tenantId} AND resolved_at IS NULL ORDER BY reason`;
  assert.deepEqual(pend.map(p=>[p.reason,p.id]),[["former_only",ids.aNew],["successor_deleted",ids.bDelete]]);
  await assert.rejects(A`UPDATE housemix_local_programs SET version=9 WHERE tenant_id=${tenantId}`,/station_authority_frozen/);
  console.log("PASS A applies only B's changes once, preserves its divergence and queues deletions");

  // Closing: B frozen for A. Pending items block the return.
  const freeze=await freezeStation(B,{tenantId,plan:"B",target:"A",nodeKey:keyB.privateKey});
  const blocked=await reconcileReturn(A,{tenantId,plan:"A",remote,freeze,successorKey:keyB.publicKey});
  assert.equal(blocked.state,"pending_approval");
  console.log("PASS return waits for approval of deletions and former-only rows");

  // Simulated human decision in this disposable lab only: accept B's
  // deletion and discard the A-only row (kept in housemix_return_divergence).
  await A.begin(async tx=>{
    await tx`SELECT set_config('housemix.journal_suppress','on',true)`;
    await tx`UPDATE housemix_local_authority SET frozen=false,target_plan=NULL WHERE tenant_id=${tenantId}`;
    await tx`DELETE FROM housemix_local_programs WHERE tenant_id=${tenantId} AND id IN (${ids.bDelete},${ids.aNew})`;
    await tx`UPDATE housemix_local_authority SET frozen=true,target_plan='B' WHERE tenant_id=${tenantId}`;
    await tx`UPDATE housemix_return_pending SET resolved_at=now() WHERE tenant_id=${tenantId}`;
  });
  const closed=await reconcileReturn(A,{tenantId,plan:"A",remote,freeze,successorKey:keyB.publicKey});
  assert.equal(closed.state,"ready_for_handoff",JSON.stringify(closed));
  assert.equal(closed.digest,await B.begin(tx=>frozenDigest(tx,tenantId)));
  // Regular planned handoff B -> A.
  const ready=await readyStation(A,{tenantId,plan:"A",freeze,sourceKey:keyB.publicKey,nodeKey:keyA.privateKey});
  const {grant}=planAuthorityTransfer({current:{tenantId,plan:"B",epoch:"2"},freeze,ready,sourceKey:keyB.publicKey,targetKey:keyA.publicKey,adminKey:admin.privateKey});
  const back=await activateStation(A,{tenantId,plan:"A",grant,ready,adminKey:admin.publicKey,nodePublicKey:keyA.publicKey});
  assert.deepEqual([back.plan,back.epoch],["A","3"]);
  await A`UPDATE housemix_local_programs SET version=10 WHERE tenant_id=${tenantId} AND id=${ids.kept}`;
  const [journaled]=await A`SELECT source_plan,authority_epoch::text e FROM sync_outbox WHERE tenant_id=${tenantId} ORDER BY journal_seq DESC NULLS LAST LIMIT 1`;
  assert.deepEqual([journaled.source_plan,journaled.e],["A","3"]);
  console.log("PASS matching digest returns authority to A with epoch 3 through the planned handoff");
}finally{
  server?.close();
  await A.end({timeout:5});await B.end({timeout:5});
}
