// Standby takeover daemon. Runs on B (never on A) against the fenced restored
// replica. Input JSON on stdin:
// {tenantId, plan:"B", sourcePlan:"A", staging, nodeKeyFile, sourcePublicKeyFile,
//  sourceUrl, sourceCertFile, tlsCertFile, tlsKeyFile, host, port,
//  minPeerDownMs?, enableC?, activatedFile}
import postgres from "postgres";
import express from "express";
import {createServer} from "node:https";
import {createPrivateKey,createPublicKey,randomUUID} from "node:crypto";
import {writeFile,rename} from "node:fs/promises";
import {isAbsolute} from "node:path";
import {stagingRestoreConnection} from "../station-database-restore.mjs";
import {registerTakeoverRoutes,createNonceBook,createPeerMonitor,deviceAuthenticator,pinnedJsonRequest,readLimited,DEFAULT_PEER_DOWN_MS} from "../station-takeover.mjs";
import lanDiscovery from "../../../../desktop/lan-discovery.cjs";

const file=async(path,limit=16_384)=>{
  if(!isAbsolute(path??""))throw Error("absolute_path_required");
  return readLimited(path,limit);
};
let db,server,monitor;
try{
  if(process.env.HOUSEMIX_TAKEOVER_APPROVED!=="true"||process.stdin.isTTY)throw Error("takeover_not_approved");
  let json="";
  process.stdin.setEncoding("utf8");
  for await(const block of process.stdin){json+=block;if(json.length>32768)throw Error("invalid_input")}
  const input=JSON.parse(json);
  const source=new URL(input.sourceUrl);
  if(source.protocol!=="https:"||!lanDiscovery.privateAddress(source.hostname))throw Error("source_must_be_lan");
  if(!lanDiscovery.privateAddress(input.host))throw Error("listener_must_be_lan");
  const url=stagingRestoreConnection(input.staging);
  db=postgres(url.href,{max:3,connect_timeout:5});
  const probe=pinnedJsonRequest(await file(input.sourceCertFile));
  monitor=createPeerMonitor({probe:async()=>(await probe(new URL("/health",source))).status===200});
  await monitor.start();
  const app=express();
  app.disable("x-powered-by");
  app.use(express.json({limit:"16kb",strict:true}));
  registerTakeoverRoutes(app,db,deviceAuthenticator(db),{
    tenantId:input.tenantId,plan:input.plan,sourcePlan:input.sourcePlan,
    nodeKey:createPrivateKey(await file(input.nodeKeyFile)),
    sourcePublicKey:createPublicKey(await file(input.sourcePublicKeyFile)),
    monitor,nonces:createNonceBook(),minPeerDownMs:input.minPeerDownMs??DEFAULT_PEER_DOWN_MS,enableC:input.enableC===true,
    // The host supervisor restarts the regular API with this plan.
    onActivated:async result=>{
      if(!isAbsolute(input.activatedFile??""))return;
      const temp=input.activatedFile+"."+randomUUID()+".tmp";
      await writeFile(temp,JSON.stringify({plan:result.plan,epoch:result.epoch,record:result.record,forkPoint:result.forkPoint}),{flag:"wx",mode:0o600,flush:true});
      await rename(temp,input.activatedFile);
      console.log(JSON.stringify({state:"takeover_active",plan:result.plan,epoch:result.epoch}));
    },
  });
  server=createServer({cert:await file(input.tlsCertFile),key:await file(input.tlsKeyFile),minVersion:"TLSv1.2"},app);
  server.listen(Number(input.port),input.host,()=>console.log(JSON.stringify({state:"watching",source:source.host})));
  const stop=async()=>{monitor.stop();server.close();await db.end({timeout:5})};
  process.on("SIGINT",stop);process.on("SIGTERM",stop);
}catch(error){
  console.error(JSON.stringify({error:/^[a-z_]+$/.test(error.message)?error.message:"takeover_daemon_failed"}));
  monitor?.stop();server?.close();await db?.end({timeout:5});
  process.exitCode=1;
}
