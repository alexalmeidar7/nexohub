import postgres from "postgres";
import {createPrivateKey,createPublicKey} from "node:crypto";
import {lstat,readFile} from "node:fs/promises";
import {isAbsolute} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {stagingRestoreConnection} from "../station-database-restore.mjs";
import {advanceHandoff} from "../automatic-handoff.mjs";

async function pem(path){
  if(!isAbsolute(path))throw Error();
  const st=await lstat(path);
  if(!st.isFile()||st.size>16384)throw Error();
  return readFile(path);
}
let db;
try{
  if(process.stdin.isTTY)throw Error();
  let json="";
  process.stdin.setEncoding("utf8");
  for await(const block of process.stdin){json+=block;if(json.length>32768)throw Error()}
  const input=JSON.parse(json);
  const {tenantId,slug,plan,proofDirectory,stateDirectory,enableC}=input;
  const url=stagingRestoreConnection(input.staging);
  const nodeKey=createPrivateKey(await pem(input.nodeKeyFile));
  const adminKey=createPublicKey(await pem(input.adminPublicKeyFile));
  const nodes={};
  for(const id of ["A","B","C"])nodes[id]=createPublicKey(await pem(input.publicKeys[id]));
  if(new Set(Object.values(nodes).map(key=>key.export({type:"spki",format:"pem"}))).size!==3)throw Error();
  db=postgres(url.href,{max:1,connect_timeout:5});
  const options={tenantId,slug,plan,nodes,nodeKey,adminKey,proofDirectory,stateDirectory,enableC};
  let last="",delay=1000;
  for(;;){
    let result;
    try{
      result=await advanceHandoff(db,options);
      delay=15000;
    }catch(error){
      if(!["ENOENT","ETIMEDOUT","ECONNRESET","ECONNREFUSED","EHOSTUNREACH","ENETUNREACH","CONNECTION_CLOSED"].includes(error.code))throw error;
      delay=Math.min(delay*2,60000);
      result={state:"waiting_for_connection_or_proof"};
    }
    const text=JSON.stringify(result);
    if(text!==last)process.stdout.write(text+"\n");
    last=text;
    if(result.state==="active")break;
    await sleep(delay);
  }
}catch{
  process.stdout.write(JSON.stringify({state:"blocked"})+"\n");process.exitCode=1;
}finally{await db?.end()}
