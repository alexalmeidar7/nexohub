import {build} from "esbuild";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {join} from "node:path";
const root="tmp/hmd-official-1.0.105-remote/workers";
await mkdir(root,{recursive:false});
const files=[];
for(const [name,source] of Object.entries({
  "restore-received-point":"api/scripts/restore-received-point",
  "automatic-handoff":"api/scripts/automatic-handoff",
  "station-takeover":"api/scripts/station-takeover",
  "return-reconcile":"api/scripts/return-reconcile",
  "distributor":"admin/distributor"
})){
  const file=name+".mjs",outfile=join(root,file);
  await build({entryPoints:["infra/offline-first/"+source+".mjs"],outfile,platform:"node",target:"node22",
    format:"esm",bundle:true,banner:{js:"import {createRequire} from 'node:module';const require=createRequire(import.meta.url);"}});
  const bytes=await readFile(outfile);
  if(bytes.includes("alex@nexobrasil.net"))throw Error("unexpected_admin_account");
  files.push({name:file,sha256:createHash("sha256").update(bytes).digest("hex")});
}
await writeFile(join(root,"manifesto.json"),JSON.stringify({version:"1.0.105",files},null,2),{flag:"wx"});
console.log("Built",files.length,"administration and recovery workers");
