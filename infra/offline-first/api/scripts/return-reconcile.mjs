// Runs on the returning former writer (A), never on the successor. Applies the
// successor's row journal once, preserves A's divergence and, with a freeze
// proof of the successor, prepares A for the regular planned handoff.
// Input JSON on stdin:
// {tenantId, plan:"A", database, successorUrl, successorCertFile, nodeKeyFile,
//  successorPublicKeyFile, freezeFile?}
import postgres from "postgres";
import {createPrivateKey,createPublicKey} from "node:crypto";
import {isAbsolute} from "node:path";
import {stationBackupConnection} from "../station-database-backup.mjs";
import {pinnedJsonRequest,readLimited} from "../station-takeover.mjs";
import {reconcileReturn,signJournalRequest} from "../return-reconcile.mjs";
import lanDiscovery from "../../../../desktop/lan-discovery.cjs";

const file=async(path,limit=16_384)=>{
  if(!isAbsolute(path??""))throw Error("absolute_path_required");
  return readLimited(path,limit);
};
let db;
try{
  if(process.env.HOUSEMIX_RETURN_APPROVED!=="true"||process.stdin.isTTY)throw Error("return_not_approved");
  let json="";
  process.stdin.setEncoding("utf8");
  for await(const block of process.stdin){json+=block;if(json.length>32768)throw Error("invalid_input")}
  const input=JSON.parse(json);
  const successor=new URL(input.successorUrl);
  if(successor.protocol!=="https:"||!lanDiscovery.privateAddress(successor.hostname))throw Error("successor_must_be_lan");
  const nodeKey=createPrivateKey(await file(input.nodeKeyFile));
  const request=pinnedJsonRequest(await file(input.successorCertFile),{timeoutMs:30_000,maxBytes:64*1024*1024});
  const call=async(method,path,body)=>{
    const {status,json:reply}=await request(new URL(path,successor),{method,
      headers:{...signJournalRequest({method,path,node:input.plan,nodeKey}),...(body?{"content-type":"application/json"}:{})},
      body:body?JSON.stringify(body):undefined});
    if(status!==200)throw Error(/^[a-z_]+$/.test(reply?.error??"")?reply.error:"journal_unavailable");
    return reply;
  };
  db=postgres(stationBackupConnection(input.database).href,{max:2,connect_timeout:5});
  const result=await reconcileReturn(db,{tenantId:input.tenantId,plan:input.plan,
    remote:{
      journal:q=>call("GET","/v1/authority/journal?"+new URLSearchParams(q)),
      keys:keys=>call("POST","/v1/authority/keys",{keys}),
      rows:items=>call("POST","/v1/authority/rows",{items}),
    },
    ...(input.freezeFile?{freeze:JSON.parse(await file(input.freezeFile,65_536)),
      successorKey:createPublicKey(await file(input.successorPublicKeyFile))}:{}),
  });
  console.log(JSON.stringify(result));
}catch(error){
  console.error(JSON.stringify({error:/^[a-z_]+$/.test(error.message)?error.message:"return_reconcile_failed"}));
  process.exitCode=1;
}finally{
  await db?.end({timeout:5});
}
