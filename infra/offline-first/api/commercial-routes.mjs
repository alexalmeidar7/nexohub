import {stationZone} from "./station-zone.mjs";
import { teamMayKeep } from './team-access.mjs';
import { createHash,randomUUID } from 'node:crypto';
import {
  adsCategoriesId, promoScreenId, broadcastId, commercialDomain, commercialUuid, commercialPatch, commercialMediaFields,presenterImages,
  localCommercialHash, localFirstDomain, commercialRecordLimit, commercialImageType, commercialMediaLimit, campaignMediaHashes, campaignMediaType,
} from './commercial-data.mjs';
import { stationComputer, stationEditor } from './station-writers.mjs';

const canWrite = (device, account) => stationComputer(device) && stationEditor(account);

export const loadCommercialEvents = (db, tenant, after) => db`
  SELECT sequence::text, domain, id, version FROM housemix_commercial_revisions
  WHERE tenant_id=${tenant} AND sequence>${after}::bigint ORDER BY sequence LIMIT 51`;
export async function commercialCursorExists(db, tenant, cursor) {
  if (cursor === '0') return true;
  return (await db`SELECT 1 FROM housemix_commercial_revisions WHERE tenant_id=${tenant} AND sequence=${cursor}::bigint`).length === 1;
}
export async function acknowledgeCommercial(db, tenant, device, cursor) {
  const [receipt] = await db`
    INSERT INTO housemix_commercial_checkpoints (tenant_id,device_id,sequence)
    SELECT tenant_id,${device},sequence FROM housemix_commercial_revisions WHERE tenant_id=${tenant} AND sequence=${cursor}::bigint
    ON CONFLICT (tenant_id,device_id) DO UPDATE SET sequence=greatest(housemix_commercial_checkpoints.sequence,excluded.sequence)
    RETURNING sequence::text AS cursor`;
  return receipt;
}

// Caller serializes the tenant and authorizes all writes within the transaction.
export async function appendCommercialRevision(tx, {tenant,domain,id,version,device,subject,operationId,inactive,data,request}) {
  await tx`INSERT INTO housemix_commercial_records (tenant_id,domain,id,version,inactive,data)
    VALUES (${tenant},${domain},${id},${version},${inactive},${tx.json(data)})
    ON CONFLICT (tenant_id,domain,id) DO UPDATE SET version=excluded.version,inactive=excluded.inactive,data=excluded.data`;
  const [event] = await tx`INSERT INTO housemix_commercial_revisions
    (tenant_id,domain,id,version,sequence,operation_id,device_id,operator_subject,inactive,data,request)
    SELECT ${tenant},${domain},${id},${version},coalesce(max(sequence),0)+1,${operationId},${device},${subject},${inactive},${tx.json(data)},${tx.json(request)}
    FROM housemix_commercial_revisions WHERE tenant_id=${tenant} RETURNING sequence::text`;
  return event;
}

export async function storeCommercialMedia(tx, tenant, sha256, mime, content) {
  const [inserted] = await tx`INSERT INTO housemix_station_media (tenant_id,sha256,mime,content)
    VALUES (${tenant},${sha256},${mime},${content}) ON CONFLICT (tenant_id,sha256) DO NOTHING RETURNING sha256`;
  if (!inserted && !(await tx`SELECT 1 FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=${sha256} AND mime=${mime} AND content=${content}`).length) {
    throw new Error('commercial_media_integrity_failure');
  }
}

export async function expireBlitz(tx, tenant, actor) {
  const timezone=await stationZone(tx,tenant);
  const [stamp]=await tx`SELECT to_char(now() AT TIME ZONE ${timezone},'YYYY-MM-DD') AS day,
    to_char(now() AT TIME ZONE ${timezone},'HH24:MI') AS slot, now() AS at`;
  const due=await tx`SELECT id,version,data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='blitz'
    AND NOT inactive AND coalesce(data->>'realizada','false')='false'
    AND data->>'dia' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    AND ((data->>'dia')<${stamp.day} OR ((data->>'dia')=${stamp.day}
      AND left(data->>'horario_fim',5) ~ '^[0-2][0-9]:[0-5][0-9]$'
      AND left(data->>'horario_fim',5)<=${stamp.slot}))
    ORDER BY data->>'dia',id LIMIT 25`;
  const provenance={tenant,...actor};
  for(const row of due){
    const operationId=randomUUID(),link=row.data.agenda_evento_id;
    if(commercialUuid(link)){
      const [agenda]=await tx`SELECT version,data FROM housemix_commercial_records e
        WHERE tenant_id=${tenant} AND domain='agenda' AND id=${link} AND NOT inactive
          AND NOT EXISTS (SELECT 1 FROM housemix_commercial_records b WHERE b.tenant_id=e.tenant_id
            AND b.domain='blitz' AND NOT b.inactive AND b.id<>${row.id} AND b.data->>'agenda_evento_id'=${link})`;
      if(agenda)await appendCommercialRevision(tx,{...provenance,domain:'agenda',id:link,version:agenda.version+1,
        inactive:false,data:{...agenda.data,status:'concluido'},request:{kind:'blitz-expiry',operationId},operationId:randomUUID()});
    }
    await appendCommercialRevision(tx,{...provenance,domain:'blitz',id:row.id,version:row.version+1,inactive:false,
      data:{...row.data,realizada:true,data_realizacao:stamp.at.toISOString()},
      request:{kind:'expiry',motivo:'Encerrada automaticamente por vencimento do horário final'},operationId});
  }
  return due.length;
}

export async function runBlitzExpiryCycle(db, onCommitted, authorityPlan) {
  const stations = await db`SELECT t.id FROM tenants t
    WHERE t.status='active' AND EXISTS (
      SELECT 1 FROM local_devices d WHERE d.tenant_id=t.id
        AND d.device_role='primary_server' AND d.status='active'
    ) ORDER BY t.id`;
  let pending = false;
  for (const station of stations) {
    const expired = await db.begin(async tx => {
      const [tenant] = await tx`SELECT id FROM tenants WHERE id=${station.id} AND status='active' FOR UPDATE`;
      if (!tenant) return 0;
      const [authority] = await tx`SELECT plan,frozen FROM housemix_local_authority
        WHERE tenant_id=${tenant.id} FOR SHARE`;
      if (authority?.frozen || (authorityPlan && authority?.plan !== authorityPlan)) return 0;
      const [device] = await tx`SELECT id FROM local_devices WHERE tenant_id=${tenant.id}
        AND device_role='primary_server' AND status='active' FOR SHARE`;
      if (!device) return 0;
      return expireBlitz(tx, tenant.id, {device:device.id,subject:'system:blitz-expiry'});
    });
    if (expired) onCommitted(station.id);
    if (expired === 25) pending = true;
  }
  return pending;
}

export function startBlitzExpiry(db, onCommitted, onError, authorityPlan) {
  let stopped = false;
  let timer;
  async function tick() {
    let delay = 60_000;
    try {
      if (await runBlitzExpiryCycle(db, onCommitted, authorityPlan)) delay = 1_000;
    } catch (error) {
      delay = 120_000;
      if (!stopped) onError(error);
    } finally {
      if (!stopped) timer = setTimeout(tick, delay);
    }
  }
  timer = setTimeout(tick, 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export function registerCommercialRoutes(route, db, active, onCommitted, waitForChange) {
  route('get','/v1/programs/commercial/head', async (req,res,tenant) => {
    const {after}=req.query;
    if(after!==undefined&&(typeof after!=="string"||!/^(0|[1-9]\d{0,18})$/.test(after)||BigInt(after)>9223372036854775807n))
      return res.status(400).json({error:"invalid_commercial_cursor"});
    const waiter=after===undefined||!waitForChange?null:waitForChange(tenant,res,20000);
    if(after!==undefined&&waitForChange&&!waiter)return res.status(429).json({error:"too_many_change_waiters"});
    const read=async()=> (await db`SELECT coalesce(max(sequence),0)::text AS cursor FROM housemix_commercial_revisions WHERE tenant_id=${tenant}`)[0];
    try {
      let head=await read();
      if(waiter&&head.cursor===after){
        await waiter.ready;
        if(res.destroyed)return;
        if(!await active(req))return res.status(401).json({error:"invalid_local_session"});
        head=await read();
      }
      return res.json(head);
    } finally { waiter?.finish(); }
  });
  route('get','/v1/programs/interaction-history',async(req,res,tenant)=>{
    const {kind,after}=req.query;
    if(!['poll','battle','quiz'].includes(kind)||(after!==undefined&&!commercialUuid(after)))
      return res.status(400).json({error:"invalid_interaction_history_page"});
    const domain=kind+"-history",timezone=await stationZone(db,tenant);
    const rows=await db`SELECT id,
      coalesce(data->>'pergunta',nullif(concat_ws(' / ',data->>'artista1_nome',data->>'artista2_nome'),''),'') AS title,
      coalesce(data->>'data_enquete',data->>'data_batalha',data->>'data_quiz') AS day,
      data->>'horario_inicio' AS start,data->>'horario_fim' AS finish,
      CASE WHEN domain='battle-history' THEN jsonb_build_array(data->'artista1_nome',data->'artista2_nome')
        ELSE jsonb_build_array(data->'resposta1',data->'resposta2',data->'resposta3',data->'resposta4') END AS options,
      CASE WHEN domain='battle-history' THEN jsonb_build_array(data->'artista1_porcentagem',data->'artista2_porcentagem')
        ELSE data->'_historyCounts' END AS totals,
      CASE WHEN domain='battle-history' THEN data->'_historyCounts' END AS counts,
      CASE WHEN domain='quiz-history'
        AND data->>'data_quiz' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        AND pg_input_is_valid(data->>'data_quiz','date')
        AND left(data->>'horario_inicio',5) ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        AND left(data->>'horario_fim',5) ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        AND left(data->>'horario_inicio',5)<>left(data->>'horario_fim',5)
        THEN CASE WHEN now() AT TIME ZONE ${timezone}>=
          (data->>'data_quiz')::date+left(data->>'horario_fim',5)::time+
          CASE WHEN left(data->>'horario_fim',5)<left(data->>'horario_inicio',5)
            THEN interval '1 day' ELSE interval '0 days' END
          THEN data->'resposta_correta' END
        END AS answer
      FROM housemix_commercial_records
      WHERE tenant_id=${tenant} AND domain=${domain} AND NOT inactive
        AND (${after??null}::uuid IS NULL OR id>${after??null}::uuid)
      ORDER BY id LIMIT 26`;
    return res.json({rows:rows.slice(0,25),next:rows.length>25?rows[24].id:null});
  });
  route('get','/v1/programs/commercial/studio-web/:id',async(req,res,tenant)=>{
    const {id}=req.params;
    if(!commercialUuid(id))return res.status(400).json({error:"invalid_commercial_page"});
    const [row]=await db`SELECT id,version,data FROM housemix_commercial_records
      WHERE tenant_id=${tenant} AND domain='studio-web' AND id=${id} AND NOT inactive`;
    if(!row)return res.status(404).json({error:"local_scene_not_found"});
    return res.json(row);
  });
  route('get','/v1/programs/commercial/:domain', async (req,res,tenant,account) => {
    const {domain} = req.params;
    const {after} = req.query;
    if (!commercialDomain(domain) || (after !== undefined && !commercialUuid(after))) return res.status(400).json({error:'invalid_commercial_page'});
    const result = await db.begin('isolation level repeatable read read only', async tx => {
      if(domain==='presenters'){
        const rows=await tx`SELECT id,version,data FROM housemix_presenter_catalog
          WHERE tenant_id=${tenant} AND id>${after??'00000000-0000-0000-0000-000000000000'}::uuid ORDER BY id LIMIT 26`;
        return {rows:rows.slice(0,25),next:rows.length>25?rows[24].id:null,conflicts:0,sourceCount:0,canWrite:canWrite(req.device,account)};
      }
      const [receipt] = await tx`SELECT source_count FROM housemix_commercial_imports WHERE tenant_id=${tenant} AND domain=${domain}`;
      if (!receipt && !localFirstDomain(domain)) return null;
      const [conflicts] = await tx`SELECT count(*)::int AS count FROM housemix_commercial_sources WHERE tenant_id=${tenant} AND domain=${domain} AND applied_version IS NULL`;
      const pageSize=['agenda','blitz','clients'].includes(domain)?50:25;
      const rows = await tx`SELECT id,version,data FROM housemix_commercial_records
        WHERE tenant_id=${tenant} AND domain=${domain} AND NOT inactive AND id>${after ?? '00000000-0000-0000-0000-000000000000'}::uuid ORDER BY id LIMIT ${pageSize+1}`;
      return {rows:rows.slice(0,pageSize),next:rows.length>pageSize?rows[pageSize-1].id:null,conflicts:conflicts.count,sourceCount:receipt?.source_count??0,
        canWrite:canWrite(req.device,account)};
    });
    if (!result) return res.status(409).json({error:'commercial_import_required'});
    return res.json(result);
  });
  route('get','/v1/programs/ads-report', async (req,res,tenant) => {
    const {campaign} = req.query;
    if (campaign !== undefined && !commercialUuid(campaign)) return res.status(400).json({error:'invalid_ads_campaign'});
    const result = await db.begin('isolation level repeatable read read only', async tx => {
      const [source] = await tx`SELECT imported_at FROM housemix_ads_report_sources WHERE tenant_id=${tenant}`;
      const rows = await tx`SELECT e.event_type,count(*)::int AS total FROM housemix_ads_report_events e
        JOIN housemix_commercial_records c ON c.tenant_id=e.tenant_id AND c.domain='campaigns' AND c.id=e.campaign_id
        WHERE e.tenant_id=${tenant} AND NOT c.inactive AND (${campaign ?? null}::uuid IS NULL OR c.id=${campaign ?? null}::uuid)
        GROUP BY e.event_type`;
      if(!source&&!rows.length)return null;
      return {importedAt:source?.imported_at??null, counts:Object.fromEntries(rows.map(row => [row.event_type,row.total]))};
    });
    return result ? res.json(result) : res.status(409).json({error:'ads_report_import_required'});
  });
  route('get','/v1/programs/blitz-history',async(_req,res,tenant)=>{
    const rows=await db`WITH versions AS (
      SELECT r.*,lag(data) OVER(PARTITION BY id ORDER BY version) AS before
      FROM housemix_commercial_revisions r WHERE tenant_id=${tenant} AND domain='blitz'
    ), history AS (
    SELECT operation_id::text AS id,id::text AS blitz_id,data->>'cliente' AS cliente,created_at,
      CASE WHEN request->>'kind'='expiry' THEN 'expirada' WHEN inactive THEN 'excluida' WHEN version=1 THEN 'criada'
        WHEN coalesce(before->>'realizada','false')='false' AND data->>'realizada'='true' THEN 'encerrada'
        WHEN before->>'realizada'='true' AND data->>'realizada'='false' THEN 'reaberta'
        ELSE 'editada' END AS acao,before AS dados_antes,data AS dados_depois,
        request->>'motivo' AS motivo,NULL::text AS changed_by_email
      FROM versions WHERE request->>'kind' IS DISTINCT FROM 'import'
      UNION ALL
      SELECT id::text,data->>'blitz_id',data->>'cliente',(data->>'created_at')::timestamptz,data->>'acao',
        data->'dados_antes',data->'dados_depois',data->>'motivo',data->>'changed_by_email'
      FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='blitz-history'
    ) SELECT * FROM history ORDER BY created_at DESC NULLS LAST,id DESC LIMIT 50`;
    return res.json({rows});
  });
  route('post','/v1/programs/blitz-expiry',async(req,res,tenant,account)=>{
    if(!canWrite(req.device,account))return res.status(403).json({error:'commercial_write_forbidden'});
    const expired=await db.begin(async tx=>{
      await tx`SELECT id FROM tenants WHERE id=${tenant} FOR UPDATE`;
      const session=await active(req,tx);
      if(!canWrite(req.device,session))return null;
      return expireBlitz(tx,tenant,{device:req.device.id,subject:session.user_subject});
    });
    if(expired===null)return res.status(403).json({error:'commercial_write_forbidden'});
    if(expired)onCommitted?.(tenant);
    return res.json({expired});
  });
  route('put','/v1/programs/commercial/:domain/:id', async (req,res,tenant,account) => {
    const {domain,id:rawId} = req.params;
    const {expectedVersion,operationId,inactive,data:input} = req.body ?? {};
    const id = rawId.toLowerCase();
    const patch = inactive === true ? (input == null ? {} : null) : inactive === false ? commercialPatch(domain,input) : null;
    if (!commercialDomain(domain)||!commercialUuid(id)||!commercialUuid(operationId)||!Number.isSafeInteger(expectedVersion)||expectedVersion<0||expectedVersion>=2147483647||!patch||
        (domain==='ads-categories'&&(id!==adsCategoriesId||inactive))||(domain==='promo-screen'&&(id!==promoScreenId||inactive))||
        (domain==='broadcast'&&(id!==broadcastId||inactive))) return res.status(400).json({error:'invalid_commercial_operation'});
    const tpText=domain==='teleprompters'&&!inactive&&Object.hasOwn(patch,'texto_atual');
    const mayWrite=actor=>canWrite(req.device,actor)||(tpText&&req.device.device_role!=='standby_server'&&actor?.role==='operator');
    if (!mayWrite(account)) return res.status(403).json({error:'commercial_write_forbidden'});
    const request = {expectedVersion,inactive,patch};
    const result = await db.begin(async tx => {
      await tx`SELECT id FROM tenants WHERE id=${tenant} FOR UPDATE`;
      const session = await active(req,tx);
      if (!mayWrite(session)) return {status:403,error:'commercial_write_forbidden'};
      const [receipt] = domain==='presenters'
        ? await tx`SELECT 1 FROM housemix_station_imports WHERE tenant_id=${tenant}`
        : await tx`SELECT 1 FROM housemix_commercial_imports WHERE tenant_id=${tenant} AND domain=${domain}`;
      if (!receipt && !localFirstDomain(domain)) return {status:409,error:'commercial_import_required'};
      const [previous] = await tx`SELECT version,inactive,data,sequence::text,
        (domain=${domain} AND id=${id} AND request=${tx.json(request)} AND device_id=${req.device.id} AND operator_subject=${session.user_subject}) AS matches
        FROM housemix_commercial_revisions WHERE tenant_id=${tenant} AND operation_id=${operationId}`;
      if (previous) return previous.matches?{status:200,row:{id,version:previous.version,data:previous.data,inactive:previous.inactive},duplicate:true,sequence:previous.sequence}:{status:409,error:'idempotency_conflict'};
      const [current] = domain==='presenters'
        ? await tx`SELECT version,false AS inactive,data FROM housemix_presenter_catalog WHERE tenant_id=${tenant} AND id=${id}`
        : await tx`SELECT version,inactive,data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain=${domain} AND id=${id}`;
      if (domain==='station-content'&&!teamMayKeep(req.teamModules,patch.kind,current?.data?.kind)) return {status:403,error:'team_write_forbidden'};
      if ((current?.version??0)!==expectedVersion || current?.inactive || (inactive && !current)) return {status:409,error:'commercial_version_conflict'};
      if(tpText&&current?.data.ativo!==true)
        return {status:400,error:'invalid_commercial_operation'};
      if (domain==='clients'&&!current&&!patch.nome)return res.status(400).json({error:'invalid_commercial_operation'});
      if(domain==='clients'&&!inactive){
        if(patch.programa_id && !(await tx`SELECT 1 FROM housemix_local_programs WHERE tenant_id=${tenant} AND id=${patch.programa_id}`).length)
          return {status:409,error:'commercial_program_link_missing'};
        if(patch.logo_url && !(await tx`SELECT 1 FROM housemix_station_media
          WHERE tenant_id=${tenant} AND sha256=${localCommercialHash(patch.logo_url)}`).length)
          return {status:409,error:'commercial_media_missing'};
      }
      if(domain==='vmix-presets'&&!inactive&&patch.programa_id&&
        !(await tx`SELECT 1 FROM housemix_local_programs WHERE tenant_id=${tenant} AND id=${patch.programa_id}`).length)
        return {status:409,error:'commercial_program_link_missing'};
      if ((domain==='citations'||domain==='campaigns'||domain==='studio-images') && !inactive) {
        const links = patch.programa_ids ?? patch.program_ids ?? [];
        if (links.length) {
          const [checked] = await tx`SELECT count(*)::int AS total FROM housemix_local_programs WHERE tenant_id=${tenant} AND id=ANY(${tx.array(links)}::uuid[])`;
          if (checked.total!==links.length) return {status:409,error:'commercial_program_link_missing'};
        }
      }
      if(domain==='campaigns'&&!inactive){
        if(!current&&!patch.media)return {status:400,error:'invalid_commercial_operation'};
        const hashes=campaignMediaHashes(patch.media);
        if(hashes.length){
          const [media]=await tx`SELECT count(*)::int AS total FROM housemix_station_media
            WHERE tenant_id=${tenant} AND sha256=ANY(${tx.array(hashes)}::text[])`;
          if(media.total!==hashes.length)return {status:409,error:'commercial_media_missing'};
        }
      }
      if(domain==='broadcast'&&!inactive){
        const previous=Array.isArray(current?.data.manualInserts)?current.data.manualInserts:[];
        const inserts=patch.manualInserts??previous;
        if(patch.manualInserts){
          const existing=new Map(previous.map(item=>[item.id,item.imageUrl]));
          const changed=patch.manualInserts.filter(item=>existing.get(item.id)!==item.imageUrl).map(item=>localCommercialHash(item.imageUrl));
          if(changed.some(hash=>!hash))return {status:409,error:'commercial_media_missing'};
          const hashes=[...new Set(changed)];
          if(hashes.length){
            const [checked]=await tx`SELECT count(*)::int AS total FROM housemix_station_media WHERE tenant_id=${tenant}
              AND sha256=ANY(${tx.array(hashes)}::text[])`;
            if(checked.total!==hashes.length)return {status:409,error:'commercial_media_missing'};
          }
        }
        if(patch.insertLiveManualUntil){
          const elapsed=Date.parse(patch.insertLiveManualUntil)-Date.now();
          if(elapsed<=0||elapsed>35000)return {status:400,error:'invalid_commercial_operation'};
        }
        if(patch.manualInsertNowId||patch.manualInsertNowUntil){
          const item=inserts.find(row=>row.id===patch.manualInsertNowId&&localCommercialHash(row.imageUrl));
          if(!item||!patch.manualInsertNowUntil)return {status:400,error:'invalid_commercial_operation'};
          const elapsed=Date.parse(patch.manualInsertNowUntil)-Date.now();
          if(elapsed<=0||elapsed>Number(item.durationSeconds)*1000+5000)return {status:400,error:'invalid_commercial_operation'};
        }
      }
      if ((domain==='promotions'||domain==='presenters'||domain==='promo-screen'||domain==='broadcast') && !inactive) {
        for (const field of domain==='presenters'?presenterImages:domain==='promo-screen'?['bg_image_url']:domain==='broadcast'?['assuntoBgUrl']:commercialMediaFields) {
          const value=patch[field];
          if (!value || value===current?.data[field]) continue;
          const sha=localCommercialHash(value);
          if (!sha || !(await tx`SELECT 1 FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=${sha}`).length) return {status:409,error:'commercial_media_missing'};
        }
      }
      // Preserve fields not editable in this UI, including legacy links and
      // archived metadata. Never let client-supplied identity enter the row.
      const data = {...(current?.data??{created_at:new Date().toISOString(),...(domain==='promotions'?{programa_ids:[]}:{})}),...patch};
      if(domain==='studio-images'&&Object.hasOwn(patch,'art')){
        const sha=localCommercialHash(patch.art);
        if(sha&&!(await tx`SELECT 1 FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=${sha}`).length)
          return {status:409,error:'commercial_media_missing'};
        const tvs=Array.isArray(current?.data.tvs)?current.data.tvs:[];
        const zero=tvs.find(tv=>tv.posicao===0);
        data.tvs=[{...zero,id:zero?.id??randomUUID(),posicao:0,imagem_url:patch.art},...tvs.filter(tv=>tv.posicao!==0)];
        delete data.art;
      }
      const provenance={tenant,device:req.device.id,subject:session.user_subject};
      if(domain==='agenda'){
        if(!inactive&&!data.data)return {status:400,error:'invalid_commercial_operation'};
        if(inactive&&(await tx`SELECT 1 FROM housemix_commercial_records WHERE tenant_id=${tenant}
          AND domain='blitz' AND NOT inactive AND data->>'agenda_evento_id'=${id} LIMIT 1`).length)
          return {status:409,error:'commercial_agenda_linked'};
        if(patch.programa_id&&!(await tx`SELECT 1 FROM housemix_local_programs WHERE tenant_id=${tenant} AND id=${patch.programa_id}`).length)
          return {status:409,error:'commercial_program_link_missing'};
        const hashes=[...new Set((patch.artes_urls??[]).map(localCommercialHash).filter(Boolean))];
        if(hashes.length){
          const [media]=await tx`SELECT count(*)::int AS total FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=ANY(${tx.array(hashes)}::text[])`;
          if(media.total!==hashes.length)return {status:409,error:'commercial_media_missing'};
        }
        if(Array.isArray(patch.participantes)){
          const original=new Map((Array.isArray(current?.data.participantes)?current.data.participantes:[])
            .flatMap(p=>p&&commercialUuid(p.id)?[[p.id,p]]:[]));
          const seen=new Set();
          for(const row of patch.participantes){
            if(!row.id)continue;
            if(!original.has(row.id)||seen.has(row.id))return {status:400,error:'invalid_commercial_operation'};
            seen.add(row.id);
          }
          data.participantes=patch.participantes.map(row=>({...original.get(row.id),id:row.id??randomUUID(),
            evento_id:id,nome:row.nome.trim(),instagram:row.instagram?.trim()||null}));
        }
      }
      if(domain==='blitz'){
        if(!data.dia||!data.horario||!data.cliente||
          (data.horario_fim&&data.horario_fim.slice(0,5)<=data.horario.slice(0,5)))
          return {status:400,error:'invalid_commercial_operation'};
        if(!current)data.realizada=patch.realizada??false;
        if(Object.hasOwn(patch,'realizada'))data.data_realizacao=patch.realizada?new Date().toISOString():null;
        const linkedId=current?.data.agenda_evento_id;
        if(linkedId&&!commercialUuid(linkedId))return {status:409,error:'commercial_agenda_linked'};
        const [linked]=linkedId?await tx`SELECT version,inactive,data FROM housemix_commercial_records
          WHERE tenant_id=${tenant} AND domain='agenda' AND id=${linkedId}`:[];
        if(linkedId&&(linked?.inactive||!linked))return {status:409,error:'commercial_agenda_linked'};
        if(linkedId&&(await tx`SELECT 1 FROM housemix_commercial_records WHERE tenant_id=${tenant}
          AND domain='blitz' AND NOT inactive AND id<>${id} AND data->>'agenda_evento_id'=${linkedId} LIMIT 1`).length)
          return {status:409,error:'commercial_agenda_linked'};
        if(linked||(!inactive&&!data.realizada)){
          if(!(await tx`SELECT 1 FROM housemix_commercial_imports WHERE tenant_id=${tenant} AND domain='agenda'`).length)
            return {status:409,error:'commercial_import_required'};
          const agendaId=linkedId??randomUUID();
          const base=linked?.data??{tipo_evento:'blitz',recorrencia:'unico',prioridade:'alta',participantes:[],created_at:new Date().toISOString()};
          const revisedSchedule=!linked||['dia','cliente','equipe','observacoes','horario','horario_fim'].some(field=>Object.hasOwn(patch,field));
          const schedule=revisedSchedule?{data:data.dia,local:'Blitz '+data.cliente,
            descricao:[data.equipe&&'Equipe: '+data.equipe,data.observacoes].filter(Boolean).join(' • ')||'Blitz '+data.cliente,
            horario_gravacao:data.horario,horario_gravacao_fim:data.horario_fim??null}:{};
          const agenda={...base,...schedule,status:inactive?'cancelado':data.realizada?'concluido':'confirmado'};
          data.agenda_evento_id=agendaId;
          if(Buffer.byteLength(JSON.stringify(agenda))>commercialRecordLimit||Buffer.byteLength(JSON.stringify(data))>commercialRecordLimit)
            return {status:413,error:'commercial_record_capacity_exceeded'};
          await appendCommercialRevision(tx,{...provenance,domain:'agenda',id:agendaId,version:(linked?.version??0)+1,
            inactive:false,data:agenda,request:{kind:'blitz',id,operationId},operationId:randomUUID()});
        }
      }
      if (Buffer.byteLength(JSON.stringify(data))>commercialRecordLimit) return {status:413,error:'commercial_record_capacity_exceeded'};
      const version=expectedVersion+1;
      const event=await appendCommercialRevision(tx,{...provenance,domain,id,version,inactive,data,request,operationId});
      return {status:current?200:201,row:{id,version,data,inactive},duplicate:false,sequence:event.sequence};
    });
    if (result.error) return res.status(result.status).json({error:result.error});
    if (!result.duplicate) onCommitted?.(tenant);
    return res.status(result.status).json({...result.row,duplicate:result.duplicate,sequence:result.sequence});
  });
  route('post','/v1/programs/commercial/media',async(req,res,tenant,account)=>{
    if (!canWrite(req.device,account)) return res.status(403).json({error:'commercial_write_forbidden'});
    const domain=req.query.domain??"promotions";
    if(!["promotions","campaigns","presenters","agenda","promo-screen","clients","broadcast","studio-images","interactivity"].includes(domain))return res.status(400).json({error:"invalid_commercial_domain"});
    const length=req.get('content-length'), mime=req.get('content-type');
    const size=Number(length);
    const contentType=domain==="campaigns"?/^(?:image\/(?:png|jpeg|gif|webp|avif)|audio\/(?:mpeg|aac|mp4)|video\/mp4)$/:/^image\/(png|jpeg|gif|webp|avif)$/;
    if (!/^\d+$/.test(length??'')||!Number.isSafeInteger(size)||size<12||size>commercialMediaLimit||!contentType.test(mime??'')||req.get('content-encoding')) return res.status(400).json({error:'invalid_commercial_media'});
    const chunks=[];let received=0;
    for await(const chunk of req){received+=chunk.length;if(received>size||received>commercialMediaLimit)return res.status(413).json({error:'commercial_media_too_large'});chunks.push(chunk);}
    const content=Buffer.concat(chunks,received);
    if(received!==size||!(domain==="campaigns"?campaignMediaType(content,mime):commercialImageType(content,mime)))return res.status(400).json({error:'invalid_commercial_media'});
    const sha256=createHash('sha256').update(content).digest('hex');
    const saved=await db.begin(async tx=>{
      await tx`SELECT id FROM tenants WHERE id=${tenant} FOR UPDATE`;
      if(!canWrite(req.device,await active(req,tx)))return false;
      const ready=domain==="presenters"||domain==="interactivity"?await tx`SELECT 1 FROM housemix_station_imports WHERE tenant_id=${tenant}`:
        await tx`SELECT 1 FROM housemix_commercial_imports WHERE tenant_id=${tenant} AND domain=${domain}`;
      if(!ready.length)return false;
      await storeCommercialMedia(tx,tenant,sha256,mime,content);return true;
    });
    if(!saved)return res.status(403).json({error:'commercial_write_forbidden'});
    return res.status(201).json({reference:`/__housemix_program_media/${sha256}`});
  });
}
