import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import postgres from "postgres";
import {label,validTrack} from "../music-state.mjs";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const startValid=n=>Number.isSafeInteger(n)&&n>=946684800000&&n<4102444800000;
const chunk=500, maxRows=250000,maxBytes=256*1024*1024;
const tables={history:"musicas_tocadas",curiosity:"infomusic",blocked:"infomusic_excecoes",shared_catalog:"music_curiosity_catalog"};
const canonicalKey=(a,t)=>JSON.stringify([label(a),label(t)]);
function check(value){if(typeof value!=="string"||!uuid.test(value))throw Error("invalid_station_binding");return value;}
export async function readMusicSource(source,binding){
  const owner=check(binding.ownerId),station=check(binding.stationId);
  return source.begin("isolation level repeatable read read only",async tx=>{
    if(!(await tx`SELECT 1 FROM public.empresa_config WHERE id=${station} AND user_id=${owner}`).length)throw Error("source_station_owner_mismatch");
    const settings=await tx`SELECT user_id AS id, jsonb_build_object('user_id',user_id,'infomusic_excecoes',infomusic_excecoes,'music_source_mode',music_source_mode,'music_xml_url',music_xml_url) AS record FROM public.user_settings WHERE user_id=${owner}`;
    // No row: a new station; the local copy uses the cloud column defaults. Never more than one.
    if(settings.length>1)throw Error("music_source_settings_missing");
    const record=settings[0]?.record??{user_id:owner,infomusic_excecoes:"",music_source_mode:"online",music_xml_url:""};
    const records=[{kind:"settings",id:owner,record}];
    let bytes=Buffer.byteLength(JSON.stringify(records)),sharedAvailable=false;
    const [shared]=await tx`SELECT to_regclass('public.music_curiosity_catalog') IS NOT NULL AS present`;
    sharedAvailable=shared.present;
    for(const [kind,table] of Object.entries(tables)){
      if(kind==="shared_catalog"&&!sharedAvailable)continue;
      let after=null;
      for(;;){
        const rows=kind==="shared_catalog"
          ?await tx`SELECT id,to_jsonb(t) AS record FROM public.${tx(table)} t WHERE (${after}::uuid IS NULL OR id>${after}::uuid) ORDER BY id LIMIT ${chunk}`
          :await tx`SELECT id,to_jsonb(t) AS record FROM public.${tx(table)} t WHERE user_id=${owner} AND (${after}::uuid IS NULL OR id>${after}::uuid) ORDER BY id LIMIT ${chunk}`;
        for(const row of rows){
          check(row.id);
          if(kind!=="shared_catalog"&&row.record.user_id!==owner)throw Error("music_source_tenant_mismatch");
          const entry={kind,id:row.id,record:row.record};
          bytes+=Buffer.byteLength(JSON.stringify(entry));
          if(records.length>=maxRows||bytes>maxBytes)throw Error("music_import_capacity_exceeded");
          records.push(entry);
        }
        if(rows.length<chunk)break;
        after=rows.at(-1).id;
      }
    }
    return {records,sharedAvailable,bytes};
  });
}
export function planMusicImport({records,sharedAvailable,bytes}){
  const counts={history:0,curiosity:0,blocked:0,shared_catalog:0,settings:0};
  const terms=new Set(),known=new Map(),plays=[],legacy=[],invalid=[];
  const settings=records.find(row=>row.kind==="settings")?.record;
  for(const term of String(settings?.infomusic_excecoes??"").split(/[,;\r\n]+/)){const normalized=label(term);if(normalized)terms.add(normalized);}
  for(const entry of records){
    counts[entry.kind]++;
    if(entry.kind==="blocked"){const term=label(entry.record.termo);if(term)terms.add(term);}
  }
  for(const term of [...terms])if(term.length>500){invalid.push("blocked_term_limit");terms.delete(term);}
  // Match production lookup priority: shared catalog before station fallback;
  // preserve every original row and select the newest within each group.
  const sorted=records.filter(row=>row.kind==="shared_catalog"||row.kind==="curiosity").sort((a,b)=>
    Number(b.kind==="shared_catalog")-Number(a.kind==="shared_catalog")||
    String(b.record.created_at??"").localeCompare(String(a.record.created_at??""))||b.id.localeCompare(a.id));
  for(const {record} of sorted){
    const artist_key=label(record.artista),title_key=label(record.musica),curiosity=String(record.curiosidade??"");
    if(!artist_key||!title_key||!curiosity.trim())continue;
    if(curiosity.length>16000||artist_key.length>500||title_key.length>500){invalid.push("catalog_field_limit");continue;}
    const key=canonicalKey(artist_key,title_key);
    if(!known.has(key))known.set(key,{artist_key,title_key,curiosity});
  }
  const starts=new Set();
  let excludedHistory=0;
  for(const {kind,id,record} of records){
    if(kind!=="history")continue;
    if(!validTrack(record.artista,record.musica,[...terms])){excludedHistory++;continue;}
    const start=Number(record.playback_start_ms);
    if(record.playback_start_ms!=null){
      if(!startValid(start)||starts.has(start)){invalid.push("invalid_or_duplicate_playback_start");continue;}
      starts.add(start);plays.push({id,start_ms:start,artista:record.artista,musica:record.musica,duration_seconds:0});
    }else{
      const observed_ms=Date.parse(record.created_at);
      if(!startValid(observed_ms)){invalid.push("invalid_legacy_play_time");continue;}
      legacy.push({id,observed_ms,artista:record.artista,musica:record.musica});
    }
  }
  const digest=createHash("sha256").update(JSON.stringify({sharedAvailable,records})).digest("hex");
  return {digest,counts:{...counts,archiveRows:records.length,bytes,canonicalPlays:plays.length,legacyPlays:legacy.length,
    excludedHistory,knownCuriosities:known.size,blockedTerms:terms.size,invalid:invalid.length,sharedAvailable},
    terms:[...terms].map(term=>({term})),known:[...known.values()],plays,legacy,invalid};
}
async function batches(rows,write){for(let offset=0;offset<rows.length;offset+=chunk)await write(rows.slice(offset,offset+chunk));}
export async function importStationMusic({source,target,binding,apply=false,incremental=false}){
  const tenant=check(binding.tenantId),station=check(binding.stationId),owner=check(binding.ownerId);
  const input=await (source.readMusicSource??readMusicSource)(source,binding),plan=planMusicImport(input);
  if(!apply)return {...plan.counts,applied:false};
  // A play with a repeated or impossible time (or an oversized text) stays only in the archived source rows below:
  // one bad line of the history never stops the station's copy. The count goes in the import receipt.
  if(!input.sharedAvailable)throw Error("music_import_requires_review");
  const result=await target.begin(async tx=>{
    if(!(await tx`SELECT id FROM tenants WHERE id=${tenant} AND status='active' FOR UPDATE`).length)throw Error("target_tenant_unavailable");
    if(!(await tx`SELECT 1 FROM tenant_memberships WHERE tenant_id=${tenant} AND user_subject=${owner} AND role='owner'`).length)throw Error("target_owner_binding_missing");
    const [programBinding]=await tx`SELECT source_station_id,source_owner_id FROM housemix_station_imports WHERE tenant_id=${tenant}`;
    if(programBinding&&(programBinding.source_station_id!==station||programBinding.source_owner_id!==owner))throw Error("target_station_binding_mismatch");
    const [receipt]=await tx`SELECT source_station_id,source_owner_id,source_digest FROM housemix_music_imports WHERE tenant_id=${tenant}`;
    let sourceRows=input.records;
    if(receipt){
      if(receipt.source_station_id!==station||receipt.source_owner_id!==owner)throw Error("music_station_already_imported");
      if(!incremental){
        if(receipt.source_digest!==plan.digest)throw Error("music_station_already_imported");
        return {duplicate:true};
      }
      const key=row=>`${row.kind}:${row.id}`;
      const incoming=new Map(sourceRows.map(row=>[key(row),row]));
      for await(const pages of tx`SELECT id,kind,record FROM housemix_music_source_rows WHERE tenant_id=${tenant}`.cursor(chunk)){
        for(const archived of pages){
          const current=incoming.get(key(archived));
          if(!current||JSON.stringify(current.record)!==JSON.stringify(archived.record))throw Error("music_incremental_source_conflict");
          incoming.delete(key(archived));
        }
      }
      sourceRows=[...incoming.values()];
      if(!sourceRows.length)return {duplicate:true};
      // Incremental catalog and operator policy changes require reconciliation.
      // This mode appends history without changing an active rule or curiosity.
      if(sourceRows.some(row=>row.kind!=="history"))throw Error("music_incremental_requires_catalog_review");
    }else{
      const [existing]=await tx`SELECT EXISTS(SELECT 1 FROM housemix_local_music_state WHERE tenant_id=${tenant}) OR EXISTS(SELECT 1 FROM housemix_local_music_plays WHERE tenant_id=${tenant}) OR EXISTS(SELECT 1 FROM housemix_local_music_curiosities WHERE tenant_id=${tenant}) OR EXISTS(SELECT 1 FROM housemix_local_music_blocked WHERE tenant_id=${tenant}) OR EXISTS(SELECT 1 FROM housemix_local_music_events WHERE tenant_id=${tenant}) AS present`;
      if(existing.present)throw Error("target_music_already_populated");
      await tx`INSERT INTO housemix_music_imports (tenant_id,source_station_id,source_owner_id,source_digest,counts)
        VALUES (${tenant},${station},${owner},${plan.digest},${tx.json(plan.counts)})`;
    }
    await batches(sourceRows,rows=>tx`INSERT INTO housemix_music_source_rows (tenant_id,kind,id,record)
      SELECT ${tenant},kind,id,record FROM jsonb_to_recordset(${tx.json(rows)}) AS x(kind text,id uuid,record jsonb)`);
    if(!receipt)await batches(plan.terms,rows=>tx`INSERT INTO housemix_local_music_blocked (tenant_id,term)
      SELECT ${tenant},term FROM jsonb_to_recordset(${tx.json(rows)}) AS x(term text)`);
    if(!receipt)await batches(plan.known,rows=>tx`INSERT INTO housemix_local_music_curiosities (tenant_id,artist_key,title_key,curiosity)
      SELECT ${tenant},artist_key,title_key,curiosity FROM jsonb_to_recordset(${tx.json(rows)}) AS x(artist_key text,title_key text,curiosity text)`);
    const newIds=new Set(sourceRows.filter(row=>row.kind==="history").map(row=>row.id));
    const [blocked]=receipt?await tx`SELECT coalesce(array_agg(term) FILTER (WHERE active), ARRAY[]::text[]) AS terms
      FROM housemix_local_music_blocked WHERE tenant_id=${tenant}`:[{terms:[]}];
    const isNew=row=>newIds.has(row.id)&&validTrack(row.artista,row.musica,blocked.terms);
    await batches(plan.plays.filter(isNew),rows=>tx`INSERT INTO housemix_local_music_plays (tenant_id,id,start_ms,artista,musica,duration_seconds)
      SELECT ${tenant},id,start_ms,artista,musica,duration_seconds FROM jsonb_to_recordset(${tx.json(rows)}) AS x(id uuid,start_ms bigint,artista text,musica text,duration_seconds integer)`);
    await batches(plan.legacy.filter(isNew),rows=>tx`INSERT INTO housemix_local_music_legacy_plays (tenant_id,id,observed_ms,artista,musica)
      SELECT ${tenant},id,observed_ms,artista,musica FROM jsonb_to_recordset(${tx.json(rows)}) AS x(id uuid,observed_ms bigint,artista text,musica text)`);
    const [verified]=await tx`SELECT count(*)::int AS total FROM housemix_music_source_rows WHERE tenant_id=${tenant}`;
    if(verified.total!==input.records.length)throw Error("music_import_archive_mismatch");
    return {duplicate:false,addedSourceRows:sourceRows.length};
  });
  return {...plan.counts,...result,applied:!result.duplicate};
}
function localUrl(value,pattern){
  const url=new URL(value);
  if(!["postgres:","postgresql:"].includes(url.protocol)||!/^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(url.hostname)||!pattern.test(url.pathname)||url.search||url.hash)throw Error("invalid_local_database_endpoint");
  return url;
}
async function cli(){
  const mode=process.argv[2]??"--preview";
  if(process.argv.length>3||!["--preview","--apply","--incremental"].includes(mode))throw Error("invalid_import_mode");
  const sourceUrl=localUrl(process.env.HOUSEMIX_IMPORT_SOURCE_URL,/^\/nexohub_restaurado_\d{8}$/);
  const targetUrl=mode!=="--preview"?localUrl(process.env.HOUSEMIX_IMPORT_TARGET_URL,/^\/housemix_(?:local|test)$/):null;
  if(targetUrl&&sourceUrl.hostname===targetUrl.hostname&&sourceUrl.port===targetUrl.port)throw Error("import_requires_separate_clusters");
  const source=postgres(sourceUrl.href,{max:1,connect_timeout:5}),target=targetUrl?postgres(targetUrl.href,{max:1,connect_timeout:5}):null;
  try{console.log(JSON.stringify(await importStationMusic({source,target,apply:mode!=="--preview",incremental:mode==="--incremental",binding:{
    tenantId:process.env.HOUSEMIX_IMPORT_TENANT_ID,stationId:process.env.HOUSEMIX_IMPORT_STATION_ID,ownerId:process.env.HOUSEMIX_IMPORT_OWNER_ID}})));}
  finally{await Promise.all([source.end({timeout:5}),target?.end({timeout:5})]);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)cli().catch(error=>{console.error(/^[a-z][a-z0-9_]+$/.test(error.message)?error.message:"station_music_import_failed");process.exitCode=1;});
