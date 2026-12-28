import { randomBytes } from "node:crypto";
import { stationComputer } from "./station-writers.mjs";
import {label,validTrack} from "./music-state.mjs";
import {baseKey,matchKey} from "./music-match.mjs";
import {blockedImages,CURIOSITY_MS,hideBlockedOnAir,publishMusicState,rememberText,textKeys} from "./music-texts.mjs";
import {localCommercialHash} from "./commercial-data.mjs";
import {blockRules,registerMusicCleaning} from "./music-cleaning.mjs";
const importKey=(a,t)=>JSON.stringify([a,t].map(value=>label(value).normalize("NFD").replace(/\p{M}/gu,"")));
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function page(query){
  const offset=String(query.offset??"0"),limit=String(query.limit??"100");
  if(!/^\d{1,7}$/.test(offset)||!/^\d{1,3}$/.test(limit)||Number(limit)<1||Number(limit)>100)return null;
  return {offset:Number(offset),limit:Number(limit)};
}
export function validateCatalogEdit(value){
  const {operation_id,artista,musica,curiosidade,expected_version}=value??{};
  if(typeof operation_id!=="string"||!uuid.test(operation_id)||typeof artista!=="string"||typeof musica!=="string"||
     typeof curiosidade!=="string"||!curiosidade.trim()||curiosidade.length>16000||artista.length>500||musica.length>500||
     !label(artista)||!label(musica)||!Number.isInteger(expected_version)||expected_version<0||expected_version>=2147483647)return null;
  return {operation_id,artist_key:label(artista),title_key:label(musica),curiosity:curiosidade.trim(),expected_version};
}
export function registerMusicCatalog(app,db,authenticateDevice,resolveSession,wake){
  function route(method,path,handler){
    app[method](path,authenticateDevice,async(req,res)=>{
      res.set("Cache-Control","no-store");
      try{const account=await resolveSession(req);
        if(!account)return res.status(401).json({error:"invalid_local_session"});
        await handler(req,res,req.device.tenant_id,account);
      }catch{if(!res.headersSent&&!res.destroyed)res.status(503).json({error:"local_music_catalog_unavailable"});}
    });
  }
  registerMusicCleaning(route,db,resolveSession,{afterChange:async(tenant,device)=>{if(await hideBlockedOnAir(db,tenant,device))wake(tenant);}});
  route("get","/v1/music/curiosities",async(req,res,tenant)=>{
    const p=page(req.query);if(!p)return res.status(400).json({error:"invalid_music_page"});
    const result=await db.begin("isolation level repeatable read read only",async tx=>{
      const [total]=await tx`SELECT count(*)::int AS total FROM housemix_local_music_curiosities WHERE tenant_id=${tenant}`;
      const rows=await tx`SELECT artist_key AS artista,title_key AS musica,curiosity AS curiosidade,version,
        (SELECT max(e.created_at) FROM housemix_local_music_catalog_edits e WHERE e.tenant_id=c.tenant_id AND e.artist_key=c.artist_key AND e.title_key=c.title_key) AS salva
        FROM housemix_local_music_curiosities c WHERE tenant_id=${tenant}
        ORDER BY artist_key,title_key OFFSET ${p.offset} LIMIT ${p.limit}`;
      return {total:total.total,rows};
    });
    res.json({...result,...p});
  });
  route("get","/v1/music/missing-curiosities",async(req,res,tenant)=>{
    const p=page(req.query);if(!p)return res.status(400).json({error:"invalid_music_page"});
    // Include all plays and original station pending records, not merely the 50
    // recent tracks. Normalize in PostgreSQL and exclude known/blocked tracks.
    const [result]=await db`
      WITH sources AS (
        SELECT artista,musica,to_timestamp(start_ms/1000.0) AS observed FROM housemix_local_music_plays WHERE tenant_id=${tenant}
        UNION ALL SELECT artista,musica,to_timestamp(observed_ms/1000.0) FROM housemix_local_music_legacy_plays WHERE tenant_id=${tenant}
        UNION ALL SELECT record->>'artista',record->>'musica',(record->>'created_at')::timestamptz
          FROM housemix_music_source_rows WHERE tenant_id=${tenant} AND kind='curiosity'
      ), normalized AS (
        SELECT artista,musica,observed,
          lower(btrim(regexp_replace(normalize(coalesce(artista,''),NFC),'[[:space:]]+',' ','g'))) AS a,
          lower(btrim(regexp_replace(normalize(coalesce(musica,''),NFC),'[[:space:]]+',' ','g'))) AS t FROM sources
      ), missing AS (
        SELECT DISTINCT ON(a,t) artista,musica,observed,a,t FROM normalized n
        WHERE a NOT IN ('','desconhecido','standby musical','stopped','break','intervalo','commercial break','intervalo comercial')
          AND t NOT IN ('','sem título','sem titulo','aguardando leitura...','sem reprodução','sem reproducao','standby musical','stopped','break','intervalo','commercial break','intervalo comercial')
          AND NOT EXISTS(SELECT 1 FROM housemix_local_music_curiosities c WHERE c.tenant_id=${tenant} AND c.artist_key=n.a AND c.title_key=n.t)
        ORDER BY a,t,observed DESC NULLS LAST,artista,musica
      )
      SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('artista',artista,'musica',musica,'ultima',observed) ORDER BY observed DESC NULLS LAST,a,t) FROM missing),'[]'::jsonb) AS rows
    `;
    // The same song written in another way counts once, and is not missing when any spelling has a text.
    const known=await textKeys(db,tenant),rules=await blockRules(db,tenant),seen=new Set(),rows=[];
    for(const row of result.rows){
      if(!validTrack(row.artista,row.musica,rules))continue;
      const key=matchKey(row.artista,row.musica)||label(row.artista)+"|"+label(row.musica);
      if(seen.has(key)||known.has(key)||known.has(baseKey(key)))continue;
      seen.add(key);rows.push(row);
    }
    res.json({total:rows.length,rows:rows.slice(p.offset,p.offset+p.limit),...p});
  });
  route("get","/v1/music/blocked",async(req,res,tenant)=>{
    const p=page(req.query);if(!p)return res.status(400).json({error:"invalid_music_page"});
    const result=await db.begin("isolation level repeatable read read only",async tx=>{
      const [total]=await tx`SELECT count(*)::int AS total FROM housemix_local_music_blocked WHERE tenant_id=${tenant}`;
      const [defaults]=await tx`SELECT default_cover AS cover,default_artist AS artist FROM housemix_local_music_master WHERE tenant_id=${tenant}`;
      const rows=await tx`SELECT term,active,version,cover_url AS cover,artist_url AS artist FROM housemix_local_music_blocked WHERE tenant_id=${tenant}
        ORDER BY active DESC,term OFFSET ${p.offset} LIMIT ${p.limit}`;
      return {total:total.total,rows,defaults:{cover:defaults?.cover??null,artist:defaults?.artist??null}};
    });
    res.json({...result,...p});
  });
  route("put","/v1/music/blocked",async(req,res,tenant)=>{
    const {operation_id,term:raw,active,expected_version}=req.body??{};
    const term=typeof raw==="string"?label(raw):"";
    if(typeof operation_id!=="string"||!uuid.test(operation_id)||!term||term.length>500||typeof active!=="boolean"||
       !Number.isInteger(expected_version)||expected_version<0||expected_version>=2147483647||(!active&&expected_version===0))
      return res.status(400).json({error:"invalid_blocked_edit"});
    if(!stationComputer(req.device))return res.status(403).json({error:"music_primary_required"});
    const result=await db.begin(async tx=>{
      const [station]=await tx`SELECT id FROM tenants WHERE id=${tenant} AND status='active' FOR UPDATE`;
      const [primary]=await tx`SELECT id FROM local_devices WHERE tenant_id=${tenant} AND status='active' AND device_role='primary_server' ORDER BY created_at,id LIMIT 1 FOR SHARE`;
      const account=await resolveSession(req,tx);
      if(!station||!primary||(req.device.device_role==="primary_server"&&primary.id!==req.device.id)||!account||!["owner","admin","operator"].includes(account.role))return {status:403,error:"music_primary_required"};
      const [prior]=await tx`SELECT device_id,operator_subject,term,expected_version,active,result_version FROM housemix_local_music_blocked_edits
        WHERE tenant_id=${tenant} AND operation_id=${operation_id}`;
      if(prior){
        if(prior.device_id!==req.device.id||prior.operator_subject!==account.user_subject||prior.term!==term||
           prior.expected_version!==expected_version||prior.active!==active)return {status:409,error:"idempotency_conflict"};
        return {status:200,version:prior.result_version,duplicate:true};
      }
      const [before]=await tx`SELECT active,version FROM housemix_local_music_blocked WHERE tenant_id=${tenant} AND term=${term}`;
      if((before?.version??0)!==expected_version)return {status:409,error:"blocked_version_conflict",version:before?.version??0};
      const version=expected_version+1;
      await tx`INSERT INTO housemix_local_music_blocked(tenant_id,term,active,version) VALUES(${tenant},${term},${active},${version})
        ON CONFLICT(tenant_id,term) DO UPDATE SET active=excluded.active,version=excluded.version`;
      await tx`INSERT INTO housemix_local_music_blocked_edits(tenant_id,operation_id,device_id,operator_subject,term,expected_version,previous_active,active,result_version)
        VALUES(${tenant},${operation_id},${req.device.id},${account.user_subject},${term},${expected_version},${before?.active??null},${active},${version})`;
      const [current]=await tx`SELECT sequence::text,data FROM housemix_local_music_state WHERE tenant_id=${tenant}`;
      let live=false;
      if(active&&current?.data?.playable&&!validTrack(current.data.artista,current.data.musica,[term])){
        const state={...current.data,playable:false,artista:"",musica:"",cover:"",duration_seconds:0,curiosity:"",curiosity_expires_ms:null};
        const images=await blockedImages(tx,tenant,current.data.artista,current.data.musica);
        if(images&&(images.cover||images.artist))state.blocked_images={cover:images.cover,artist:images.artist};
        const sequence=(BigInt(current.sequence)+1n).toString();
        await tx`INSERT INTO housemix_local_music_events(tenant_id,sequence,device_id,operation_id,request,data)
          VALUES(${tenant},${sequence},${req.device.id},gen_random_uuid(),${tx.json({blocked_operation_id:operation_id})},${tx.json({state,play:null})})`;
        await tx`UPDATE housemix_local_music_state SET sequence=${sequence},data=${tx.json(state)} WHERE tenant_id=${tenant}`;
        live=true;
      }
      return {status:201,version,duplicate:false,live};
    });
    if(result.live)wake(tenant);
    const {status,...body}=result;res.status(status).json(body);
  });
  // "Enviar agora": this text goes with the song on air until it ends.
  route("put","/v1/music/curiosity-now",async(req,res,tenant)=>{
    const text=typeof req.body?.curiosidade==="string"?req.body.curiosidade.trim():"";
    if(!text||text.length>16000)return res.status(400).json({error:"invalid_curiosity"});
    if(!stationComputer(req.device))return res.status(403).json({error:"music_primary_required"});
    const result=await db.begin(async tx=>{
      const [station]=await tx`SELECT id FROM tenants WHERE id=${tenant} AND status='active' FOR UPDATE`;
      const account=await resolveSession(req,tx);
      if(!station||!account||!["owner","admin","operator"].includes(account.role))return {status:403,error:"music_primary_required"};
      const [current]=await tx`SELECT data FROM housemix_local_music_state WHERE tenant_id=${tenant}`;
      if(!current?.data?.playable)return {status:409,error:"no_song_on_air"};
      await publishMusicState(tx,tenant,req.device.id,{curiosity_now:true},{...current.data,curiosity:text,curiosity_expires_ms:Date.now()+CURIOSITY_MS});
      return {status:200};
    });
    if(result.status===200)wake(tenant);
    const {status,...body}=result;res.status(status).json({ok:status===200,...body});
  });
  // Cover and artist of a blocked song, or the station's default images (term null). null removes, absent keeps.
  route("put","/v1/music/blocked-images",async(req,res,tenant)=>{
    const {term:raw=null,song=null,...images}=req.body??{},term=raw===null?null:typeof raw==="string"?label(raw):"";
    // A song blocked by the robot has its own images too: it is found by artist and title, not by a word.
    const named=song&&typeof song.artist_key==="string"&&typeof song.title_key==="string"&&song.artist_key&&song.title_key&&song.artist_key.length<=500&&song.title_key.length<=500?{a:label(song.artist_key),t:label(song.title_key)}:null;
    if(song&&(!named||term!==null))return res.status(400).json({error:"invalid_blocked_images"});
    const fields=Object.keys(images);
    if(term===""||!fields.length||fields.some(k=>!["cover","artist"].includes(k)||(images[k]!==null&&!localCommercialHash(images[k]))))
      return res.status(400).json({error:"invalid_blocked_images"});
    if(!stationComputer(req.device))return res.status(403).json({error:"music_primary_required"});
    const result=await db.begin(async tx=>{
      const [station]=await tx`SELECT id FROM tenants WHERE id=${tenant} AND status='active' FOR UPDATE`;
      const account=await resolveSession(req,tx);
      if(!station||!account||!["owner","admin","operator"].includes(account.role))return {status:403,error:"music_primary_required"};
      for(const value of Object.values(images))if(value&&!(await tx`SELECT 1 FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=${localCommercialHash(value)}`).length)return {status:409,error:"commercial_media_missing"};
      if(named){
        const [row]=await tx`SELECT 1 FROM housemix_music_cleaning WHERE tenant_id=${tenant} AND artist_key=${named.a} AND title_key=${named.t} AND verdict='bloqueada' FOR UPDATE`;
        if(!row)return {status:404,error:"blocked_term_not_found"};
        if("cover" in images)await tx`UPDATE housemix_music_cleaning SET cover_url=${images.cover} WHERE tenant_id=${tenant} AND artist_key=${named.a} AND title_key=${named.t}`;
        if("artist" in images)await tx`UPDATE housemix_music_cleaning SET artist_url=${images.artist} WHERE tenant_id=${tenant} AND artist_key=${named.a} AND title_key=${named.t}`;
      }else if(term===null){
        await tx`INSERT INTO housemix_local_music_master(tenant_id,secret) VALUES(${tenant},${randomBytes(32).toString("base64url")}) ON CONFLICT DO NOTHING`;
        if("cover" in images)await tx`UPDATE housemix_local_music_master SET default_cover=${images.cover} WHERE tenant_id=${tenant}`;
        if("artist" in images)await tx`UPDATE housemix_local_music_master SET default_artist=${images.artist} WHERE tenant_id=${tenant}`;
      }else{
        const [row]=await tx`SELECT 1 FROM housemix_local_music_blocked WHERE tenant_id=${tenant} AND term=${term} AND active FOR UPDATE`;
        if(!row)return {status:404,error:"blocked_term_not_found"};
        if("cover" in images)await tx`UPDATE housemix_local_music_blocked SET cover_url=${images.cover} WHERE tenant_id=${tenant} AND term=${term}`;
        if("artist" in images)await tx`UPDATE housemix_local_music_blocked SET artist_url=${images.artist} WHERE tenant_id=${tenant} AND term=${term}`;
      }
      // A blocked song on air shows the new image right away. Its real name comes from the capture, never from the state.
      const [current]=await tx`SELECT data FROM housemix_local_music_state WHERE tenant_id=${tenant}`;
      const state=current?.data;
      if(!state||state.playable||state.public_break)return {status:200};
      const [heard]=await tx`SELECT request FROM housemix_local_music_events WHERE tenant_id=${tenant} AND request->>'start_ms'=${String(state.start_ms)} ORDER BY sequence DESC LIMIT 1`;
      const now=heard?await blockedImages(tx,tenant,heard.request.artista,heard.request.musica):null;
      if(!now||(now.cover===(state.blocked_images?.cover??"")&&now.artist===(state.blocked_images?.artist??"")))return {status:200};
      const {blocked_images:_old,...rest}=state;
      await publishMusicState(tx,tenant,req.device.id,{blocked_images:true},now.cover||now.artist?{...rest,blocked_images:{cover:now.cover,artist:now.artist}}:rest);
      return {status:200,live:true};
    });
    if(result.live)wake(tenant);
    const {status,...body}=result;res.status(status).json({ok:status===200,...body});
  });
  route("post","/v1/music/curiosities/import",async(req,res,tenant)=>{
    const rows=req.body?.rows;
    if(!Array.isArray(rows)||!rows.length||rows.length>20)return res.status(400).json({error:"invalid_catalog_batch"});
    const edits=rows.map(value=>validateCatalogEdit({...value,expected_version:0}));
    if(edits.some(e=>!e)||new Set(edits.map(e=>e.operation_id)).size!==edits.length)return res.status(400).json({error:"invalid_catalog_batch"});
    if(!stationComputer(req.device))return res.status(403).json({error:"music_primary_required"});
    const result=await db.begin(async tx=>{
      const [station]=await tx`SELECT id FROM tenants WHERE id=${tenant} AND status='active' FOR UPDATE`;
      const [primary]=await tx`SELECT id FROM local_devices WHERE tenant_id=${tenant} AND status='active' AND device_role='primary_server' ORDER BY created_at,id LIMIT 1 FOR SHARE`;
      const account=await resolveSession(req,tx);
      if(!station||!primary||(req.device.device_role==="primary_server"&&primary.id!==req.device.id)||!account||!["owner","admin","operator"].includes(account.role))return {status:403,error:"music_primary_required"};
      const terms=await blockRules(tx,tenant);
      const known=new Set((await tx`SELECT artist_key,title_key FROM housemix_local_music_curiosities WHERE tenant_id=${tenant}`).map(row=>importKey(row.artist_key,row.title_key)));
      const receipts=[];
      for(const edit of edits){
        const [prior]=await tx`SELECT device_id,operator_subject,artist_key,title_key,expected_version,new_text,result_version
          FROM housemix_local_music_catalog_edits WHERE tenant_id=${tenant} AND operation_id=${edit.operation_id}`;
        if(prior&&(prior.device_id!==req.device.id||prior.operator_subject!==account.user_subject||prior.artist_key!==edit.artist_key||
           prior.title_key!==edit.title_key||prior.expected_version!==0||prior.new_text!==edit.curiosity))return {status:409,error:"idempotency_conflict"};
        receipts.push(prior);
      }
      let inserted=0,existing=0,blocked=0;
      const confirmed=[];
      for(let i=0;i<edits.length;i++){
        const edit=edits[i],key=importKey(edit.artist_key,edit.title_key);
        if(receipts[i]){inserted++;confirmed.push({operation_id:edit.operation_id,status:"inserted"});continue;}
        if(!validTrack(edit.artist_key,edit.title_key,terms)){blocked++;confirmed.push({operation_id:edit.operation_id,status:"blocked"});continue;}
        if(known.has(key)){existing++;confirmed.push({operation_id:edit.operation_id,status:"existing"});continue;}
        await tx`INSERT INTO housemix_local_music_curiosities(tenant_id,artist_key,title_key,curiosity,version)
          VALUES(${tenant},${edit.artist_key},${edit.title_key},${edit.curiosity},1)`;
        await tx`INSERT INTO housemix_local_music_catalog_edits(tenant_id,operation_id,device_id,operator_subject,artist_key,title_key,expected_version,previous_text,new_text,result_version)
          VALUES(${tenant},${edit.operation_id},${req.device.id},${account.user_subject},${edit.artist_key},${edit.title_key},0,NULL,${edit.curiosity},1)`;
        await rememberText(tx,tenant,edit.artist_key,edit.title_key,edit.curiosity);
        known.add(key);inserted++;confirmed.push({operation_id:edit.operation_id,status:"inserted"});
      }
      return {status:200,inserted,existing,blocked,confirmed};
    });
    const {status,...body}=result;res.status(status).json(body);
  });
  route("put","/v1/music/curiosities",async(req,res,tenant)=>{
    const edit=validateCatalogEdit(req.body);if(!edit)return res.status(400).json({error:"invalid_catalog_edit"});
    if(!stationComputer(req.device))return res.status(403).json({error:"music_primary_required"});
    const result=await db.begin(async tx=>{
      const [station]=await tx`SELECT id FROM tenants WHERE id=${tenant} AND status='active' FOR UPDATE`;
      const [primary]=await tx`SELECT id FROM local_devices WHERE tenant_id=${tenant} AND status='active' AND device_role='primary_server' ORDER BY created_at,id LIMIT 1 FOR SHARE`;
      const account=await resolveSession(req,tx);
      if(!station||!primary||(req.device.device_role==="primary_server"&&primary.id!==req.device.id)||!account||!["owner","admin","operator"].includes(account.role))return {status:403,error:"music_primary_required"};
      const [prior]=await tx`SELECT device_id,operator_subject,artist_key,title_key,expected_version,new_text,result_version
        FROM housemix_local_music_catalog_edits WHERE tenant_id=${tenant} AND operation_id=${edit.operation_id}`;
      if(prior){
        if(prior.device_id!==req.device.id||prior.operator_subject!==account.user_subject||prior.artist_key!==edit.artist_key||
           prior.title_key!==edit.title_key||prior.expected_version!==edit.expected_version||prior.new_text!==edit.curiosity)return {status:409,error:"idempotency_conflict"};
        return {status:200,version:prior.result_version,duplicate:true};
      }
      const terms=await blockRules(tx,tenant);
      if(!validTrack(edit.artist_key,edit.title_key,terms))return {status:409,error:"blocked_music_catalog_edit"};
      const [before]=await tx`SELECT version,curiosity FROM housemix_local_music_curiosities WHERE tenant_id=${tenant} AND artist_key=${edit.artist_key} AND title_key=${edit.title_key}`;
      if((before?.version??0)!==edit.expected_version)return {status:409,error:"catalog_version_conflict",version:before?.version??0};
      const version=edit.expected_version+1;
      await tx`INSERT INTO housemix_local_music_curiosities (tenant_id,artist_key,title_key,curiosity,version)
        VALUES (${tenant},${edit.artist_key},${edit.title_key},${edit.curiosity},${version})
        ON CONFLICT (tenant_id,artist_key,title_key) DO UPDATE SET curiosity=excluded.curiosity,version=excluded.version`;
      await tx`INSERT INTO housemix_local_music_catalog_edits (tenant_id,operation_id,device_id,operator_subject,artist_key,title_key,expected_version,previous_text,new_text,result_version)
        VALUES (${tenant},${edit.operation_id},${req.device.id},${account.user_subject},${edit.artist_key},${edit.title_key},${edit.expected_version},${before?.curiosity??null},${edit.curiosity},${version})`;
      await rememberText(tx,tenant,edit.artist_key,edit.title_key,edit.curiosity);
      // If this is still the on-air track, publish its new curiosity in the
      // same transaction. No unrelated song can receive this text.
      const [current]=await tx`SELECT sequence::text,data FROM housemix_local_music_state WHERE tenant_id=${tenant}`;
      let live=false;
      if(current?.data?.playable&&label(current.data.artista)===edit.artist_key&&label(current.data.musica)===edit.title_key){
        const state={...current.data,curiosity:edit.curiosity,curiosity_expires_ms:Date.now()+CURIOSITY_MS};
        const sequence=(BigInt(current.sequence)+1n).toString();
        // Keep operation namespaces independent; the journal ID is generated
        // by PostgreSQL and the catalog receipt handles retries.
        await tx`INSERT INTO housemix_local_music_events (tenant_id,sequence,device_id,operation_id,request,data)
          VALUES (${tenant},${sequence},${req.device.id},gen_random_uuid(),${tx.json({catalog_operation_id:edit.operation_id})},${tx.json({state,play:null})})`;
        await tx`UPDATE housemix_local_music_state SET sequence=${sequence},data=${tx.json(state)} WHERE tenant_id=${tenant}`;
        live=true;
      }
      return {status:201,version,duplicate:false,live};
    });
    if(result.live)wake(tenant);
    const {status,...body}=result;res.status(status).json(body);
  });
}
