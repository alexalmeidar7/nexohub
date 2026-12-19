import {createPublicKey,randomUUID} from "node:crypto";
import {readFile,lstat,link,unlink,writeFile,realpath} from "node:fs/promises";
import {join,relative,isAbsolute} from "node:path";
import {activateStation,readyStation} from "./station-authority.mjs";
import {verifyAuthorityHistory,nodeFingerprint} from "./authority-control.mjs";

async function read(path,limit=65536){
  const info=await lstat(path);
  if(!info.isFile()||info.size>limit)throw Error("invalid_authority_file");
  return JSON.parse(await readFile(path,"utf8"));
}
async function once(path,record){
  const temp=path+"."+randomUUID()+".tmp";
  await writeFile(temp,JSON.stringify(record),{flag:"wx",flush:true,mode:0o600});
  try{await link(temp,path)}
  catch(e){
    if(e.code!=="EEXIST")throw e;
    if(JSON.stringify(await read(path))!==JSON.stringify(record))throw Error("different_handoff");
  }finally{await unlink(temp)}
}

// A timeout is never evidence that the former writer stopped.
// Only a signed freeze and the gateway's durable grant authorize the transition.
export async function advanceHandoff(db,options){
  const {tenantId,slug,plan,nodes,adminKey,nodeKey,proofDirectory,stateDirectory}=options;
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenantId)||
    !["A","B","C"].includes(plan)||plan==="C"&&options.enableC!==true||
    nodeFingerprint(createPublicKey(nodeKey))!==nodeFingerprint(nodes[plan]))throw Error("invalid_target");
  for(const dir of [proofDirectory,stateDirectory]){
    if(!isAbsolute(dir)||relative(await realpath(dir),dir)!=="")throw Error("unsafe_directory");
  }
  const [station]=await db`SELECT a.plan,a.frozen,a.target_plan,a.epoch::text AS epoch,current_database() AS name,
    (SELECT system_identifier::text FROM pg_control_system()) AS cluster,
    (SELECT oid::text FROM pg_database WHERE datname=current_database()) AS dbid
    FROM housemix_local_authority a JOIN tenants t ON t.id=a.tenant_id
    WHERE a.tenant_id=${tenantId} AND t.slug=${slug} AND t.status='active'`;
  if(!station||!/^housemix_restore_[0-9a-f]{32}$/.test(station.name))throw Error("invalid_staging");
  const path=join(stateDirectory,tenantId+".authority.json");
  const state=await read(path,16*1024*1024);
  verifyAuthorityHistory(state,tenantId,nodes,adminKey);
  if(!station.frozen){
    if(station.plan===plan&&state.current.plan===plan&&state.current.epoch===station.epoch)
      return {state:"active",epoch:station.epoch};
    throw Error("unfenced_station");
  }
  if(station.target_plan!==plan||station.plan===plan)throw Error("wrong_destination");
  const prefix=join(proofDirectory,tenantId+"."+station.epoch);
  if(state.current.epoch===station.epoch&&state.current.plan===station.plan){
    const freeze=await read(prefix+".freeze.json");
    const ready=await readyStation(db,{tenantId,plan,freeze,sourceKey:nodes[station.plan],nodeKey});
    await once(prefix+".request.json",{slug,freeze,ready});
    return {state:"awaiting_grant",epoch:station.epoch};
  }
  const last=state.history.at(-1);
  if(last?.emergency||state.current.plan!==plan||BigInt(state.current.epoch)!==BigInt(station.epoch)+1n)
    throw Error("authority_mismatch");
  const request=await read(prefix+".request.json");
  if(request.slug!==slug||JSON.stringify(request.ready)!==JSON.stringify(last.ready)||
    JSON.stringify(request.freeze)!==JSON.stringify(last.freeze))throw Error("different_handoff");
  // A single recipient database can claim this epoch on the shared proof volume.
  await once(prefix+".claim.json",{tenantId,plan,database:station.name,cluster:station.cluster,dbid:station.dbid,grant:last.grant});
  const result=await activateStation(db,{tenantId,plan,grant:last.grant,ready:last.ready,adminKey,nodePublicKey:nodes[plan]});
  return {state:"active",epoch:result.epoch};
}
