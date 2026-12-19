import {createHash,createPublicKey,randomBytes,X509Certificate} from "node:crypto";
import {lstat,readFile} from "node:fs/promises";
import {request} from "node:https";
import {checkServerIdentity} from "node:tls";
import {frozenDigest,requireReconciledProgramReplica} from "./station-authority.mjs";
import {signAuthority,verifyTakeover,attestationDigest,nodeFingerprint,TAKEOVER_MIN_DOWN_MS,TAKEOVER_MIN_PROBES} from "./authority-control.mjs";

// Automatic takeover rule (B assumes after an abrupt loss of A):
//  1. This node holds a fenced replica: plan=<source>, frozen, target=<self>.
//  2. The replica is reconciled (no pending program reserve rows).
//  3. This node has failed to reach the source on the LAN for >= minPeerDownMs.
//  4. A paired, active workstation attests (fresh single-use nonce) that it also
//     cannot reach the source after >= TAKEOVER_MIN_PROBES probes over
//     >= TAKEOVER_MIN_DOWN_MS, while it reaches this node.
// Internet loss never produces an attestation: every probe is on the LAN.
// Without a workstation the automatic path is refused; the audited manual
// emergency transfer remains the only alternative.
export const DEFAULT_PEER_DOWN_MS=30_000;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const plans=["A","B","C"];

async function lockedAuthority(tx,tenantId){
  const rows=await tx`SELECT plan,epoch::text,frozen,target_plan,superseded_by_epoch::text
    FROM housemix_local_authority WHERE tenant_id=${tenantId} FOR UPDATE`;
  if(rows.length!==1)throw Error("authority_not_provisioned");
  return rows[0];
}

export async function executeTakeover(db,{tenantId,plan,sourcePlan,nodeKey,sourcePublicKey,workstationId,
  attestation,peerDownSince,now=Date.now(),minPeerDownMs=DEFAULT_PEER_DOWN_MS,enableC=false}){
  if(!uuid.test(tenantId??"")||!plans.includes(plan)||!plans.includes(sourcePlan)||plan===sourcePlan||
     plan==="C"&&enableC!==true)throw Error("invalid_takeover_target");
  if(!Number.isInteger(minPeerDownMs)||minPeerDownMs<DEFAULT_PEER_DOWN_MS)throw Error("invalid_takeover_threshold");
  if(!Number.isFinite(peerDownSince)||now-peerDownSince<minPeerDownMs)throw Error("takeover_peer_recently_reachable");
  const filled={...attestation,tenantId,workstationId,sourcePlan,sourceFingerprint:nodeFingerprint(sourcePublicKey)};
  const bound=attestationDigest(filled);
  if(attestation.sourceFingerprint!==undefined&&attestation.sourceFingerprint!==filled.sourceFingerprint)
    throw Error("takeover_source_mismatch");
  return db.begin("isolation level repeatable read",async tx=>{
    const a=await lockedAuthority(tx,tenantId);
    const [previous]=await tx`SELECT proof,attestation,fork_point FROM housemix_authority_takeovers
      WHERE tenant_id=${tenantId} AND from_epoch=${filled.sourceEpoch} AND recorded_role='successor'`;
    if(previous){
      if(a.plan!==plan)throw Error("takeover_conflict");
      return {state:"active",replayed:true,plan,epoch:a.epoch,record:{takeover:true,proof:previous.proof,attestation:previous.attestation},forkPoint:previous.fork_point};
    }
    if(a.plan!==sourcePlan||!a.frozen||a.target_plan!==plan)throw Error("takeover_replica_not_fenced");
    if(a.epoch!==filled.sourceEpoch)throw Error("takeover_epoch_mismatch");
    await requireReconciledProgramReplica(tx,tenantId);
    const [device]=await tx`SELECT 1 FROM local_devices WHERE tenant_id=${tenantId} AND id=${workstationId}
      AND device_role='workstation' AND status='active'`;
    if(!device)throw Error("takeover_requires_workstation");
    const digest=await frozenDigest(tx,tenantId);
    const [programs]=await tx`SELECT coalesce(max(sequence),0)::text AS sequence FROM housemix_program_events WHERE tenant_id=${tenantId}`;
    const [outbox]=await tx`SELECT id,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
      FROM sync_outbox WHERE tenant_id=${tenantId} ORDER BY created_at DESC,id DESC LIMIT 1`;
    const forkPoint={digest,programSequence:programs.sequence,outbox:outbox??null};
    // With the row journal (034), record the former writer's last journal
    // position present in this replica.
    const [journal]=await tx`SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.sync_outbox'::regclass
      AND attname='journal_seq' AND NOT attisdropped) AS installed`;
    if(journal.installed){
      const [former]=await tx`SELECT coalesce(max(journal_seq),0)::text AS seq FROM sync_outbox
        WHERE tenant_id=${tenantId} AND source_plan=${sourcePlan} AND journal_seq IS NOT NULL`;
      forkPoint.formerJournalSeq=former.seq;
    }
    const proof=signAuthority("takeover",{tenantId,from:sourcePlan,to:plan,epoch:a.epoch,digest},nodeKey,bound);
    const next=(BigInt(a.epoch)+1n).toString();
    await tx`INSERT INTO housemix_authority_takeovers
      (tenant_id,from_epoch,to_epoch,from_plan,to_plan,workstation_id,attestation,fork_point,proof,recorded_role)
      VALUES(${tenantId},${a.epoch},${next},${sourcePlan},${plan},${workstationId},${tx.json(filled)},${tx.json(forkPoint)},${tx.json(proof)},'successor')`;
    await tx`UPDATE housemix_local_authority SET plan=${plan},epoch=${next},frozen=false,target_plan=NULL WHERE tenant_id=${tenantId}`;
    return {state:"active",replayed:false,plan,epoch:next,record:{takeover:true,proof,attestation:filled},forkPoint};
  });
}

// Run on the former writer when it learns of a newer epoch. It never writes
// business data: it only fences itself and records the successor's proof.
export async function applyTakeoverProof(db,{tenantId,plan,record,nodes}){
  const successor=nodes?.[record?.proof?.transfer?.to];
  if(!successor)throw Error("invalid_takeover_proof");
  const t=verifyTakeover(record,successor);
  if(t.tenantId!==tenantId||t.from!==plan)throw Error("takeover_not_for_this_node");
  const next=(BigInt(t.epoch)+1n).toString();
  return db.begin(async tx=>{
    const a=await lockedAuthority(tx,tenantId);
    if(a.superseded_by_epoch&&BigInt(a.superseded_by_epoch)>=BigInt(next))return {state:"superseded",epoch:a.epoch,supersededBy:a.superseded_by_epoch};
    if(a.plan!==plan||BigInt(a.epoch)>BigInt(t.epoch))return {state:"ignored",epoch:a.epoch};
    if(a.epoch!==t.epoch)throw Error("takeover_epoch_mismatch");
    await tx`INSERT INTO housemix_authority_takeovers
      (tenant_id,from_epoch,to_epoch,from_plan,to_plan,workstation_id,attestation,fork_point,proof,recorded_role)
      VALUES(${tenantId},${t.epoch},${next},${t.from},${t.to},${record.attestation.workstationId},
        ${tx.json(record.attestation)},${tx.json({digest:t.digest})},${tx.json(record.proof)},'superseded')
      ON CONFLICT (tenant_id,from_epoch) DO NOTHING`;
    await tx`UPDATE housemix_local_authority SET frozen=true,target_plan=${t.to},superseded_by_epoch=${next}
      WHERE tenant_id=${tenantId}`;
    return {state:"superseded",epoch:a.epoch,supersededBy:next};
  });
}

export async function authorityState(db,tenantId){
  const [a]=await db`SELECT plan,epoch::text,frozen,target_plan,superseded_by_epoch::text
    FROM housemix_local_authority WHERE tenant_id=${tenantId}`;
  if(!a)return null;
  const [t]=await db`SELECT proof,attestation FROM housemix_authority_takeovers
    WHERE tenant_id=${tenantId} AND recorded_role='successor' ORDER BY from_epoch DESC LIMIT 1`;
  return {plan:a.plan,epoch:a.epoch,frozen:a.frozen,targetPlan:a.target_plan,supersededBy:a.superseded_by_epoch,
    takeover:t?{takeover:true,proof:t.proof,attestation:t.attestation}:null};
}

export function encodeTakeoverHeader(record){return Buffer.from(JSON.stringify(record)).toString("base64url");}
export function decodeTakeoverHeader(value){
  if(typeof value!=="string"||value.length>8192||!/^[A-Za-z0-9_-]+$/.test(value))throw Error("invalid_takeover_header");
  return JSON.parse(Buffer.from(value,"base64url").toString("utf8"));
}

// Single-use nonces bound to the workstation that requested them.
export function createNonceBook({ttlMs=60_000,limit=64,now=Date.now}={}){
  const book=new Map();
  const sweep=()=>{for(const [k,v] of book)if(v.expires<=now())book.delete(k)};
  return {
    issue(deviceId){
      sweep();
      if(book.size>=limit)throw Error("takeover_nonce_capacity");
      const nonce=randomBytes(32).toString("base64url");
      book.set(nonce,{deviceId,expires:now()+ttlMs});
      return nonce;
    },
    consume(nonce,deviceId){
      sweep();
      const entry=typeof nonce==="string"?book.get(nonce):undefined;
      if(entry)book.delete(nonce);
      return Boolean(entry&&entry.deviceId===deviceId);
    },
  };
}

// Tracks when the source stopped answering LAN health probes.
export function createPeerMonitor({probe,intervalMs=5_000,now=Date.now}){
  let downSince=null,timer,running=false;
  const tick=async()=>{
    if(running)return;
    running=true;
    try{
      if(await probe().catch(()=>false))downSince=null;
      else downSince??=now();
    }finally{running=false}
  };
  return {
    tick,
    start(){timer=setInterval(tick,intervalMs);timer.unref?.();return tick();},
    stop(){clearInterval(timer)},
    get downSince(){return downSince},
  };
}

// Bounded HTTPS GET pinned to one certificate (LAN only, no redirects).
export function pinnedJsonRequest(certificatePem,{timeoutMs=3_000,maxBytes=64*1024}={}){
  const certificate=new X509Certificate(certificatePem);
  const fingerprint=certificate.fingerprint256;
  return (url,{method="GET",headers={},body}={})=>new Promise((resolve,reject)=>{
    const req=request(url,{method,headers,ca:certificatePem,minVersion:"TLSv1.2",rejectUnauthorized:true,
      timeout:timeoutMs,checkServerIdentity(host,cert){
        if(cert.fingerprint256!==fingerprint)return Error("peer_certificate_mismatch");
        return certificate.checkIP(host)?undefined:checkServerIdentity(host,cert);
      }},res=>{
      const chunks=[];let size=0;
      res.on("data",c=>{size+=c.length;if(size>maxBytes)res.destroy(Error("peer_response_too_large"));else chunks.push(c)});
      res.on("error",reject);
      res.on("end",()=>{
        const text=Buffer.concat(chunks).toString("utf8");
        let json=null;try{json=text?JSON.parse(text):null}catch{}
        resolve({status:res.statusCode,json});
      });
    });
    req.on("timeout",()=>req.destroy(Error("peer_timeout")));
    req.on("error",reject);
    req.end(body);
  });
}

const hash=value=>createHash("sha256").update(value,"utf8").digest();
// Workstation authentication against this node's own device registry.
export function deviceAuthenticator(db){
  return async(req,res,next)=>{
    const match=/^Bearer ([A-Za-z0-9_-]{32,256})$/.exec(req.get("authorization")||"");
    if(!match)return res.status(401).json({error:"device_auth_required"});
    try{
      const [device]=await db`SELECT d.id,d.tenant_id,d.device_role FROM local_devices d JOIN tenants t ON t.id=d.tenant_id
        WHERE d.device_key_hash=${hash(match[1])} AND d.status='active' AND t.status='active' LIMIT 1`;
      if(!device)return res.status(401).json({error:"invalid_device_credentials"});
      req.device=device;next();
    }catch{return res.status(503).json({error:"database_unavailable"})}
  };
}

// Routes served by the standby takeover daemon.
export function registerTakeoverRoutes(app,db,authenticate,context){
  const {tenantId,plan,sourcePlan,nodeKey,sourcePublicKey,monitor,nonces,minPeerDownMs,enableC,onActivated}=context;
  const fingerprint=nodeFingerprint(sourcePublicKey);
  app.get("/v1/authority/state",async(_req,res)=>{
    res.set("Cache-Control","no-store");
    try{
      const state=await authorityState(db,tenantId);
      return state?res.json(state):res.status(404).json({error:"authority_not_provisioned"});
    }catch{return res.status(503).json({error:"database_unavailable"})}
  });
  app.get("/v1/takeover/nonce",authenticate,async(req,res)=>{
    res.set("Cache-Control","no-store");
    if(req.device.tenant_id!==tenantId||req.device.device_role!=="workstation")return res.status(403).json({error:"takeover_requires_workstation"});
    try{
      const state=await authorityState(db,tenantId);
      return res.json({nonce:nonces.issue(req.device.id),sourcePlan,sourceEpoch:state?.plan===sourcePlan?state.epoch:null,sourceFingerprint:fingerprint});
    }catch(error){return res.status(error.message==="takeover_nonce_capacity"?429:503).json({error:error.message})}
  });
  app.post("/v1/takeover/attest",authenticate,async(req,res)=>{
    res.set("Cache-Control","no-store");
    if(req.device.tenant_id!==tenantId||req.device.device_role!=="workstation")return res.status(403).json({error:"takeover_requires_workstation"});
    const input=req.body?.attestation;
    if(!input||typeof input!=="object"||!nonces.consume(input.nonce,req.device.id))return res.status(409).json({error:"takeover_nonce_invalid"});
    try{
      const attestation={sourceEpoch:input.sourceEpoch,probes:input.probes,downForMs:input.downForMs,nonce:input.nonce,
        sourceFingerprint:input.sourceFingerprint};
      const result=await executeTakeover(db,{tenantId,plan,sourcePlan,nodeKey,sourcePublicKey,workstationId:req.device.id,
        attestation,peerDownSince:monitor.downSince??NaN,minPeerDownMs,enableC});
      if(!result.replayed)await onActivated?.(result);
      return res.status(result.replayed?200:201).json(result);
    }catch(error){
      const known=/^(takeover_|invalid_takeover|authority_)/.test(error.message);
      return res.status(known?409:503).json({error:known?error.message:"takeover_unavailable"});
    }
  });
}

// Middleware for the regular API: exposes the epoch, accepts a successor's
// proof delivered by any client, and refuses writes carrying a newer epoch.
export function authorityFence(db,{tenantId,plan,nodes,cacheMs=2_000,now=Date.now}){
  let cached=null,loadedAt=0,loading=null;
  const load=async(force=false)=>{
    if(!force&&cached&&now()-loadedAt<cacheMs)return cached;
    loading??=db`SELECT epoch::text,frozen,superseded_by_epoch::text FROM housemix_local_authority WHERE tenant_id=${tenantId}`
      .then(([row])=>{cached=row??null;loadedAt=now();return cached}).finally(()=>{loading=null});
    return loading;
  };
  const accept=async record=>{
    const result=await applyTakeoverProof(db,{tenantId,plan,record,nodes});
    await load(true);
    return result;
  };
  const middleware=async(req,res,next)=>{
    try{
      const header=req.get("x-housemix-takeover");
      if(header)await accept(decodeTakeoverHeader(header)).catch(()=>{});
      const state=await load();
      if(!state)return next();
      res.set("X-HouseMix-Epoch",state.epoch);
      if(state.superseded_by_epoch)res.set("X-HouseMix-Superseded-By",state.superseded_by_epoch);
      const write=!["GET","HEAD","OPTIONS"].includes(req.method);
      const claimed=req.get("x-housemix-epoch");
      if(write&&state.superseded_by_epoch)return res.status(409).json({error:"station_authority_superseded",epoch:state.superseded_by_epoch});
      if(write&&typeof claimed==="string"&&/^[1-9]\d{0,18}$/.test(claimed)&&BigInt(claimed)>BigInt(state.epoch))
        return res.status(409).json({error:"stale_epoch",epoch:state.epoch});
      return next();
    }catch{return res.status(503).json({error:"authority_unavailable"})}
  };
  return {middleware,accept,load};
}

// The former writer polls its configured successor on the LAN. An unreachable
// successor changes nothing: A keeps operating offline.
export function watchSuccessor({fetchJson,url,accept,intervalMs=10_000}){
  let timer,running=false;
  const tick=async()=>{
    if(running)return;running=true;
    try{
      const {status,json}=await fetchJson(new URL("/v1/authority/state",url));
      if(status===200&&json?.takeover)await accept(json.takeover).catch(()=>{});
    }catch{}finally{running=false}
  };
  timer=setInterval(tick,intervalMs);timer.unref?.();
  tick();
  return ()=>clearInterval(timer);
}

export async function readLimited(path,limit=64*1024){
  const info=await lstat(path);
  if(!info.isFile()||info.size>limit)throw Error("invalid_authority_file");
  return readFile(path,"utf8");
}
// {"A":"-----BEGIN PUBLIC KEY-----...","B":"..."} authority node public keys.
export async function loadNodeKeys(path){
  const parsed=JSON.parse(await readLimited(path));
  const nodes={};
  for(const plan of plans)if(typeof parsed[plan]==="string")nodes[plan]=createPublicKey(parsed[plan]);
  if(!nodes.A||!nodes.B)throw Error("invalid_authority_nodes");
  return nodes;
}

export {TAKEOVER_MIN_DOWN_MS,TAKEOVER_MIN_PROBES};
