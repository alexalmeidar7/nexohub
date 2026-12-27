import {randomUUID} from 'node:crypto';
import {adsCategoriesId, promoScreenId, broadcastId, stationProfileRows, stationSettingsRows, commercialDomains, operationsDomains, vmixDomains, sorteioDomains, listenerRow, audienceDomains, channelDomains, audienceWindowMonths, vmixVolatileFields, commercialDigest, commercialDisplay, commercialMediaFields, localCommercialHash, commercialUuid, campaignMediaReferences, campaignMediaHashes} from '../commercial-data.mjs';
import {appendCommercialRevision} from '../commercial-routes.mjs';

export async function readCommercialSource(tx, owner) {
  const result={};
  let totalBytes=0;
  const [agendaParticipants]=await tx`SELECT to_regclass('public.agenda_participantes') IS NOT NULL AS present`;
  const [pollVotes]=await tx`SELECT coalesce(has_table_privilege(to_regclass('public.player_poll_votes'),'SELECT'),false) AS present`;
  const [battleVotes]=await tx`SELECT coalesce(
    has_schema_privilege(to_regnamespace('nexo_tv_private'),'USAGE')
    AND has_table_privilege(to_regclass('nexo_tv_private.battle_votes_v24'),'SELECT'),false) AS present`;
  const [sceneTvs]=await tx`SELECT to_regclass('public.cenario_estudio_tvs') IS NOT NULL AS present`;
  for(const [domain,table] of Object.entries({...commercialDomains,...operationsDomains,...vmixDomains,...sorteioDomains,...audienceDomains,...channelDomains,ouvintes:"ouvintes","poll-history":"enquetes_agendadas","battle-history":"batalhas_agendadas","quiz-history":"quiz_agendados",teleprompters:"teleprompters",'studio-images':'cenario_estudio_grupos','studio-web':'cenario_estudio_web','blitz-history':'blitz_promocionais_historico'})) {
    const [present]=await tx`SELECT to_regclass(${`public.${table}`}) IS NOT NULL AS present`;
    if(!present.present)continue;
    const records=[];let after=null;
    for(;;) {
      const participantData=domain==='agenda'&&agendaParticipants.present?tx`|| jsonb_build_object('participantes',coalesce((
        SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.agenda_participantes p WHERE p.evento_id=t.id AND p.user_id=${owner}
      ),'[]'::jsonb))`:domain==='studio-images'&&sceneTvs.present?tx`|| jsonb_build_object('tvs',coalesce((
        SELECT jsonb_agg(to_jsonb(tv) ORDER BY tv.posicao,tv.id) FROM public.cenario_estudio_tvs tv
        WHERE tv.grupo_id=t.id AND tv.user_id=${owner}
      ),'[]'::jsonb))`:domain==='poll-history'&&pollVotes.present?tx`|| jsonb_build_object('_historyCounts',(
        SELECT jsonb_build_array(count(*) FILTER(WHERE v.answer_index=0),count(*) FILTER(WHERE v.answer_index=1),
          count(*) FILTER(WHERE v.answer_index=2),count(*) FILTER(WHERE v.answer_index=3))
        FROM public.player_poll_votes v WHERE v.poll_id=t.id AND v.radio_user_id=${owner}
      ))`:domain==='battle-history'&&battleVotes.present?tx`|| jsonb_build_object('_historyCounts',(
        SELECT jsonb_build_array(count(DISTINCT v.voter_id) FILTER(WHERE v.choice=1),
          count(DISTINCT v.voter_id) FILTER(WHERE v.choice=2))
        FROM nexo_tv_private.battle_votes_v24 v WHERE v.battle_id=t.id
      ))`:tx``;
      const rows=await tx`SELECT id,to_jsonb(t) ${participantData} AS record FROM public.${tx(table)} t WHERE user_id=${owner}
        AND (${after}::uuid IS NULL OR id>${after}::uuid) ${domain==='audience-history'?tx`AND t.created_at>=now()-make_interval(months=>${audienceWindowMonths})`:tx``} ORDER BY id LIMIT 100`;
      for(const {id,record:full} of rows){
        if(!commercialUuid(id)||full.id!==id||full.user_id!==owner)throw Error('commercial_source_owner_mismatch');
        const record=domain==='ouvintes'?listenerRow(full):full;
        totalBytes+=Buffer.byteLength(JSON.stringify(record));
        if(records.length>=(domain==='ouvintes'||domain==='audience-history'?20000:5000)||totalBytes>128*1024*1024)throw Error('commercial_import_capacity_exceeded');
        records.push(record);
      }
      if(rows.length<100)break;
      after=rows.at(-1).id;
    }
    result[domain]=records;
  }
  const [settings] = await tx`SELECT to_regclass('public.user_settings') IS NOT NULL AS present`;
  if (settings.present) {
    const [row] = await tx`SELECT dashboard_items->'smart_break_categories_v1' AS categories, to_jsonb(s)->'cenario_config'->'tela_promo_bg' AS promo, to_jsonb(s)->'cenario_config'->'broadcast' AS broadcast, to_jsonb(s) AS record FROM public.user_settings s WHERE user_id=${owner}`;
    result['ads-categories'] = Array.isArray(row?.categories) ? [{id:adsCategoriesId,user_id:owner,categories:row.categories}] : [];
    result['promo-screen'] = row?.promo && typeof row.promo==='object' && !Array.isArray(row.promo)
      ? [{...row.promo,id:promoScreenId,user_id:owner}] : [];
    result.broadcast = row?.broadcast && typeof row.broadcast==='object' && !Array.isArray(row.broadcast)
      ? [{...row.broadcast,id:broadcastId,user_id:owner}] : [];
    result['station-settings'] = stationSettingsRows(row?.record, owner);
  } else if (result.campaigns) result['ads-categories'] = [];
  const [company] = await tx`SELECT to_regclass('public.empresa_config') IS NOT NULL AS present`;
  if (company.present) {
    const [row] = await tx`SELECT to_jsonb(e) AS record FROM public.empresa_config e WHERE user_id=${owner} ORDER BY id LIMIT 1`;
    result['station-profile'] = stationProfileRows(row?.record, owner);
  }
  return result;
}

export async function readAdsReportSource(tx, owner) {
  const [source] = await tx`SELECT to_regclass('public.player_ads_events') IS NOT NULL AS present`;
  if (!source.present) return null;
  const rows = await tx`SELECT e.id,to_jsonb(e) AS record FROM public.player_ads_events e
    JOIN public.player_ads_campaigns c ON c.id=e.campaign_id WHERE c.user_id=${owner} ORDER BY e.id LIMIT 100001`;
  if (rows.length>100000) throw Error('ads_report_import_capacity');
  return rows.map(row => row.record);
}

export async function importAdsReportRows(tx,tenant,records) {
  let inserted = 0;
  for (let offset=0; offset<records.length; offset+=500) {
    const batch=records.slice(offset,offset+500);
    const rows=await tx`INSERT INTO housemix_ads_report_events (tenant_id,id,campaign_id,event_type,source_record)
      SELECT ${tenant},(r->>'id')::uuid,(r->>'campaign_id')::uuid,r->>'event_type',r
      FROM jsonb_array_elements(${tx.json(batch)}) AS items(r)
      ON CONFLICT (tenant_id,id) DO NOTHING RETURNING id`;
    inserted+=rows.length;
    const [verified]=await tx`SELECT count(*)::int AS total FROM jsonb_array_elements(${tx.json(batch)}) AS items(r)
      JOIN housemix_ads_report_events e ON e.tenant_id=${tenant} AND e.id=(r->>'id')::uuid AND e.source_record=r
      JOIN housemix_commercial_records c ON c.tenant_id=e.tenant_id AND c.domain='campaigns' AND c.id=e.campaign_id`;
    if (verified.total!==batch.length) throw Error('ads_report_import_integrity_failure');
  }
  const receipt=await tx`INSERT INTO housemix_ads_report_sources (tenant_id) VALUES (${tenant}) ON CONFLICT DO NOTHING RETURNING tenant_id`;
  if (inserted && !receipt.length) await tx`UPDATE housemix_ads_report_sources SET imported_at=now() WHERE tenant_id=${tenant}`;
  return {inserted,initialized:receipt.length===1};
}

// Backfill only unresolved links in records whose source digest still matches.
// The original source is archived even when a local edit prevents application.
export async function importCommercialRows(tx,{tenant,owner,device,source,projected}) {
  const result={imported:0,conflicts:0,mediaBackfills:0,domains:0};
  for(const [domain,records] of Object.entries(source)){
    const displays=projected[domain]??[];
    if(displays.length!==records.length)throw Error('commercial_projection_mismatch');
    const [previousReceipt]=await tx`SELECT source_digest FROM housemix_commercial_imports WHERE tenant_id=${tenant} AND domain=${domain}`;
    const digest=commercialDigest(records);
    const currentRows=await tx`SELECT id,version,inactive,data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain=${domain}`;
    const currentById=new Map(currentRows.map(r=>[r.id,r]));
    const archive=await tx`SELECT id,digest,applied_version FROM housemix_commercial_sources WHERE tenant_id=${tenant} AND domain=${domain}`;
    const archived=new Map(archive.map(r=>[`${r.id}:${r.digest}`,r]));
    for(const [index,record] of records.entries()){
      const id=record.id;
      const recordDigest=commercialDigest(record);
      const seen=archived.get(`${id}:${recordDigest}`);
      const current=currentById.get(id);
      const activityImages=domain==="battle-history"?["artista1_imagem","artista2_imagem"]:domain==="quiz-history"?["imagem_resposta"]:[];
      const activityProjection={...record};
      if(domain==="vmix-connections")for(const field of vmixVolatileFields)delete activityProjection[field];
      for(const field of activityImages){
        const image=displays[index][field];
        if(!localCommercialHash(image))continue;
        activityProjection[field]=image;
      }
      for(const [field,value] of Object.entries(displays[index]))
        if(value!==record[field]&&/data:image\//i.test(JSON.stringify(record[field]??null)))activityProjection[field]=value;
      let data;
      try{data=commercialDisplay(activityProjection,displays[index]);}
      catch(error){
        // Says which kind of record and field is too large (never its content).
        const [field,size]=Object.entries(activityProjection).map(([key,value])=>[key,JSON.stringify(value??null).length]).sort((a,b)=>b[1]-a[1])[0]??[];
        throw Error(`${error.message} domain=${domain} field=${field} size=${size}`);
      }
      const mediaFields=domain==="promo-screen"?["bg_image_url"]:domain==="clients"?["logo_url"]:domain==="broadcast"?["assuntoBgUrl"]:activityImages.length?activityImages:commercialMediaFields;
      if(domain==="clients"&&Object.hasOwn(displays[index],"logo_url"))data.logo_url=displays[index].logo_url;
      if(domain==="broadcast"&&Object.hasOwn(displays[index],"assuntoBgUrl"))data.assuntoBgUrl=displays[index].assuntoBgUrl;
      if(domain==="studio-images"&&Array.isArray(displays[index].tvs)){
        data.tvs=displays[index].tvs;
        for(const hash of new Set(data.tvs.map(tv=>localCommercialHash(tv?.imagem_url)).filter(Boolean))){
          if(!(await tx`SELECT 1 FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=${hash}`).length)
            throw Error("commercial_media_integrity_failure");
        }
      }
      if(domain==="broadcast"&&Array.isArray(displays[index].manualInserts)){
        data.manualInserts=displays[index].manualInserts;
        for(const hash of new Set(data.manualInserts.map(item=>localCommercialHash(item?.imageUrl)).filter(Boolean))){
          if(!(await tx`SELECT 1 FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=${hash}`).length)
            throw Error("commercial_media_integrity_failure");
        }
      }
      if(domain==="promo-screen")data.bg_image_url=displays[index].bg_image_url??"";
      for(const field of mediaFields){
        const hash=localCommercialHash(data[field]);
        if(hash&&!(await tx`SELECT 1 FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=${hash}`).length)throw Error('commercial_media_integrity_failure');
      }
      if(domain==="campaigns")for(const hash of campaignMediaHashes(data.media)){
        if(!(await tx`SELECT 1 FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=${hash}`).length)
          throw Error('commercial_media_integrity_failure');
      }
      if(domain==="agenda"&&Array.isArray(data.artes_urls))for(const hash of new Set(data.artes_urls.map(localCommercialHash).filter(Boolean))){
        if(!(await tx`SELECT 1 FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=${hash}`).length)
          throw Error('commercial_media_integrity_failure');
      }
      if(seen){
        if(seen.applied_version==null||!current||current.inactive)continue;
        const fields=Object.fromEntries(mediaFields.filter(f=>localCommercialHash(data[f])&&data[f]!==current.data[f]&&current.data[f]===record[f]).map(f=>[f,data[f]]));
        if(domain==="campaigns"&&Array.isArray(current.data.media)){
          const candidate=structuredClone(current.data.media);
          const existing=campaignMediaReferences(candidate);
          const original=campaignMediaReferences(record.media);
          const incoming=campaignMediaReferences(data.media);
          if(existing.length===original.length&&original.length===incoming.length){
            let updated=false;
            for(let index=0;index<original.length;index++){
              const destination=existing[index], source=incoming[index], legacy=original[index];
              if(destination.field===legacy.field&&source.field===legacy.field&&
                 destination.row[destination.field]===legacy.row[legacy.field]&&
                 localCommercialHash(source.row[source.field])&&destination.row[destination.field]!==source.row[source.field]){
                destination.row[destination.field]=source.row[source.field];updated=true;
              }
            }
            if(updated)fields.media=candidate;
          }
        }
        if(domain==="studio-images"&&Array.isArray(current.data.tvs)&&Array.isArray(data.tvs)&&Array.isArray(record.tvs)){
          const original=new Map(record.tvs.map(tv=>[tv.id,tv.imagem_url]));
          const downloaded=new Map(data.tvs.map(tv=>[tv.id,tv.imagem_url]));
          const tvs=current.data.tvs.map(tv=>{
            const image=downloaded.get(tv.id);
            return tv.imagem_url===original.get(tv.id)&&localCommercialHash(image)&&tv.imagem_url!==image
              ? {...tv,imagem_url:image}:tv;
          });
          if(tvs.some((item,i)=>item!==current.data.tvs[i]))fields.tvs=tvs;
        }
        if(domain==="broadcast"&&Array.isArray(current.data.manualInserts)&&Array.isArray(data.manualInserts)&&Array.isArray(record.manualInserts)){
          const original=new Map(record.manualInserts.filter(Boolean).map(item=>[item.id,item.imageUrl]));
          const downloaded=new Map(data.manualInserts.filter(Boolean).map(item=>[item.id,item.imageUrl]));
          const inserts=current.data.manualInserts.map(item=>{
            const image=downloaded.get(item?.id);
            return item&&item.imageUrl===original.get(item.id)&&localCommercialHash(image)&&item.imageUrl!==image
              ? {...item,imageUrl:image}:item;
          });
          if(inserts.some((item,i)=>item!==current.data.manualInserts[i]))fields.manualInserts=inserts;
        }
        if(domain==="agenda"&&Array.isArray(current.data.artes_urls)&&Array.isArray(data.artes_urls)&&Array.isArray(record.artes_urls)){
          const arts=current.data.artes_urls.map((value,index)=>
            value===record.artes_urls[index]&&localCommercialHash(data.artes_urls[index])?data.artes_urls[index]:value);
          if(arts.some((value,index)=>value!==current.data.artes_urls[index]))fields.artes_urls=arts;
        }
        if(Object.keys(fields).length){
          await appendCommercialRevision(tx,{tenant,domain,id,version:current.version+1,device,subject:owner,operationId:randomUUID(),inactive:false,data:{...current.data,...fields},request:{kind:'import_media',sourceDigest:recordDigest}});
          result.mediaBackfills++;
        }
        continue;
      }
      const history=['poll-history','battle-history','quiz-history'].includes(domain);
      const version=current?(history&&!current.inactive?current.version+1:null):1;
      if(version){
        const inactive=domain==='campaigns'&&!!record.deleted_at||domain==='clients'&&record.excluido===true;
        await appendCommercialRevision(tx,{tenant,domain,id,version,device,subject:owner,operationId:randomUUID(),inactive,data,request:{kind:'import',sourceDigest:recordDigest}});
        result.imported++;
      }else result.conflicts++;
      await tx`INSERT INTO housemix_commercial_sources (tenant_id,domain,id,digest,source_record,applied_version)
        VALUES (${tenant},${domain},${id},${recordDigest},${tx.json(record)},${version})`;
    }
    // Verify every requested original is archived with its original tenant ID.
    if(records.length){
      const [integrity]=await tx`WITH expected AS (SELECT * FROM unnest(${tx.array(records.map(r=>r.id))}::uuid[],${tx.array(records.map(commercialDigest))}::text[]) AS e(id,digest))
        SELECT NOT EXISTS(SELECT 1 FROM expected e LEFT JOIN housemix_commercial_sources s ON s.tenant_id=${tenant} AND s.domain=${domain} AND s.id=e.id AND s.digest=e.digest
          WHERE s.id IS NULL OR s.source_record->>'id' IS DISTINCT FROM e.id::text OR s.source_record->>'user_id' IS DISTINCT FROM ${owner}) AS ok`;
      if(!integrity.ok)throw Error('commercial_import_integrity_failure');
    }
    if(previousReceipt?.source_digest!==digest){
      await tx`INSERT INTO housemix_commercial_imports (tenant_id,domain,source_count,source_digest) VALUES (${tenant},${domain},${records.length},${digest})
        ON CONFLICT (tenant_id,domain) DO UPDATE SET source_count=excluded.source_count,source_digest=excluded.source_digest,imported_at=now()`;
      result.domains++;
    }
  }
  return result;
}
