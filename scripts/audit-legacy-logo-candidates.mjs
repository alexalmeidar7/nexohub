import {readFile,writeFile,lstat} from "node:fs/promises";
import {createHash} from "node:crypto";
import {basename,join} from "node:path";
const hash=v=>createHash("sha256").update(v).digest("hex");
const read=async path=>JSON.parse(await readFile(path,"utf8"));
const [refs,logos,names,existing,storage,report]=process.argv.slice(2);
const files=(await read("src/data/sponsor_logo_assets.json")).nameToFilename;
const index=new Map();
for(const [label,file] of Object.entries(files)){
  const key=createHash("md5").update(label.normalize("NFD").replace(/[^a-zA-Z0-9]/g,"").toLowerCase()).digest("hex");
  if(!index.has(key))index.set(key,new Set());
  index.get(key).add(file);
}
const rows=await read(logos),lookup=new Map((await read(names)).map(r=>[r.id,r.nk]));
const paths=new Map((await read(existing)).map(r=>[r.keyHash,r]));
const current=new Set((await read(storage)).results.filter(x=>x.status===200&&x.size===x.expected).map(r=>r.sha256));
const records=[];
for(const ref of await read(refs)){
  const suffix=ref.b+"/"+ref.k,keyHash=hash(suffix),old=paths.get(keyHash);
  if(!old)throw Error("missing_review");
  const hashes=new Set(old.hashes);
  for(const row of rows.filter(r=>r.u.endsWith(suffix))){
    for(const name of index.get(lookup.get(row.id))??[]){
      if(name!==basename(name)||name.includes(":"))throw Error("invalid_file");
      const file=join("public/storage/comercial/logos",name);
      const stat=await lstat(file).catch(e=>{if(e.code!=="ENOENT")throw e});
      if(stat?.isFile())hashes.add(hash(await readFile(file)));
    }
  }
  records.push({keyHash,active:!!old.active,hashes:[...hashes],current:[...hashes].filter(h=>current.has(h)),originalVerified:false});
}
await writeFile(report,JSON.stringify(records),{flag:"wx",mode:0o600});
for(const list of [records,records.filter(x=>x.active)])console.log({total:list.length,candidates:list.filter(x=>x.hashes.length).length,ambiguous:list.filter(x=>x.hashes.length>1).length,current:list.filter(x=>x.current.length).length});
