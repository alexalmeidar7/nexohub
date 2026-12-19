// Incremental archive. It is not a writer lease or an automatic promotion grant.
import {createHmac,createHash,randomUUID} from "node:crypto";
import {createReadStream,constants} from "node:fs";
import {lstat,mkdir,open,link,unlink,copyFile,realpath,readFile,readdir,rename} from "node:fs/promises";
import {join,isAbsolute,relative,sep} from "node:path";
function separate(a,b){
  const r=relative(a,b);
  return isAbsolute(r)||r.startsWith(".."+sep);
}
import {sealDatabaseBackup,verifyDatabaseBackup,readVerifiedBackup} from "./database-backup.mjs";

const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const sha=data=>createHash("sha256").update(data).digest("hex");
const mac=(key,data)=>createHmac("sha256",key).update("nexo-stream-v1\n").update(data).digest("hex");
const cap=64*1024*1024;
export function startNexoStream(env,db,keys,observe=()=>{}){
  if(env.NEXO_BACKUP_STREAM_APPROVED!=="true")return ()=>{};
  let timer,closed=false,delay=15000;
  async function tick(){
    let key,tenant=env.NEXO_BACKUP_TENANT_ID;
    try{
      if(!keys&&!isAbsolute(env.NEXO_BACKUP_STREAM_KEY_FILE??""))throw Error("key_required");
      const raw=keys?.streamKey??(await readFile(env.NEXO_BACKUP_STREAM_KEY_FILE,"utf8")).trim();
      if(!/^[a-f0-9]{64}$/i.test(raw))throw Error("invalid_key");
      key=Buffer.from(raw,"hex");
      tenant=tenant||(await db`SELECT id FROM tenants WHERE slug=${env.NEXO_BACKUP_SLUG} AND status='active'`)[0]?.id;
      const captured=await capturePoint({db,root:env.NEXO_BACKUP_OUTBOX,tenant,
        key,media:env.NEXO_BACKUP_MEDIA,slug:env.NEXO_BACKUP_SLUG,managed:!!keys});
      observe(tenant,{cursor:captured.cursor,state:"ready",at:new Date().toISOString()});
      delay=15000;
    }catch{
      if(tenant)observe(tenant,{state:"failed",at:new Date().toISOString()});
      delay=Math.min(delay*2,300000);
      console.warn("NEXO_BACKUP_CAPTURE_UNAVAILABLE");
    }finally{
      key?.fill(0);
      if(!closed){timer=setTimeout(tick,delay);timer.unref();}
    }
  }
  timer=setTimeout(tick,1000);timer.unref();
  return ()=>{closed=true;clearTimeout(timer);};
}
const file=(dir,id)=>join(dir,id+".files.gcm");
const idFor=(key,tenant,digest)=>mac(key,tenant+":"+digest).slice(0,32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,"$1-$2-$3-$4-$5");
async function folder(root,tenant,key){
  if(!uuid.test(tenant)||!Buffer.isBuffer(key)||key.length!==32||!isAbsolute(root))throw Error("invalid_scope");
  const dir=join(root,tenant);
  await mkdir(dir,{recursive:true,mode:0o700});
  if(relative(await realpath(dir),dir)!=="")throw Error("redirected_storage");
  return dir;
}
async function publish(path,data,replace=false){
  const tmp=path+"."+randomUUID()+".tmp",f=await open(tmp,"wx",0o600);
  try{
    try{await f.writeFile(data);await f.sync();}finally{await f.close();}
    if(replace)await rename(tmp,path);else await link(tmp,path);
  }finally{await unlink(tmp).catch(e=>{if(e.code!=="ENOENT")throw e;});}
}
async function receipt(dir,name,tenant,key){
  const path=join(dir,name);
  let info;
  try{info=await lstat(path);}catch(e){if(e.code==="ENOENT")return null;throw e;}
  if(!info.isFile()||info.size>2048)throw Error("invalid_receipt");
  const {record,signature}=JSON.parse(await readFile(path,"utf8"));
  if(signature!==mac(key,JSON.stringify(record))||record.tenant!==tenant||!Number.isSafeInteger(record.cursor)||
     record.cursor<1||!hex.test(record.digest)||!hex.test(record.manifest))throw Error("invalid_receipt");
  return record;
}
function encoded(record,key){return JSON.stringify({record,signature:mac(key,JSON.stringify(record))});}
const point=n=>"point-"+n+".json";
export async function capturePoint({db,root,tenant,key,media,slug,managed=false}){
  if(!isAbsolute(media)||!/^[a-z0-9][a-z0-9-]{1,62}$/.test(slug))throw Error("invalid_media");
  const dir=await folder(root,tenant,key),seen=new Set();
  const previous=await receipt(dir,"latest.json",tenant,key);
  async function save(data){
    if(data.length>cap)throw Error("object_limit");
    const digest=sha(data),backupId=idFor(key,tenant,digest);
    if(!seen.has(digest)){
      const opts={directory:root,key,tenantId:tenant,backupId,kind:"files",maxBytes:cap};
      try{
        const check=await verifyDatabaseBackup({...opts,path:file(dir,backupId)});
        if(check.sha256!==digest)throw Error("object_conflict");
      }catch(e){
        if(e.code!=="ENOENT")throw e;
        await sealDatabaseBackup({...opts,stream:[data]});
      }
      seen.add(digest);
    }
    return digest;
  }
  const tables=await db.begin("isolation level repeatable read read only",async tx=>{
    const stations=await tx`SELECT id,slug FROM tenants LIMIT 2`;
    if(stations.length!==1||stations[0].id!==tenant||stations[0].slug!==slug)throw Error("tenant_mismatch");
    const [state]=await tx`SELECT plan,frozen,epoch::text FROM housemix_local_authority WHERE tenant_id=${tenant}`;
    if(!state||state.plan!=="A"||state.frozen)throw Error("primary_not_active");
    const list=await tx`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`;
    const result=[];
    for(const {tablename} of list){
      const rows=[];
      for await(const batch of tx`SELECT to_jsonb(t)::text AS payload FROM public.${tx(tablename)} t`.cursor(16)){
        for(const row of batch)rows.push(await save(Buffer.from(row.payload)));
      }
      result.push([tablename,rows.sort()]);
    }
    return {epoch:state.epoch,records:result};
  });
  const files=[];
  async function scan(base,part=""){
    for(const entry of (await readdir(base,{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:1)){
      const path=join(base,entry.name),name=part+entry.name;
      if(entry.isDirectory()){await scan(path,name+"/");continue;}
      if(!entry.isFile())throw Error("unsafe_media");
      const before=await lstat(path),chunks=[];
      for await(const block of createReadStream(path,{highWaterMark:4*1024*1024}))chunks.push(await save(block));
      const after=await lstat(path);
      if(before.size!==after.size||before.mtimeMs!==after.mtimeMs)throw Error("media_changed");
      files.push([name,before.size,chunks]);
    }
  }
  const mediaRoot=join(media,managed?"HouseMix-"+tenant:slug);
  if(relative(await realpath(mediaRoot),mediaRoot)!==""||!separate(mediaRoot,dir)||
    !separate(dir,mediaRoot))throw Error("unsafe_media");
  await scan(mediaRoot);
  const data=Buffer.from(JSON.stringify({version:1,tenant,tables,files})),manifest=await save(data);
  if(previous?.manifest===manifest)return previous;
  const cursor=(previous?.cursor??0)+1,prior=previous?.digest??null;
  const record={tenant,cursor,prior,manifest,digest:sha(JSON.stringify([tenant,cursor,prior,manifest]))};
  const orphan=await receipt(dir,point(cursor),tenant,key);
  if(orphan&&orphan.prior!==prior)throw Error("history_conflict");
  if(!orphan)await publish(join(dir,point(cursor)),encoded(record,key));
  await publish(join(dir,"latest.json"),encoded(orphan??record,key),true);
  return orphan??record;
}

export async function pullPoints({source,root,tenant,key,budget,signal,onProgress=()=>{}}){
  const dest=await folder(root,tenant,key),src=join(source,tenant);
  if(!isAbsolute(source)||relative(await realpath(src),src)!==""||!separate(src,dest)||!separate(dest,src)||
    !Number.isSafeInteger(budget)||budget<1)throw Error("invalid_replica");
  const head=await receipt(src,"latest.json",tenant,key);
  if(!head)throw Error("source_pending");
  let current=await receipt(dest,"latest.json",tenant,key),written=0,read=0;
  if((current?.cursor??0)>head.cursor)throw Error("source_rollback");
  async function obtain(digest){
    signal?.throwIfAborted();
    if(!hex.test(digest))throw Error("invalid_digest");
    const backupId=idFor(key,tenant,digest),path=file(dest,backupId);
    const opts={key,tenantId:tenant,backupId,kind:"files",maxBytes:cap};
    async function check(p){
      const verified=await verifyDatabaseBackup({...opts,path:p});
      if(verified.sha256!==digest)throw Error("content_conflict");
      return verified;
    }
    try{return await check(path);}catch(e){if(e.code!=="ENOENT")throw e;}
    const from=file(src,backupId),s=await lstat(from);
    if(!s.isFile()||s.size>cap+33)throw Error("invalid_object");
    if(written+s.size>budget)throw Error("budget");
    const tmp=path+"."+randomUUID()+".tmp";
    await copyFile(from,tmp,constants.COPYFILE_EXCL);
    try{
      const f=await open(tmp,"r+");try{await f.sync();}finally{await f.close();}
      const verified=await check(tmp);
      read+=s.size;
      await link(tmp,path);written+=s.size;
      return verified;
    }finally{await unlink(tmp);}
  }
  for(let n=(current?.cursor??0)+1;n<=head.cursor;n++){
    const started=performance.now(),before=written;
    const progress={point:n,sourceCursor:head.cursor,kind:n===1?"initial":"incremental",phase:"inventory",
      totalBytes:null,transferredBytes:0,percent:null,bytesPerSecond:0,pendingFiles:null,pendingObjects:null};
    onProgress({...progress});
    function report(phase){
      const amount=written-before;
      progress.phase=phase;
      progress.transferredBytes=amount;
      progress.bytesPerSecond=Math.round(amount*1000/Math.max(1,performance.now()-started));
      progress.percent=phase==="complete"?100:progress.totalBytes?Math.min(99.99,Math.floor(amount*10000/progress.totalBytes)/100):null;
      onProgress({...progress});
    }
    const next=await receipt(src,point(n),tenant,key);
    if(!next||next.cursor!==n||next.prior!==(current?.digest??null)||n===head.cursor&&next.digest!==head.digest)
      throw Error("history_conflict");
    try{
      const verified=await obtain(next.manifest),buffers=[];
      for await(const block of readVerifiedBackup({path:file(dest,verified.backupId),receipt:verified,key,kind:"files"}))buffers.push(block);
      const model=JSON.parse(Buffer.concat(buffers));
      if(model.tenant!==tenant||model.version!==1)throw Error("tenant_mismatch");
      const hashes=new Set();
      for(const [,rows] of model.tables.records)for(const h of rows)hashes.add(h);
      for(const [,,chunks] of model.files)for(const h of chunks)hashes.add(h);
      const needed=new Set();
      let total=written-before;
      for(const h of hashes){
        if(!hex.test(h))throw Error("invalid_digest");
        const id=idFor(key,tenant,h);
        try{await lstat(file(dest,id));}catch(e){
          if(e.code!=="ENOENT")throw e;
          const info=await lstat(file(src,id));
          if(!info.isFile()||info.size>cap+33)throw Error("invalid_object");
          total+=info.size;needed.add(h);
        }
      }
      const waiters=new Map();
      progress.pendingFiles=0;
      for(const [,,chunks] of model.files){
        const missing=new Set(chunks.filter(h=>needed.has(h)));
        if(missing.size)progress.pendingFiles++;
        for(const h of missing){
          if(!waiters.has(h))waiters.set(h,[]);
          waiters.get(h).push(missing);
        }
      }
      progress.totalBytes=total;
      progress.pendingObjects=needed.size;
      report("copy");
      for(const digest of hashes){
        await obtain(digest);
        if(needed.delete(digest)){
          for(const set of waiters.get(digest)??[]){set.delete(digest);if(!set.size)progress.pendingFiles--;}
          progress.pendingObjects=needed.size;
          report("copy");
        }
      }
      report("commit");
    }catch(e){if(e.message==="budget"&&written>0)break;throw e;}
    const stored=await receipt(dest,point(n),tenant,key);
    if(stored&&stored.digest!==next.digest)throw Error("history_conflict");
    if(!stored)await publish(join(dest,point(n)),encoded(next,key));
    await publish(join(dest,"latest.json"),encoded(next,key),true);
    current=next;
    report("complete");
  }
  if(current?.cursor===head.cursor&&current.digest!==head.digest)throw Error("history_conflict");
  return {cursor:current?.cursor??0,sourceCursor:head.cursor,readBytes:read,writtenBytes:written};
}

// Read an authenticated point without publishing or moving the receiver cursor.
export async function openReceivedPoint({root,tenant,key,expected}){
  if(!expected||!hex.test(expected.digest)||!Number.isSafeInteger(expected.cursor)||expected.cursor<1)throw Error("expected_point_required");
  const dir=await folder(root,tenant,key);
  const head=await receipt(dir,"latest.json",tenant,key);
  if(!head||head.cursor!==expected.cursor||head.digest!==expected.digest)throw Error("unexpected_point");
  const selected=await receipt(dir,point(head.cursor),tenant,key);
  if(!selected||JSON.stringify(selected)!==JSON.stringify(head)||
    sha(JSON.stringify([tenant,head.cursor,head.prior,head.manifest]))!==head.digest)throw Error("history_conflict");
  async function get(hash){
    if(!hex.test(hash))throw Error("invalid_digest");
    const backupId=idFor(key,tenant,hash),path=file(dir,backupId);
    if(!(await lstat(path)).isFile())throw Error("unsafe_object");
    const checked=await verifyDatabaseBackup({key,path,tenantId:tenant,backupId,kind:"files",maxBytes:cap});
    if(checked.sha256!==hash)throw Error("content_conflict");
    const chunks=[];
    for await(const chunk of readVerifiedBackup({path,receipt:checked,key,kind:"files"}))chunks.push(chunk);
    const data=Buffer.concat(chunks);
    if(sha(data)!==hash)throw Error("content_conflict");
    return data;
  }
  const model=JSON.parse(await get(head.manifest));
  if(model.tenant!==tenant||model.version!==1)throw Error("tenant_mismatch");
  return {head,model,get};
}
