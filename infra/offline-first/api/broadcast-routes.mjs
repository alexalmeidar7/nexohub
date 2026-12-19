import {resolveBroadcastAseguir} from "../../../supabase/functions/_shared/broadcastAseguirSchedule.ts";
import {localCommercialHash} from "./commercial-data.mjs";

const text = value => typeof value === "string" ? value : "";
export const escapeXml = value => text(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,"")
  .replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[char]));
const mediaPath = value => {
  const hash=localCommercialHash(value);
  return hash ? `/v1/programs/media/${hash}` : "";
};

export function onAir(programs, now, timezone) {
  const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{
    timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23",
  }).formatToParts(now).map(({type,value})=>[type,value]));
  const date=`${parts.year}-${parts.month}-${parts.day}`;
  const time=`${parts.hour}:${parts.minute}:${parts.second}`;
  const wall=value=>/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value)?
    (value.length===5?value+":00":value):"";
  const today=new Date(date+"T00:00:00Z");
  const days=["Domingo","Segunda","Ter\u00e7a","Quarta","Quinta","Sexta","S\u00e1bado"];
  const yesterday=new Date(today.getTime()-86400000).toISOString().slice(0,10);
  const current=programs.filter(row=>{
    const start=wall(text(row.horario_inicio)),end=wall(text(row.horario_fim));
    if(/podcast/i.test(text(row.estudio)))return false;
    if(!start||!end||start===end||row.ativo===false||row.deleted_at) return false;
    const previous=end<start&&time<end;
    if(row.variavel ? row.data_variavel!==(previous?yesterday:date) :
      !row.dias_semana?.includes(days[(today.getUTCDay()+(previous?6:0))%7])) return false;
    return previous || (time>=start&&(end<start||time<end));
  }).sort((a,b)=>Number(Boolean(b.variavel))-Number(Boolean(a.variavel))||
    Number(wall(a.horario_inicio)>time)-Number(wall(b.horario_inicio)>time)||
    wall(b.horario_inicio).localeCompare(wall(a.horario_inicio))||String(a.id).localeCompare(String(b.id)))[0];
  return {current,date,weekday:days[today.getUTCDay()],seconds:+parts.hour*3600 + +parts.minute*60 + +parts.second};
}

function insertOnAir(config,clock,now,agenda,programs){
  const inserts=Array.isArray(config.manualInserts)?config.manualInserts:[];
  const until=Date.parse(config.manualInsertNowUntil);
  const forced=Number.isFinite(until)&&now.getTime()<until&&inserts.find(item=>item.id===config.manualInsertNowId);
  if(forced&&mediaPath(forced.imageUrl))return mediaPath(forced.imageUrl);
  const seconds=value=>{
    if(typeof value!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))return -1;
    return Number(value.slice(0,2))*3600+Number(value.slice(3))*60;
  };
  for(const item of inserts){
    const image=mediaPath(item.imageUrl);
    if(!image||!item.enabled||clock.date<item.startDate||clock.date>item.endDate||!item.weekdays?.includes(clock.weekday))continue;
    const start=seconds(item.startTime),end=seconds(item.endTime);
    if(start<0||end<=start||clock.seconds<start||clock.seconds>=end)continue;
    const count=Math.min(100,Math.max(1,Number(item.occurrencesPerDay)||1));
    const duration=Math.min(3600,Math.max(1,Number(item.durationSeconds)||30));
    for(let i=1;i<=count;i++){
      const slot=Math.floor(start+(end-start)*i/(count+1));
      if(clock.seconds>=slot&&clock.seconds<slot+duration)return image;
    }
  }
  for(const event of agenda){
    if(event.tipo_evento!=="live"||event.data!==clock.date)continue;
    const art=mediaPath(event.artes_urls?.[4]);
    if(!art)continue;
    if(Date.parse(config.insertLiveManualUntil)>now.getTime())return art;
    const program=programs.find(item=>item.id===event.programa_id);
    const start=seconds(text(program?.horario_inicio).slice(0,5));
    if(start<=25200)continue;
    for(let i=1;i<=4;i++){
      const slot=Math.floor(25200+(start-25200)*i/5);
      if(clock.seconds>=slot&&clock.seconds<slot+30)return art;
    }
  }
  return "";
}

export function renderBroadcastXml({config,programs,presenters,logos,music,tickerTitles,agenda=[]}, now=new Date()) {
  const timezone="America/Sao_Paulo";
  const clock=onAir(programs,now,timezone);
  const {current,date}=clock;
  const pulse=resolveBroadcastAseguir(programs,now,timezone,config.aSeguirEnabled===true,config.aSeguirPulse);
  const ids=current?.apresentadores_ids?.length?current.apresentadores_ids:[current?.apresentador_id];
  const presenter=config.locutor_override ?
    presenters.find(row=>text(row.nome).toLowerCase()===text(config.locutor_override).toLowerCase()) :
    ids.map(id=>presenters.find(row=>row.id===id)).find(Boolean);
  const sponsors=logos.filter(row=>row.ativo&&!row.excluido&&(!row.data_final||row.data_final>=date)&&
    (!row.programa_id||row.programa_id===current?.id)&&mediaPath(row.logo_url));
  const sponsor=sponsors.length?sponsors[Math.floor(now.getTime()/5000)%sponsors.length]:null;
  const ticker=[text(config.ticker),config.tickerNews?text(tickerTitles):""].filter(Boolean).join("  \u2022  ");
  const background=config.useCustomAssuntoBg&&(!config.assuntoBgProgramaIds?.length||config.assuntoBgProgramaIds.includes(current?.id));
  const values={
    xml_atualizado_em:now.toISOString(),intervalo_atualizacao:"5",
    programa_nome:current?.nome,programa_logo:mediaPath(current?.selo)||mediaPath(current?.thumb)||mediaPath(current?.capa),
    programa_thumb:mediaPath(current?.thumb)||mediaPath(current?.capa)||mediaPath(current?.selo),
    programa_inicio:text(current?.horario_inicio).slice(0,5),programa_fim:text(current?.horario_fim).slice(0,5),
    programa_estudio:current?.estudio,programa_classificacao:current?.classificacao_etaria,
    musica_titulo:music?.musica,musica_artista:music?.artista,
    locutor_nome:text(config.locutor_override)||presenter?.nome,locutor_foto:mediaPath(presenter?.foto),locutor_social:presenter?.instagram,
    logo_patrocinador:mediaPath(sponsor?.logo_url),titulo:config.assunto,fundo_assunto:background?mediaPath(config.assuntoBgUrl):"",
    insert_live:insertOnAir(config,clock,now,agenda,programs),ticker,musica_atual:[music?.artista,music?.musica].filter(Boolean).join(" - "),
    aseguir_t1:pulse.t1,aseguir_t2:pulse.t2,aseguir_t3:pulse.t3,
    aseguir_expira_em:pulse.expiresAt,aseguir_proximo_disparo_em:pulse.nextTriggerAt,
  };
  const next={
    ativo:config.aSeguirEnabled?"1":"0",programa_nome:pulse.t2,nome_programa:pulse.t2,
    programa_logo:"",locutor_nome:"",locutor_foto:"",horario:pulse.t3,texto:pulse.t1,
    intervalo_atualizacao:String(config.aSeguirRefreshSeconds??60),atualizado_em:now.toISOString(),
  };
  return ['<?xml version="1.0" encoding="UTF-8"?>',"<items>","  <dados>",
    ...Object.entries(values).map(([key,value])=>`    <${key}>${escapeXml(value)}</${key}>`),
    "    <a_seguir>",
    ...Object.entries(next).map(([key,value])=>`      <${key}>${escapeXml(value)}</${key}>`),
    "    </a_seguir>","  </dados>","</items>"].join("\n");
}

export function registerBroadcastRoutes(route,db,canPublish) {
  route("get","/v1/programs/broadcast.xml",async(req,res,tenant)=>{
    const state=await db.begin("isolation level repeatable read read only",async tx=>{
      if(canPublish&&!await canPublish(tx,req,tenant))return false;
      const [stored]=await tx`SELECT data FROM housemix_commercial_records
        WHERE tenant_id=${tenant} AND domain='broadcast' AND NOT inactive LIMIT 1`;
      const row=stored??(req.get?.("x-housemix-studio-publication")==="1"?{data:{}}:null);
      if(!row)return null;
      const [programs,presenters,logos,music,titles,agenda]=await Promise.all([
        tx`SELECT id,data FROM housemix_local_programs WHERE tenant_id=${tenant} AND NOT (data ? 'deleted_at' AND data->>'deleted_at' IS NOT NULL) ORDER BY id`,
        tx`SELECT id,data FROM housemix_presenter_catalog WHERE tenant_id=${tenant}`,
        tx`SELECT data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='clients' AND NOT inactive ORDER BY id`,
        tx`SELECT data FROM housemix_local_music_state WHERE tenant_id=${tenant}`,
        row.data.tickerNews ? tx`SELECT o.source_record->>'tickertitulos' AS value
          FROM housemix_local_script_sources o
          JOIN housemix_local_scripts s ON s.tenant_id=o.tenant_id AND s.id=o.script_id
          JOIN housemix_local_script_revisions r ON r.tenant_id=s.tenant_id AND r.script_id=s.id AND r.version=s.version
          WHERE o.tenant_id=${tenant} AND o.applied_version<=s.version
            AND coalesce(r.data->>'inactive','false')='false'
            AND (${row.data.tickerNewsRoteiroId||null}::text IS NULL OR s.id::text=${row.data.tickerNewsRoteiroId||null})
            AND jsonb_typeof(o.source_record->'tickertitulos')='string'
          ORDER BY r.data->>'airDate' DESC NULLS LAST, o.applied_version DESC,s.id LIMIT 1` : [],
        tx`SELECT data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='agenda' AND NOT inactive
          AND data->>'tipo_evento'='live' AND data->>'data'=to_char(now() AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD')
          ORDER BY id`,
      ]);
      return {config:row.data,programs:programs.map(p=>({...p.data,id:p.id})),presenters:presenters.map(p=>({...p.data,id:p.id})),
        logos:logos.map(p=>p.data),music:music[0]?.data,tickerTitles:titles[0]?.value,agenda:agenda.map(row=>row.data)};
    });
    if(state===false)return res.status(409).json({error:"station_authority_frozen"});
    if(!state)return res.status(404).json({error:"broadcast_not_configured"});
    return res.type("application/xml").send(renderBroadcastXml(state));
  });
}
