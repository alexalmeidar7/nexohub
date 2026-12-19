import {readFile,lstat} from "node:fs/promises";
import {isAbsolute} from "node:path";
import {restoreReceivedPoint} from "../restore-received-point.mjs";

// Nexo Backup invokes this worker over private stdin. Never pass connection
// strings, key material or real customer identifiers in command-line arguments.
let key;
try{
  process.stdin.setEncoding("utf8");
  let raw="";
  for await(const text of process.stdin){
    raw+=text;
    if(raw.length>32768)throw Error();
  }
  const {root,tenant,expected,staging,mediaParent,target,keyFile}=JSON.parse(raw);
  if(!isAbsolute(keyFile)||process.stdin.isTTY)throw Error();
  const stat=await lstat(keyFile);
  if(!stat.isFile()||stat.size>256)throw Error();
  const encoded=(await readFile(keyFile,"utf8")).trim();
  if(!/^[0-9a-f]{64}$/i.test(encoded))throw Error();
  key=Buffer.from(encoded,"hex");
  const outcome=await restoreReceivedPoint({root,tenant,expected,staging,mediaParent,target,key});
  process.stdout.write(JSON.stringify({...outcome,promoted:false})+"\n");
}catch(error){
  const known=["invalid_staging_restore_database","invalid_target","unexpected_point","invalid_source","staging_not_empty",
    "schema_mismatch","invalid_media_name","cyclic_dependencies","media_size","media_digest","row_mismatch","count_mismatch",
    "invalid_authority","content_conflict","history_conflict","expected_point_required","invalid_receipt"];
  process.stdout.write(JSON.stringify({error:known.includes(error.message)?error.message:"recovery_failed",promoted:false})+"\n");
  process.exitCode=1;
}finally{key?.fill(0)}
