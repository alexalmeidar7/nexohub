// Builds one encrypted package per active station from a Supabase backup, on this computer only.
// No request ever leaves the machine: the backup is restored into a disposable local PostgreSQL and the
// cloud reader of the activation is answered from it (same queries, same filters, same limits).
// The backup, the staging database, the packages and the keys stay out of Git and out of the installer.
//
//   node emergency-pack.mjs --backup <Supabase CLI folder (database/schema.sql + data.sql) | file.backup>
//        --storage <folder with one subfolder per bucket> --out <new folder> --pgbin <PostgreSQL bin>
//        [--origin https://<project>.supabase.co] [--port 55471] [--station <empresa_config id>]
import postgres from "postgres";
import {execFileSync,spawnSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {cloudReader} from "../activation-cloud.mjs";
import {collectObjects,storageLinks} from "../activate-station.mjs";
import {newPackageKey,writePackage,openPackage,readPackageIdentity} from "../emergency-package.mjs";

const args=Object.fromEntries(process.argv.slice(2).reduce((a,v,i,all)=>(v.startsWith("--")&&a.push([v.slice(2),all[i+1]?.startsWith("--")||all[i+1]===undefined?"true":all[i+1]]),a),[]));
for(const k of ["backup","storage","out","pgbin"])if(!args[k])throw Error("missing --"+k);
const out=path.resolve(args.out),port=Number(args.port||55471),pgbin=args.pgbin;
if(fs.existsSync(out)&&fs.readdirSync(out).length)throw Error("--out must be a new or empty folder");
// Never write packages inside a Git work tree.
for(let d=out;;d=path.dirname(d)){if(fs.existsSync(path.join(d,".git")))throw Error("--out is inside a Git work tree: refusing");if(path.dirname(d)===d)break;}
fs.mkdirSync(out,{recursive:true});
const log=(...m)=>console.log(new Date().toISOString().slice(11,19),...m);
const pg=(exe,a,opt={})=>execFileSync(path.join(pgbin,exe),a,{stdio:["ignore","pipe","pipe"],...opt});

// 1. Backup source and its date.
const backup=path.resolve(args.backup);
let kind,backupAt,origin=args.origin;
if(fs.statSync(backup).isDirectory()){
  kind="cli";
  for(const f of ["schema.sql","data.sql"])if(!fs.existsSync(path.join(backup,"database",f)))throw Error("database/"+f+" not found in --backup");
  backupAt=fs.statSync(path.join(backup,"database","data.sql")).mtime.toISOString();
  const linked=path.join(backup,"supabase",".temp","linked-project.json");
  if(!origin&&fs.existsSync(linked))origin=`https://${JSON.parse(fs.readFileSync(linked,"utf8")).ref}.supabase.co`;
}else{
  kind="custom";
  const toc=pg("pg_restore.exe",["-l",backup]).toString();
  const m=/Archive created at (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)/.exec(toc);
  backupAt=m?new Date(m[1].replace(" ","T")).toISOString():fs.statSync(backup).mtime.toISOString();
}
if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(origin??""))throw Error("--origin https://<project>.supabase.co is required");
log("backup",kind,backupAt);

// 2. Disposable staging PostgreSQL (trust, 127.0.0.1 only), inside --out.
const staging=path.join(out,"_staging");
pg("initdb.exe",["-D",staging,"-U","postgres","--auth=trust","-E","UTF8","--locale=C"]);
// stdio ignored: the server inherits no pipe, so this returns as soon as pg_ctl does.
pg("pg_ctl.exe",["-D",staging,"-o",`-p ${port} -h 127.0.0.1`,"-l",path.join(out,"_staging.log"),"-w","start"],{stdio:"ignore"});
const psql=(file,extra=[])=>spawnSync(path.join(pgbin,"psql.exe"),["-X","-q","-h","127.0.0.1","-p",String(port),"-U","postgres","-d","staging","-v","ON_ERROR_STOP=0",...extra,...(file?["-f",file]:[])],{encoding:"utf8",maxBuffer:1<<28});
const summary={backupAt,kind,stations:[]};
let db;
try{
  pg("psql.exe",["-X","-q","-h","127.0.0.1","-p",String(port),"-U","postgres","-d","postgres","-c","CREATE DATABASE staging"]);
  if(kind==="cli"){
    const roles=path.join(backup,"database","roles.sql"),minimal=path.join(out,"_roles.sql");
    // Role names only (no passwords): the schema grants refer to them.
    fs.writeFileSync(minimal,fs.existsSync(roles)?fs.readFileSync(roles,"utf8").split(/\r?\n/).filter(l=>/^(CREATE|ALTER) ROLE /.test(l)).map(l=>l.replace(/PASSWORD '[^']*'/g,"")).join("\n"):"");
    psql(minimal);
    const s=psql(path.join(backup,"database","schema.sql"));
    const d=psql(path.join(backup,"database","data.sql"),["-c","SET session_replication_role=replica"]);
    summary.restoreErrors={schema:(s.stderr.match(/ERROR/g)??[]).length,data:(d.stderr.match(/ERROR/g)??[]).length};
    fs.writeFileSync(path.join(out,"_restore-errors.txt"),[s.stderr,d.stderr].join("\n").split("\n").filter(l=>/ERROR/.test(l)).join("\n"));
  }else{
    const r=spawnSync(path.join(pgbin,"pg_restore.exe"),["-h","127.0.0.1","-p",String(port),"-U","postgres","-d","staging","--no-owner","--no-acl","--disable-triggers",backup],{encoding:"utf8",maxBuffer:1<<28});
    summary.restoreErrors={restore:(r.stderr.match(/error:/gi)??[]).length};
    fs.writeFileSync(path.join(out,"_restore-errors.txt"),r.stderr);
  }
  log("restored",JSON.stringify(summary.restoreErrors));
  db=postgres({host:"127.0.0.1",port,user:"postgres",database:"staging",max:2,onnotice:()=>{}});
  await db`SET TIME ZONE 'UTC'`;

  // 3. The cloud, answered locally. Only the queries the activation makes are understood.
  const storageRoot=path.resolve(args.storage);
  const mimes=new Map((await db`SELECT bucket_id,name,metadata->>'mimetype' AS mime FROM storage.objects`).map(o=>[o.bucket_id+"/"+o.name,o.mime]));
  const ident=v=>{if(!/^[a-z_][a-z0-9_]*$/.test(v))throw Error("bad identifier "+v);return '"'+v+'"'};
  let current=null;const missing=[],notFound=[],served=[];
  const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json",...headers}});
  async function request(input){
    const url=new URL(String(input));
    if(url.origin!==origin)return new Response(null,{status:404});
    if(url.pathname==="/auth/v1/user")return json({id:current.owner,email:current.email,email_confirmed_at:current.confirmed});
    const object=/^\/storage\/v1\/object\/(?:public|authenticated)\/([^/]+)\/(.+)$/.exec(url.pathname);
    if(object){
      const bucket=decodeURIComponent(object[1]),name=decodeURIComponent(object[2]);
      const file=path.join(storageRoot,bucket,...name.split("/"));
      if(!file.startsWith(storageRoot+path.sep)||!fs.existsSync(file)){missing.push(bucket+"/"+name);return new Response(null,{status:404});}
      const bytes=fs.readFileSync(file);served.push({object:bucket+"/"+name,size:bytes.length,type:mimes.get(bucket+"/"+name)||null});
      return new Response(bytes,{status:200,headers:{"content-length":String(bytes.length),"content-type":mimes.get(bucket+"/"+name)||"application/octet-stream"}});
    }
    const rest=/^\/rest\/v1\/([a-z_][a-z0-9_]*)$/.exec(url.pathname);
    if(!rest){notFound.push(url.pathname);return new Response(null,{status:404});}
    const table=rest[1],q=url.searchParams;
    const offset=Number(q.get("offset")??0),limit=Number(q.get("limit")??1000);
    if(table==="housemix_station_primary"){
      const rows=q.get("station_id")==="eq."+current.owner?[{device_id:current.deviceId}]:[];
      return json(rows,200,{"content-range":`0-${rows.length}/${rows.length}`});
    }
    const where=[],params=[];
    for(const [k,v] of q){
      if(["select","order","offset","limit"].includes(k))continue;
      const m=/^(eq|gte|in)\.(.*)$/s.exec(v);if(!m)throw Error("filter "+k);
      if(m[1]==="eq"){params.push(m[2]);where.push(`t.${ident(k)}::text=$${params.length}`);}
      else if(m[1]==="gte"){params.push(m[2]);where.push(`t.${ident(k)}>=$${params.length}::timestamptz`);}
      else{params.push(m[2].replace(/^\(|\)$/g,"").split(",").filter(Boolean));where.push(`t.${ident(k)}::text=ANY($${params.length}::text[])`);}
    }
    const select=q.get("select")??"*",order=(q.get("order")??"id.asc").replace(/\.asc$/,"");
    const cols=select==="*"?"t.*":select.split(",").map(c=>"t."+ident(c)).join(",");
    const filter=where.length?"WHERE "+where.join(" AND "):"";
    const exists=(await db`SELECT to_regclass(${"public."+table}) AS r`)[0].r;
    // The shared music curiosity catalog was never created in the cloud this backup comes from: no row exists,
    // so it is an empty catalog (recorded in resumo.json). Any other missing table still refuses the station.
    if(!exists&&table==="music_curiosity_catalog"){summary.emptyAbsent=[...new Set([...(summary.emptyAbsent??[]),table])];return json([],200,{"content-range":`0-0/0`});}
    if(!exists){notFound.push(table);return new Response(null,{status:404});}
    const [{n}]=await db.unsafe(`SELECT count(*)::int AS n FROM public.${ident(table)} t ${filter}`,params);
    const [{rows}]=await db.unsafe(`SELECT coalesce(json_agg(to_jsonb(x)-'__ord' ORDER BY x.__ord),'[]')::text AS rows FROM
      (SELECT ${cols},row_number() OVER (ORDER BY t.${ident(order)}) AS __ord FROM public.${ident(table)} t ${filter} ORDER BY t.${ident(order)} OFFSET ${offset|0} LIMIT ${limit|0}) x`,params);
    return new Response(rows,{status:200,headers:{"content-type":"application/json","content-range":`${offset}-${offset+limit}/${n}`}});
  }

  // 4. One package per active station.
  const stations=await db`SELECT e.id,e.user_id,e.nome,u.email,u.email_confirmed_at FROM public.empresa_config e
    LEFT JOIN auth.users u ON u.id=e.user_id WHERE e.ativo IS TRUE ORDER BY e.nome`;
  const keys=[];
  for(const s of stations){
    if(args.station&&args.station!==s.id)continue;
    const entry={name:s.nome,station:s.id};
    summary.stations.push(entry);
    try{
      if(!s.email||!s.email_confirmed_at)throw Error("account");
      current={owner:s.user_id,email:s.email,confirmed:new Date(s.email_confirmed_at).toISOString(),deviceId:randomUUID()};
      missing.length=0;notFound.length=0;served.length=0;
      const reader=cloudReader({origin,apiKey:"sb_publishable_pacote_local",accessToken:"pacote-local",owner:s.user_id,deviceId:current.deviceId,request});
      const identity=await reader.identify();
      const snapshot=await reader.snapshot(identity);
      // Objects that cannot go in the package: absent from the backup, or over the local limit (24 MB).
      const skipped=[];
      for(const url of storageLinks(snapshot,{origin}).keys()){
        const m=/^\/storage\/v1\/object\/(?:public|authenticated)\/([^/]+)\/(.+)$/.exec(new URL(url).pathname);
        const file=m&&path.join(storageRoot,decodeURIComponent(m[1]),...decodeURIComponent(m[2]).split("/"));
        if(!file||!fs.existsSync(file))skipped.push({url,reason:"absent"});
        else if(fs.statSync(file).size>25165824)skipped.push({url,reason:"too-large",size:fs.statSync(file).size});
      }
      const blobs=new Map();
      let objects;
      try{objects=await collectObjects(snapshot,{origin,apiKey:"sb_publishable_pacote_local",accessToken:"pacote-local"},()=>{},async b=>{const id=(await import("node:crypto")).createHash("sha256").update(b).digest("hex");blobs.set(id,b);return id},request,new Set(skipped.map(x=>x.url)))}
      catch(e){entry.missing=[...missing];entry.lastServed=served.slice(-2);entry.servedCount=served.length;throw e}
      const files=[];
      for(const m of objects.manifest){
        const r=await objects.fetchObject(m.url);
        files.push({url:m.url,bytes:Buffer.from(await r.arrayBuffer()),type:r.headers.get("content-type")});
      }
      const counts={programs:snapshot.program.programs.length,activePrograms:snapshot.program.programs.filter(p=>p.ativo===true).length,
        presenters:snapshot.program.presenters.length,scripts:snapshot.program.scripts.length,musicRecords:snapshot.music.records.length,
        media:files.length,skippedMedia:skipped.length,rows:snapshot.rows};
      const key=newPackageKey();
      const safe=s.nome.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"radio";
      const file=path.join(out,`${safe}-${backupAt.slice(0,10)}.hmpkg`);
      const written=await writePackage(file,{key,snapshot,objects:files,skipped,
        identity:{owner:identity.owner,station:identity.station,name:identity.name,email:identity.email,origin,backupAt,createdAt:new Date().toISOString(),counts}});
      // Read back with the key before handing it over.
      const back=await openPackage(file,key);
      if(back.manifest.media.length!==files.length||back.identity.station!==s.id||(await readPackageIdentity(file,key)).owner!==s.user_id)throw Error("package-verify");
      Object.assign(entry,{ok:true,skipped:skipped.map(x=>({reason:x.reason,size:x.size})),file:path.basename(file),bytes:written.bytes,mediaBytes:written.mediaBytes,counts,settingsDefault:snapshot.settingsDefault});
      keys.push(`${s.nome}\t${path.basename(file)}\t${key}`);
      log("ok",path.basename(file),JSON.stringify(counts));
    }catch(e){
      Object.assign(entry,{ok:false,reason:e.message,notFound:[...new Set(notFound)]});
      log("FAIL",s.id,e.message,entry.missing?.length?`missing=${entry.missing.length}`:"");
    }
  }
  fs.writeFileSync(path.join(out,"CHAVES-NAO-ENVIAR.txt"),
    "Chaves dos pacotes de emergência. Entregue a cada rádio só a sua chave, por um canal diferente do pacote.\r\nNunca coloque este arquivo nem os pacotes no GitHub ou no instalador.\r\n\r\n"+keys.join("\r\n")+"\r\n",{flag:"wx"});
  fs.writeFileSync(path.join(out,"resumo.json"),JSON.stringify(summary,null,1));
}finally{
  await db?.end();
  try{pg("pg_ctl.exe",["-D",staging,"-m","fast","-w","stop"])}catch{}
}
console.log(JSON.stringify({backupAt:summary.backupAt,stations:summary.stations.map(({missing,...s})=>({...s,missing:missing?.length}))},null,1));
