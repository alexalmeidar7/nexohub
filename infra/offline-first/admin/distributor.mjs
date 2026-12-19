import {listenRemote} from "./remote.mjs";
import {readFile} from "node:fs/promises";
import {isAbsolute} from "node:path";
import {distribute} from "./deliver.mjs";
const file=process.argv[2];
if(!file||!isAbsolute(file))throw Error("registry_required");
const {stations,tls}=JSON.parse(await readFile(file,"utf8"));
if(!Array.isArray(stations)||new Set(stations.map(s=>s.tenant)).size!==stations.length)throw Error("invalid_registry");
const previous=new Map();
function observe(tenant,state){
  const value=JSON.stringify(state);
  if(previous.get(tenant)!==value){
    console.log(JSON.stringify({at:new Date().toISOString(),tenant,...state}));
    previous.set(tenant,value);
  }
}
const remote=tls?await listenRemote(tls,stations,observe):null;
const stopFolders=distribute(stations.filter(s=>s.destination&&!s.fingerprint256),observe);
function stop(){remote?.close();stopFolders()}
process.once("SIGTERM",stop);
process.once("SIGINT",stop);
