import {lstat,mkdir,readdir,readFile,link,writeFile,unlink,realpath} from "node:fs/promises";
import {createHash,randomUUID} from "node:crypto";
import {join,isAbsolute,relative} from "node:path";

async function folder(base,tenant,create){
  if(!isAbsolute(base)||relative(await realpath(base),base)!=="")throw Error("invalid_root");
  const dir=join(base,tenant);
  if(create)await mkdir(dir).catch(e=>{if(e.code!=="EEXIST")throw e});
  const stat=await lstat(dir);
  if(!stat.isDirectory()||relative(await realpath(dir),dir)!=="")throw Error("unsafe_folder");
  return dir;
}
async function read(file){
  const stat=await lstat(file);
  if(!stat.isFile()||stat.size>16384)throw Error("invalid_file");
  return readFile(file);
}
const index=async dir=>(await readdir(dir)).filter(f=>/^[1-9][0-9]*\.json$/.test(f)).length;
const digest=data=>createHash("sha256").update(data).digest("hex");

// Only the station verifies and applies the signed encrypted envelopes.
export async function deliver({tenant,directory,destination},resume){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenant))throw Error("invalid_tenant");
  const from=await folder(directory,tenant,false),to=await folder(destination,tenant,true);
  if(!relative(from,to))throw Error("same_folder");
  const total=await index(from),existing=await index(to);
  if(existing>total)throw Error("source_rollback");
  let previous="0".repeat(64),cursor=0,copied=0;
  if(resume?.cursor&&resume.cursor<=existing&&resume.cursor<=total){
    const name=resume.cursor+".json";
    if(digest(await read(join(from,name)))!==resume.digest||digest(await read(join(to,name)))!==resume.digest)
      throw Error("conflict");
    cursor=resume.cursor;previous=resume.digest;
  }
  while(cursor<total&&copied<100){
    const n=cursor+1,name=n+".json",target=join(to,name);
    const bytes=await read(join(from,name)),packet=JSON.parse(bytes);
    if(packet.tenant!==tenant||packet.revision!==n||packet.previous!==previous||
      !["iv","body","tag","signature"].every(k=>typeof packet[k]==="string")||
      Object.keys(packet).length!==7||!bytes.equals(Buffer.from(JSON.stringify(packet))))throw Error("invalid_sequence");
    if(n>existing){
      const tmp=join(to,randomUUID()+".tmp");
      await writeFile(tmp,bytes,{flag:"wx",mode:0o600,flush:true});
      try{await link(tmp,target)}finally{await unlink(tmp)}
      copied++;
    }
    if(!(await read(target)).equals(bytes))throw Error("conflict");
    previous=digest(bytes);cursor=n;
  }
  return {cursor,digest:previous,total,copied};
}

export function distribute(stations,observe=()=>{}){
  let closed=false;
  const timers=new Set();
  for(const station of stations){
    let cursor,delay=1000,cycles=0;
    async function tick(){
      if(closed)return;
      try{
        cursor=await deliver(station,cycles++%240===0?undefined:cursor);
        delay=cursor.cursor<cursor.total?250:15000;
        observe(station.tenant,{state:"copied",cursor:cursor.cursor,total:cursor.total});
      }catch{
        cursor=undefined;delay=Math.min(300000,delay*2);
        observe(station.tenant,{state:"pending"});
      }
      if(!closed){
        const timer=setTimeout(()=>{timers.delete(timer);void tick()},delay);
        timers.add(timer);
      }
    }
    void tick();
  }
  return ()=>{closed=true;for(const timer of timers)clearTimeout(timer);timers.clear()};
}
