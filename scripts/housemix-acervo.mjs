import {createHash,randomUUID} from "node:crypto";
import {constants,createReadStream} from "node:fs";
import {copyFile,link,lstat,mkdir,open,readFile,realpath,unlink} from "node:fs/promises";
import {isAbsolute,join,relative,sep} from "node:path";
import {pathToFileURL} from "node:url";

const digest=value=>createHash("sha256").update(value).digest("hex");
const outside=(root,file)=>{const rel=relative(root,file);return isAbsolute(rel)||rel===".."||rel.startsWith(".."+sep);};
async function hash(file){
  const stat=await lstat(file);
  if(!stat.isFile())throw Error("unsafe_object");
  const h=createHash("sha256");
  for await(const chunk of createReadStream(file))h.update(chunk);
  const after=await lstat(file);
  if(after.size!==stat.size||after.mtimeMs!==stat.mtimeMs)throw Error("source_changed");
  return h.digest("hex");
}
async function optionalHash(file){
  try{return await hash(file);}catch(e){if(e.code==="ENOENT")return null;throw e;}
}
async function publish(from,to,expected){
  const temp=to+"."+randomUUID()+".tmp";
  await copyFile(from,temp,constants.COPYFILE_EXCL);
  try{
    const f=await open(temp,"r+");
    try{await f.sync();}finally{await f.close();}
    if(await hash(temp)!==expected)throw Error("source_changed");
    try{await link(temp,to);}catch(e){if(e.code!=="EEXIST"||await hash(to)!==expected)throw e;}
  }finally{await unlink(temp);}
}
// The input is an authorized inventory of a local export. A different version
// gets a new receipt even when its bytes can be reused.
export async function reconcile({source,destination,tenant,objects,apply=false}){
  if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenant)||!Array.isArray(objects)||!objects.length)
    throw Error("invalid_inventory");
  const root=await realpath(source),store=await realpath(destination);
  if(!outside(root,store)||!outside(store,root))throw Error("overlap");
  const target=join(store,tenant);
  if(apply)await mkdir(target,{mode:0o700,recursive:true});
  const dir=await realpath(target).catch(e=>{if(e.code!=="ENOENT")throw e;});
  if(dir&&relative(dir,target)!=="")throw Error("redirected_store");
  const report={missing:[],divergent:[],duplicates:[],pending:[],reused:0,copied:0,verified:0};
  const seen=new Set(),ids=new Set();
  for(const item of objects){
    if(item.tenant!==tenant||typeof item.id!=="string"||!item.id||ids.has(item.id)||
       typeof item.path!=="string"||item.path.split("/").some(p=>!p||p==="."||p===".."||/[\\:\x00-\x1f]/.test(p)||/[. ]$/.test(p))||
       !/^[a-f0-9]{64}$/.test(item.sha256))throw Error("invalid_object");
    ids.add(item.id);
  }
  for(const {id,path,sha256} of objects){
    const ident=digest(JSON.stringify([tenant,id,path,sha256]));
    const from=join(root,path),to=join(target,sha256+".blob"),receipt=join(target,ident+".receipt");
    const actual=await realpath(from).catch(e=>{if(e.code!=="ENOENT")throw e;});
    if(!actual){report.missing.push(ident);continue;}
    if(outside(root,actual)||relative(actual,from)!=="")throw Error("redirected_source");
    if(await hash(from)!==sha256){report.divergent.push(ident);continue;}
    if(seen.has(sha256))report.duplicates.push(ident);
    seen.add(sha256);
    const prior=await optionalHash(to),marker=await optionalHash(receipt);
    if((prior&&prior!==sha256)||(marker&&marker!==digest(sha256))){
      report.divergent.push(ident);continue;
    }
    if(!apply&&(!prior||!marker)){report.pending.push(ident);continue;}
    if(prior)report.reused++;
    else{await publish(from,to,sha256);report.copied++;}
    if(!marker){
      const f=await open(receipt,"wx",0o600);
      try{await f.writeFile(sha256);await f.sync();}finally{await f.close();}
    }
    report.verified++;
  }
  return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [inventory,source,destination,mode]=process.argv.slice(2);
  const {tenant,objects}=JSON.parse((await readFile(inventory,"utf8")).replace(/^\uFEFF/,""));
  const result=await reconcile({tenant,objects,source,destination,apply:mode==="--copy"});
  console.log(JSON.stringify(result));
  if(result.verified!==objects.length)process.exitCode=2;
}
