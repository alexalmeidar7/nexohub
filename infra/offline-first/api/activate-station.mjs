import postgres from "postgres";
import {createHash,createCipheriv,createDecipheriv,randomBytes} from "node:crypto";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {join} from "node:path";
import {cloudReader,digest} from "./activation-cloud.mjs";
import {hashOperatorPassword,normalizeOperatorEmail,verifyOperatorPassword} from "./local-operator-password.mjs";
import {importStationPrograms} from "./scripts/import-station-programs.mjs";
import {relinkStationMedia} from "./station-media-relink.mjs";
import {importStationMusic} from "./scripts/import-station-music.mjs";

const hash=b=>createHash("sha256").update(b).digest();
// detail: the real cause, for the local log only (the screen shows the code).
const check=(v,code="integrity",detail)=>{if(!v)throw Object.assign(Error(code),{detail})};
async function archive(root,key,data){
  const id=hash(data).toString("hex"),path=join(root,id+".enc");
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
  const body=Buffer.concat([iv,cipher.update(data),cipher.final(),cipher.getAuthTag()]);
  try{await writeFile(path,body,{flag:"wx",mode:0o600,flush:true})}catch(e){if(e.code!=="EEXIST")throw e}
  check((await verifyArchive(root,key,id)).equals(data),"archive");
  return id;
}
async function verifyArchive(root,key,id){
  check(/^[0-9a-f]{64}$/.test(id),"archive");
  const actual=await readFile(join(root,id+".enc"));
  const decode=createDecipheriv("aes-256-gcm",key,actual.subarray(0,12));
  decode.setAuthTag(actual.subarray(-16));
  const data=Buffer.concat([decode.update(actual.subarray(12,-16)),decode.final()]);
  check(hash(data).toString("hex")===id,"archive");
  return data;
}
// Storage links the activation would download, as url -> "public" | "authenticated".
export function storageLinks(snapshot,input){
  const links=new Map();
  const prefix=input.origin+"/storage/v1/object/";
  function scan(v,depth=0){
    check(depth<64,"capacity");
    if(v&&typeof v==="object"){for(const part of Object.values(v))scan(part,depth+1);return}
    if(typeof v!=="string")return;
    if(v.length&&/^\s*[\[{]/.test(v)){
      let parsed;
      try{parsed=JSON.parse(v)}catch{}
      if(parsed){scan(parsed,depth+1);return}
    }
    if(v.startsWith(prefix))return add(v);
    if(!v.includes(prefix))return;
    for(const m of v.matchAll(/(?:^|[\s"'(=])(https?:\/\/[^\s"'<>\\)]+)/gi)){
      if(m[1].startsWith(prefix))add(m[1]);
    }
  }
  function add(v){
    const url=new URL(v),match=/^\/storage\/v1\/object\/(public|authenticated|sign)\/(.+)$/.exec(url.pathname);
    check(match&&url.origin===input.origin&&!url.username&&!url.password,"media");
    const mode=match[1]==="public"?"public":"authenticated";
    links.set(input.origin+"/storage/v1/object/"+mode+"/"+match[2],mode);
  }
  scan(snapshot);
  return links;
}
// skip (emergency package only): objects that are not in the package (absent from the backup or over the
// local limit). They are not downloaded and answer 404, so the field keeps its original link.
export async function collectObjects(snapshot,input,report,store,request=fetch,skip=new Set()){
  const links=storageLinks(snapshot,input);
  for(const url of skip)links.delete(url);
  check(links.size<=500,"capacity");
  const cache=new Map(),manifest=[];
  let mediaBytes=0;
  for(const [url,mode] of links){
    const headers={"accept-encoding":"identity"};
    if(mode==="authenticated")Object.assign(headers,{apikey:input.apiKey,authorization:"Bearer "+input.accessToken});
    const response=await request(url,{headers,redirect:"error",signal:AbortSignal.timeout(45000)});
    const length=response.headers.has("content-length")?Number(response.headers.get("content-length")):null;
    const limit=Math.min(25165824,268435456-mediaBytes);
    check(response.ok&&response.status===200&&response.body&&limit>0&&(length===null||Number.isSafeInteger(length)&&length>0&&length<=limit),"media",`image status=${response.status} size=${length} limit=${limit}`);
    const chunks=[];let size=0;
    for await(const chunk of response.body){size+=chunk.length;check(size<=(length??limit),"media");chunks.push(chunk)}
    check(size>0&&(length===null||size===length),"media");
    const bytes=Buffer.concat(chunks),sha=await store(bytes);
    mediaBytes+=size;
    manifest.push({url,sha,size});
    const headersCopy=new Headers(response.headers);
    headersCopy.set("content-length",String(size));
    cache.set(url,{bytes,headers:headersCopy});
    report({phase:"media",done:manifest.length,total:links.size,mediaBytes});
  }
  return {manifest,fetchObject:async url=>{
    if(skip.has(String(url)))return new Response(null,{status:404});
    const hit=cache.get(String(url));check(hit,"media");
    return new Response(hit.bytes,{headers:hit.headers});
  }};
}
// A copy is only valid when the cloud returned this station, its settings, at least one active program and
// the music settings. An empty or partial answer (expired session, filtered read) must never be "verified".
function requireStationData(snapshot,owner,station,allowEmpty=false){
  // Settings are always present here: the cloud row, or the defaults the reader supplies after a
  // complete read that found no row (a new station). They are never written back to the cloud.
  check(snapshot.station?.id===station&&snapshot.station.user_id===owner&&snapshot.station.ativo===true&&
    snapshot.settings?.user_id===owner&&Array.isArray(snapshot.program?.programs)&&
    snapshot.music?.records?.some(r=>r.kind==="settings"&&r.id===owner),"incomplete");
  // A complete read with no active program: the station has no schedule yet.
  // Only the first access of a new station starts without one (emergency-package.mjs, writeEmptyPackage).
  check(allowEmpty&&!snapshot.program.programs.length||snapshot.program.programs.some(p=>p.user_id===owner&&p.ativo===true),"programs");
}
// A station already copied: its files are in the encrypted copy of this computer, so images left without a link are
// linked now. No package, password or network; nothing else of the station changes.
export async function relinkFromArchive(db,{deviceKey,deviceId,owner,station,media,archiveId}){
  check(/^[a-zA-Z0-9_-]{43}$/.test(deviceKey??""),"identity");
  const [tenant,...others]=await db`SELECT id FROM tenants WHERE status='active' LIMIT 2`;
  check(tenant&&!others.length,"existing");
  const key=hash("hmd-archive-v1:"+deviceKey),folder=join(media,"HouseMix-"+tenant.id);
  const {snapshot,manifest}=JSON.parse(await verifyArchive(folder,key,archiveId));
  check(snapshot.station.id===station&&snapshot.station.user_id===owner,"archive");
  const byUrl=new Map(manifest.map(o=>[o.url,o.sha]));
  return db.begin(async tx=>{
    await tx`SELECT id FROM tenants WHERE id=${tenant.id} FOR UPDATE`;
    const [device]=await tx`SELECT device_key_hash FROM local_devices WHERE id=${deviceId} AND tenant_id=${tenant.id} AND status='active' AND device_role='primary_server'`;
    check(device&&hash(deviceKey).equals(device.device_key_hash),"existing");
    return relinkStationMedia(tx,{tenant:tenant.id,device:deviceId,subject:owner,
      readObject:async url=>byUrl.has(url)?verifyArchive(folder,key,byUrl.get(url)):null});
  });
}
// options (emergency package only, never from the renderer): skip = objects left out of the package;
// allowDeferredMedia = those fields keep their link and the copy still completes (count in the result).
export async function activate(db,input,report,reader=cloudReader({...input,report}),request=fetch,options={}){
  const {password,deviceKey,owner,station,action,media,deviceId}=input;
  const identity=await reader.identify();
  check(identity.station===station&&owner===identity.owner&&identity.deviceId===deviceId,"identity");
  const email=normalizeOperatorEmail(identity.email);
  check(/^[a-zA-Z0-9_-]{43}$/.test(deviceKey));
  const [tenant,...others]=await db`SELECT id,slug,display_name FROM tenants LIMIT 2`;
  check(tenant&&!others.length&&tenant.display_name===identity.name,"existing");
  const t=tenant.id,binding={tenantId:t,stationId:station,ownerId:owner};
  const key=hash("hmd-archive-v1:"+deviceKey);
  const folder=join(media,"HouseMix-"+t);
  if(input.receipt){
    const recovered=await db.begin("isolation level repeatable read read only",async tx=>{
      const [authority]=await tx`SELECT plan,frozen,epoch FROM housemix_local_authority WHERE tenant_id=${t}`;
      if(!authority)return null;
      const r=input.receipt;
      check(authority.plan==="A"&&!authority.frozen&&Number(authority.epoch)===1&&
        r.owner===owner&&r.station===station&&r.tenant===t&&r.slug===tenant.slug&&r.deviceId===deviceId,"authority");
      check(action==="import"||action==="activate"&&input.fingerprint===r.fingerprint,"changed");
      const [account]=await tx`SELECT a.password_verifier,d.device_key_hash
        FROM local_operator_accounts a JOIN local_devices d USING(tenant_id)
        JOIN tenant_memberships m USING(tenant_id,user_subject)
        JOIN housemix_station_imports p USING(tenant_id)
        JOIN housemix_music_imports h USING(tenant_id,source_owner_id,source_station_id)
        WHERE a.tenant_id=${t} AND a.user_subject=${owner} AND a.email=${email} AND a.status='active'
        AND a.role='owner' AND m.role='owner' AND d.device_role='primary_server' AND d.id=${deviceId}
        AND d.status='active' AND p.source_station_id=${station} AND p.source_owner_id=${owner}`;
      check(account&&hash(deviceKey).equals(account.device_key_hash),"existing");
      check(await verifyOperatorPassword(password,account.password_verifier),"password");
      const {snapshot,manifest}=JSON.parse(await verifyArchive(folder,key,r.archiveId));
      check(snapshot.station.id===station&&snapshot.station.user_id===owner&&digest([digest(snapshot),manifest])===r.fingerprint,"archive");
      requireStationData(snapshot,owner,station,options.allowEmpty);
      const ids=new Set(manifest.map(entry=>entry.sha));
      for(const row of await tx`SELECT sha256 FROM housemix_station_media WHERE tenant_id=${t}`)ids.add(row.sha256);
      check(ids.size===r.files,"media");
      let done=0,mediaBytes=0;
      for(const id of ids){
        mediaBytes+=(await verifyArchive(folder,key,id)).length;
        report({phase:"verify",done:++done,total:ids.size,mediaBytes});
      }
      check(mediaBytes===r.mediaBytes,"media");
      return {...r,recovered:true};
    });
    if(recovered)return recovered;
  }
  const snapshot=await reader.snapshot(identity);
  requireStationData(snapshot,owner,station,options.allowEmpty);
  check(["import","activate"].includes(action));
  await mkdir(folder,{recursive:true});
  const objects=await collectObjects(snapshot,input,report,b=>archive(folder,key,b),request,options.skip);
  const fingerprint=digest([digest(snapshot),objects.manifest]);
  if(action==="activate")check(input.fingerprint===fingerprint,"changed");
  const archiveId=await archive(folder,key,Buffer.from(JSON.stringify({snapshot,manifest:objects.manifest})));
  // Match the jsonb field order used by the existing incremental importers.
  const normalize=async value=>(await db`SELECT ${db.json(value)}::jsonb AS data`)[0].data;
  const program=await normalize(snapshot.program),music=await normalize(snapshot.music);
  const source={readStation:()=>program,readMusicSource:()=>music};
  const verifier=await hashOperatorPassword(password);
  const result=await db.begin("isolation level serializable",async tx=>{
    // The copy itself is not a local change: the change journal (038) records only what happens after it.
    await tx`SELECT set_config('housemix.journal','off',true)`;
    const [locked]=await tx`SELECT id FROM tenants WHERE id=${t} AND status='active' FOR UPDATE`;
    check(locked,"existing");
    const [authority]=await tx`SELECT plan,frozen,epoch FROM housemix_local_authority WHERE tenant_id=${t}`;
    check(!authority||action==="activate"&&authority.plan==="A"&&!authority.frozen&&Number(authority.epoch)===1,"authority");
    const members=await tx`SELECT user_subject,role FROM tenant_memberships WHERE tenant_id=${t}`;
    const credentials=await tx`SELECT email,password_verifier,user_subject,role,status FROM local_operator_accounts WHERE tenant_id=${t}`;
    const devices=await tx`SELECT id,device_key_hash,device_role,status FROM local_devices WHERE tenant_id=${t}`;
    const fresh=!members.length&&!credentials.length&&!devices.length;
    if(fresh){
      check(action==="import"&&!authority,"existing");
      await tx`INSERT INTO tenant_memberships(tenant_id,user_subject,role) VALUES(${t},${owner},'owner')`;
      await tx`INSERT INTO local_operator_accounts(tenant_id,user_subject,email,password_verifier,role,status) VALUES(${t},${owner},${email},${verifier},'owner','active')`;
      await tx`INSERT INTO local_devices(id,tenant_id,device_key_hash,label,device_role,status) VALUES(${deviceId},${t},${hash(deviceKey)},${input.label},'primary_server','active')`;
    }else{
      const [c]=credentials,[d]=devices;
      check(members.length===1&&members[0].user_subject===owner&&members[0].role==="owner"&&credentials.length===1&&c.user_subject===owner&&c.email===email&&c.status==="active"&&c.role==="owner"&&
        devices.length===1&&d.id===deviceId&&d.status==="active"&&d.device_role==="primary_server"&&hash(deviceKey).equals(d.device_key_hash),"existing");
      check(await verifyOperatorPassword(password,c.password_verifier),"password");
    }
    const target={begin:(...args)=>args.at(-1)(tx)};
    report({phase:"programs"});
    const programs=await importStationPrograms({source,target,binding,apply:true,incremental:!fresh,
      storage:{origin:input.origin,maxBytes:256*1024*1024,maxRequests:500,fetchObject:objects.fetchObject,
        credentials:{accessToken:input.accessToken,apiKey:input.apiKey}}});
    check(!programs.scriptConflicts,"media","script conflicts="+programs.scriptConflicts);
    check(!programs.storage?.deferred||options.allowDeferredMedia===true,"media","images not downloaded="+programs.storage?.deferred);
    check(!programs.commercialResult?.conflicts,"media","record conflicts="+programs.commercialResult?.conflicts);
    // Links with a cache suffix, and any other field the importer does not know, also find their copied file.
    const byUrl=new Map(objects.manifest.map(o=>[o.url,o.sha]));
    const relinked=await relinkStationMedia(tx,{tenant:t,device:deviceId,subject:owner,
      readObject:async url=>byUrl.has(url)?verifyArchive(folder,key,byUrl.get(url)):null});
    report({phase:"music"});
    await importStationMusic({source,target,binding,apply:true,incremental:!fresh});
    const [counts]=await tx`SELECT
      (SELECT count(*) FROM housemix_music_source_rows WHERE tenant_id=${t}) AS music,
      (SELECT count(*) FROM housemix_imported_program_sources WHERE tenant_id=${t}) AS programs,
      (SELECT count(*) FROM housemix_imported_presenters WHERE tenant_id=${t}) AS presenters,
      (SELECT count(*) FROM housemix_station_media WHERE tenant_id=${t}) AS media`;
    check(+counts.music===snapshot.music.records.length&&+counts.programs===snapshot.program.programs.length&&+counts.presenters===snapshot.program.presenters.length,"integrity",
      `copied music=${counts.music}/${snapshot.music.records.length} programs=${counts.programs}/${snapshot.program.programs.length} presenters=${counts.presenters}/${snapshot.program.presenters.length}`);
    const verified=new Map(objects.manifest.map(o=>[o.sha,o.size]));
    let done=0,mediaBytes=0;
    for await(const batch of tx`SELECT sha256,content FROM housemix_station_media WHERE tenant_id=${t} ORDER BY sha256`.cursor(1)){
      for(const row of batch){
        check(await archive(folder,key,row.content)===row.sha256,"media");
        verified.set(row.sha256,row.content.length);mediaBytes+=row.content.length;
        report({phase:"verify",done:++done,total:+counts.media,mediaBytes});
      }
    }
    check(done===+counts.media);
    const last=await reader.identify();
    check(last.station===station&&last.owner===owner&&last.deviceId===deviceId,"principal");
    if(action==="activate"&&!authority)
      await tx`INSERT INTO housemix_local_authority(tenant_id,plan,epoch) VALUES(${t},'A',1)`;
    return {fingerprint,archiveId,tenant:t,slug:tenant.slug,rows:snapshot.rows,bytes:snapshot.bytes,deferredMedia:Math.max(programs.storage?.deferred??0,relinked.missing),
      mediaBytes:[...verified.values()].reduce((n,size)=>n+size,0),files:verified.size};
  });
  return result;
}
