import assert from "node:assert/strict";
import {createHash,generateKeyPairSync,randomBytes,randomUUID} from "node:crypto";
import {createServer} from "node:http";
import express from "express";
import postgres from "postgres";
import {executeTakeover,applyTakeoverProof,authorityState,registerTakeoverRoutes,createNonceBook,deviceAuthenticator,
  authorityFence,encodeTakeoverHeader} from "../station-takeover.mjs";
import {verifyAuthorityHistory,nodeFingerprint,signAuthority} from "../authority-control.mjs";

// Two disposable databases stand for A (primary) and B (restored standby).
const disposable=(value,name)=>{
  const url=new URL(value);
  if(url.pathname!=="/"+name||!["localhost","127.0.0.1"].includes(url.hostname))throw Error("disposable_database_required");
  return postgres(url.href,{max:4,onnotice:()=>{}});
};
const A=disposable(process.env.DATABASE_URL,"housemix_test");
const B=disposable(process.env.DATABASE_URL_B,"housemix_test_b");
const tenantId=randomUUID(),programId=randomUUID();
const keyA=generateKeyPairSync("ed25519"),keyB=generateKeyPairSync("ed25519"),admin=generateKeyPairSync("ed25519");
const nodes={A:keyA.publicKey,B:keyB.publicKey};
const devices={primary:randomUUID(),standby:randomUUID(),workstation:randomUUID(),revoked:randomUUID()};
const secret={workstation:randomBytes(32).toString("base64url"),revoked:randomBytes(32).toString("base64url"),primary:randomBytes(32).toString("base64url")};
const hash=v=>createHash("sha256").update(v,"utf8").digest();
const nonce=()=>randomBytes(32).toString("base64url");
const attestation=(over={})=>({sourceEpoch:"1",probes:4,downForMs:25_000,nonce:nonce(),...over});
const base={tenantId,plan:"B",sourcePlan:"A",nodeKey:keyB.privateKey,sourcePublicKey:keyA.publicKey};
const longAgo=Date.now()-60_000;

async function seed(db,frozen){
  await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenantId},${"takeover-"+tenantId},'Synthetic takeover')`;
  const rows=[[devices.primary,"primary_server","active",secret.primary],[devices.standby,"standby_server","active",randomBytes(32).toString("base64url")],
    [devices.workstation,"workstation","active",secret.workstation],[devices.revoked,"workstation","revoked",secret.revoked]];
  for(const [id,role,status,key] of rows)
    await db`INSERT INTO local_devices(id,tenant_id,device_key_hash,label,device_role,status) VALUES(${id},${tenantId},${hash(key)},${role},${role},${status})`;
  await db`INSERT INTO housemix_local_authority(tenant_id,plan,epoch,frozen,target_plan) VALUES(${tenantId},'A',1,${frozen},${frozen?"B":null})`;
  // Replica rows are inserted before the fence takes effect on B.
  await db`UPDATE housemix_local_authority SET frozen=false,target_plan=NULL WHERE tenant_id=${tenantId}`;
  await db`INSERT INTO housemix_local_programs(tenant_id,id,version,data) VALUES(${tenantId},${programId},1,'{"nome":"Sintetico"}'::jsonb)`;
  if(frozen)await db`UPDATE housemix_local_authority SET frozen=true,target_plan='B' WHERE tenant_id=${tenantId}`;
}
const listen=app=>new Promise(resolve=>{const s=createServer(app).listen(0,"127.0.0.1",()=>resolve(s))});
const call=async(server,path,{method="GET",key,body,headers={}}={})=>{
  const response=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,
    headers:{...(key?{authorization:"Bearer "+key}:{}),...(body?{"content-type":"application/json"}:{}),...headers},body:body?JSON.stringify(body):undefined});
  return {status:response.status,json:await response.json().catch(()=>null)};
};

let standbyServer,primaryServer;
try{
  await seed(A,false);
  await seed(B,true);

  await assert.rejects(executeTakeover(B,{...base,workstationId:devices.workstation,attestation:attestation(),peerDownSince:Date.now()-5_000}),/takeover_peer_recently_reachable/);
  await assert.rejects(executeTakeover(B,{...base,workstationId:devices.primary,attestation:attestation(),peerDownSince:longAgo}),/takeover_requires_workstation/);
  await assert.rejects(executeTakeover(B,{...base,workstationId:devices.revoked,attestation:attestation(),peerDownSince:longAgo}),/takeover_requires_workstation/);
  await assert.rejects(executeTakeover(B,{...base,workstationId:devices.workstation,attestation:attestation({probes:2}),peerDownSince:longAgo}),/invalid_takeover_attestation/);
  await assert.rejects(executeTakeover(B,{...base,workstationId:devices.workstation,attestation:attestation({downForMs:5_000}),peerDownSince:longAgo}),/invalid_takeover_attestation/);
  await assert.rejects(executeTakeover(B,{...base,workstationId:devices.workstation,attestation:attestation({sourceEpoch:"2"}),peerDownSince:longAgo}),/takeover_epoch_mismatch/);
  await assert.rejects(executeTakeover(B,{...base,plan:"C",workstationId:devices.workstation,attestation:attestation(),peerDownSince:longAgo}),/invalid_takeover_target/);
  await assert.rejects(executeTakeover(B,{...base,minPeerDownMs:1_000,workstationId:devices.workstation,attestation:attestation(),peerDownSince:longAgo}),/invalid_takeover_threshold/);
  // Not fenced: a live primary database must never be promoted.
  await assert.rejects(executeTakeover(A,{...base,workstationId:devices.workstation,attestation:attestation(),peerDownSince:longAgo}),/takeover_replica_not_fenced/);
  assert.equal((await authorityState(B,tenantId)).epoch,"1");
  console.log("PASS takeover refused without workstation, fresh LAN absence, matching epoch and fenced replica");

  // Workstation attests over the standby daemon routes.
  const monitor={downSince:longAgo};
  const standbyApp=express();standbyApp.use(express.json());
  let activated=null;
  registerTakeoverRoutes(standbyApp,B,deviceAuthenticator(B),{...base,monitor,nonces:createNonceBook(),onActivated:r=>{activated=r}});
  standbyServer=await listen(standbyApp);
  assert.equal((await call(standbyServer,"/v1/takeover/nonce")).status,401);
  assert.equal((await call(standbyServer,"/v1/takeover/nonce",{key:secret.revoked})).status,401);
  assert.equal((await call(standbyServer,"/v1/takeover/nonce",{key:secret.primary})).status,403);
  const offer=await call(standbyServer,"/v1/takeover/nonce",{key:secret.workstation});
  assert.equal(offer.status,200);
  assert.equal(offer.json.sourceEpoch,"1");
  assert.equal(offer.json.sourceFingerprint,nodeFingerprint(keyA.publicKey));
  const forged=await call(standbyServer,"/v1/takeover/attest",{method:"POST",key:secret.workstation,body:{attestation:attestation()}});
  assert.equal(forged.status,409);assert.equal(forged.json.error,"takeover_nonce_invalid");
  const body={attestation:{nonce:offer.json.nonce,sourceEpoch:"1",sourceFingerprint:offer.json.sourceFingerprint,probes:5,downForMs:30_000}};
  const taken=await call(standbyServer,"/v1/takeover/attest",{method:"POST",key:secret.workstation,body});
  assert.equal(taken.status,201,JSON.stringify(taken.json));
  assert.equal(taken.json.epoch,"2");assert.equal(taken.json.plan,"B");
  assert.equal(activated.epoch,"2");
  const reused=await call(standbyServer,"/v1/takeover/attest",{method:"POST",key:secret.workstation,body});
  assert.equal(reused.json.error,"takeover_nonce_invalid");
  const second=await call(standbyServer,"/v1/takeover/nonce",{key:secret.workstation});
  const replay=await call(standbyServer,"/v1/takeover/attest",{method:"POST",key:secret.workstation,
    body:{attestation:{...body.attestation,nonce:second.json.nonce}}});
  assert.equal(replay.status,200);assert.equal(replay.json.replayed,true);assert.equal(replay.json.epoch,"2");
  const stateB=await authorityState(B,tenantId);
  assert.deepEqual([stateB.plan,stateB.epoch,stateB.frozen],["B","2",false]);
  assert.equal(stateB.takeover.attestation.workstationId,devices.workstation);
  await B`UPDATE housemix_local_programs SET version=2,data='{"nome":"Escrito em B"}'::jsonb WHERE tenant_id=${tenantId}`;
  console.log("PASS workstation attestation promotes B once with epoch 2, single-use nonce and idempotent replay");

  // History of the gateway accepts the takeover in place of a freeze.
  const record=taken.json.record;
  assert.deepEqual(verifyAuthorityHistory({history:[record],current:{tenantId,plan:"B",epoch:"2"}},tenantId,nodes,admin.publicKey),
    [{from:"A",to:"B",epoch:"2",emergency:false,takeover:true}]);
  assert.throws(()=>verifyAuthorityHistory({history:[{...record,attestation:{...record.attestation,probes:99}}],current:{tenantId,plan:"B",epoch:"2"}},tenantId,nodes,admin.publicKey),/invalid_takeover/);
  const selfSigned={...record,proof:signAuthority("takeover",record.proof.transfer,keyA.privateKey,record.proof.targetKeyId)};
  assert.throws(()=>verifyAuthorityHistory({history:[selfSigned],current:{tenantId,plan:"B",epoch:"2"}},tenantId,nodes,admin.publicKey),/invalid_authority_proof/);
  console.log("PASS takeover record verified against successor key and bound attestation");

  // A kept writing while isolated (its own rule: never stop offline).
  await A`UPDATE housemix_local_programs SET version=2,data='{"nome":"Escrito em A isolado"}'::jsonb WHERE tenant_id=${tenantId}`;
  const fence=authorityFence(A,{tenantId,plan:"A",nodes,cacheMs:0});
  const primaryApp=express();primaryApp.use(express.json());primaryApp.use(fence.middleware);
  primaryApp.post("/write",async(_q,r)=>{
    try{await A`UPDATE housemix_local_programs SET version=version+1 WHERE tenant_id=${tenantId}`;r.json({ok:true})}
    catch(error){r.status(409).json({error:error.message})}
  });
  primaryServer=await listen(primaryApp);
  const before=await call(primaryServer,"/write",{method:"POST",body:{}});
  assert.equal(before.status,200);
  const stale=await call(primaryServer,"/write",{method:"POST",body:{},headers:{"x-housemix-epoch":"2"}});
  assert.equal(stale.status,409);assert.equal(stale.json.error,"stale_epoch");
  // A tampered or foreign proof changes nothing.
  const tampered={...record,attestation:{...record.attestation,downForMs:40_000}};
  await assert.rejects(applyTakeoverProof(A,{tenantId,plan:"A",record:tampered,nodes}),/invalid_takeover/);
  await assert.rejects(applyTakeoverProof(A,{tenantId,plan:"A",record,nodes:{A:keyA.publicKey,B:keyA.publicKey}}),/invalid_authority_proof/);
  assert.equal((await authorityState(A,tenantId)).frozen,false);
  // Any client relays the proof: A fences itself and refuses further writes.
  const relayed=await call(primaryServer,"/write",{method:"POST",body:{},headers:{"x-housemix-takeover":encodeTakeoverHeader(record)}});
  assert.equal(relayed.status,409);assert.equal(relayed.json.error,"station_authority_superseded");
  const stateA=await authorityState(A,tenantId);
  assert.deepEqual([stateA.plan,stateA.epoch,stateA.frozen,stateA.targetPlan,stateA.supersededBy],["A","1",true,"B","2"]);
  await assert.rejects(A`UPDATE housemix_local_programs SET version=99 WHERE tenant_id=${tenantId}`,/station_authority_frozen/);
  assert.equal((await applyTakeoverProof(A,{tenantId,plan:"A",record,nodes})).state,"superseded");
  const [kept]=await A`SELECT data->>'nome' AS nome,version FROM housemix_local_programs WHERE tenant_id=${tenantId}`;
  assert.equal(kept.nome,"Escrito em A isolado");
  const [proofRow]=await A`SELECT recorded_role,to_epoch::text FROM housemix_authority_takeovers WHERE tenant_id=${tenantId}`;
  assert.deepEqual([proofRow.recorded_role,proofRow.to_epoch],["superseded","2"]);
  const read=await fetch(`http://127.0.0.1:${primaryServer.address().port}/write`,{method:"GET"});
  assert.equal(read.headers.get("x-housemix-superseded-by"),"2");
  console.log("PASS former writer fences itself on relayed proof, preserves isolated writes and refuses new ones");
}finally{
  standbyServer?.close();primaryServer?.close();
  await A.end({timeout:5});await B.end({timeout:5});
}
