import {readFileSync as read,readdirSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {extractFile,listPackage} from "@electron/asar";
const resources="tmp/hmd-official-1.0.105-remote/output/win-unpacked/resources";
const archive=join(resources,"app.asar");
const list=listPackage(archive).map(x=>x.replaceAll("\\","/"));
assert.equal(JSON.parse(extractFile(archive,"package.json")).version,"1.0.105");
assert(!list.some(f=>f.includes("/infra/offline-first/admin/")||f.endsWith("/central.json")));
for(const file of ["main.cjs","preload.cjs","local-program-api.cjs","station-activation.cjs"]){
  const data=extractFile(archive,join("desktop",file));
  assert(read(join("desktop",file)).equals(data));
  assert(!data.includes("housemix:provision-server"));
}
const entries=readdirSync("dist/assets").filter(x=>x.endsWith(".js"));
let settings=false;
for(const path of entries){
  const local=read(join("dist/assets",path));
  assert(local.equals(extractFile(archive,join("dist","assets",path))),path);
  if(path.startsWith("LocalHouseMixWorkspace-")&&local.includes("database-status"))settings=true;
  assert(!local.includes("canProvisionLocalServer")&&!local.includes("provisionLocalServer"),path);
}
assert(settings);
const runtime=read(join(resources,"runtime/api/server.mjs"));
assert(runtime.equals(read("tmp/central105/runtime/api/server.mjs")));
for(const feature of ["/v1/access/next/","housemix_access_log.revision DESC","housemix_access_log","housemix_access_policy","identityTables","/v1/operators/database"])assert(runtime.includes(feature),feature);
assert(!runtime.includes("alex@nexobrasil.net"));
const schema="032_station_access.sql";
const original=read(join("infra/offline-first/schema",schema));
const schemaPath=list=>list.find(f=>f.name===schema);
const provisioner=join(resources,"runtime/provisioner");
const entry=schemaPath(readdirSync(provisioner,{recursive:true,withFileTypes:true}));
assert(entry&&read(join(entry.parentPath,entry.name)).equals(original));
console.log("PASS ASAR, "+entries.length+" JS assets, login, database settings, authority digest and schema 032");
