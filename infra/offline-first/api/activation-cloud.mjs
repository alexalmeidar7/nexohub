import {createHash} from "node:crypto";
import {commercialDomains,operationsDomains,vmixDomains,sorteioDomains,audienceDomains,channelDomains,audienceWindowMonths,listenerFields,listenerRow,adsCategoriesId,promoScreenId,broadcastId,stationProfileRows,stationSettingsRows} from "./commercial-data.mjs";

const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
// A new station may not have a user_settings row yet. Only after a successful, complete read that
// returned no row, the local copy uses the same defaults as the cloud columns; nothing is written
// to the cloud. A failed or partial read still refuses (source/count/integrity).
export const defaultStationSettings=owner=>({user_id:owner,infomusic_excecoes:"",music_source_mode:"online",music_xml_url:""});
export const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function cloudReader({origin,apiKey,accessToken,owner,deviceId,request=fetch,report=()=>{}}){
  if(!uuid(owner)||!uuid(deviceId)||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(origin)||!accessToken)throw Error("identity");
  // step/steps: tables read so far and planned, for the overall progress of the import.
  let rows=0,bytes=0,step=0,steps=0;
  async function get(route,query,exact=false){
    const url=new URL(route,origin);
    url.search=new URLSearchParams(query);
    const res=await request(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(30000),
      headers:{apikey:apiKey,Authorization:"Bearer "+accessToken,...(exact?{Prefer:"count=exact"}:{})}});
    if(!res.ok)throw Error([401,403].includes(res.status)?"identity":res.status===429||res.status===402?"quota":"source");
    const data=await res.json();
    if(!exact)return data;
    const count=res.headers.get("content-range")?.split("/").pop();
    if(!Array.isArray(data)||!count||!/^\d+$/.test(count))throw Error("count");
    return {data,total:Number(count)};
  }
  async function identify(){
    const user=await get("/auth/v1/user",{});
    if(user.id!==owner||!user.email||!user.email_confirmed_at)throw Error("identity");
    const read=(table,q)=>get("/rest/v1/"+table,{...q,limit:"2"},true);
    const primary=await read("housemix_station_primary",{station_id:"eq."+owner,select:"device_id"});
    if(primary.total!==1||primary.data[0]?.device_id!==deviceId)throw Error("principal");
    const station=await read("empresa_config",{user_id:"eq."+owner,select:"id,user_id,nome,ativo"});
    const entity=station.data[0];
    if(station.total!==1||entity?.user_id!==owner||!uuid(entity.id)||entity.ativo!==true||!entity.nome?.trim())throw Error("station");
    return {owner,deviceId,station:entity.id,name:entity.nome,email:user.email};
  }
  async function read(table,limit,filter={user_id:"eq."+owner},order="id",select="*"){
    const items=[],ids=new Set();
    let total;
    step++;
    do{
      const page=await get("/rest/v1/"+table,{...filter,select,order:order+".asc",offset:String(items.length),limit:"500"},true);
      if(page.total>limit||total!==undefined&&total!==page.total||(!page.data.length&&items.length<page.total))throw Error("count");
      total=page.total;
      for(const row of page.data){
        if(filter.user_id&&row.user_id!==owner||!uuid(row[order])||ids.has(row[order]))throw Error("integrity");
        ids.add(row[order]);items.push(row);
        bytes+=Buffer.byteLength(JSON.stringify(row));
        if(bytes>256*1024*1024)throw Error("capacity");
      }
      rows+=page.data.length;report({phase:"source",table,done:items.length,total,rows,bytes,step,steps:Math.max(steps,step)});
    }while(items.length<total);
    if(items.length!==total)throw Error("count");
    return items;
  }
  async function snapshot(identity){
    const domainTables={...commercialDomains,...operationsDomains,...vmixDomains,...sorteioDomains,...channelDomains,
      "poll-history":"enquetes_agendadas","battle-history":"batalhas_agendadas","quiz-history":"quiz_agendados",
      teleprompters:"teleprompters","studio-images":"cenario_estudio_grupos","studio-web":"cenario_estudio_web",
      "blitz-history":"blitz_promocionais_historico"};
    // Station, settings, programs, presenters, scripts, the domains, scene TVs,
    // agenda participants and the 4 music tables; ad batches are added below.
    steps=5+Object.keys(domainTables).length+2+4;
    const [station]=await read("empresa_config",1);
    if(station?.id!==identity.station||!station.ativo)throw Error("station");
    const settingsRows=await read("user_settings",1,undefined,"user_id");
    const settingsDefault=settingsRows.length===0;
    const settings=settingsRows[0]??defaultStationSettings(owner);
    if(settings.user_id!==owner)throw Error("settings");
    const programs=await read("programas",500),presenters=await read("apresentadores",2000);
    const scripts=await read("roteiros",5000);
    for(const r of scripts){delete r.share_login;delete r.share_token;}
    const commercial={};
    for(const [key,table] of Object.entries(domainTables))commercial[key]=await read(table,5000);
    // Listeners: only the fields the draws use are requested from the cloud.
    commercial.ouvintes=(await read("ouvintes",20000,undefined,"id",listenerFields.join(","))).map(listenerRow);
    // Audience history: last 12 months only (bounded import; the cloud keeps the whole series).
    const since=new Date();since.setUTCMonth(since.getUTCMonth()-audienceWindowMonths);
    commercial["audience-history"]=await read(audienceDomains["audience-history"],20000,{user_id:"eq."+owner,created_at:"gte."+since.toISOString()});
    const groups=new Map(commercial["studio-images"].map(g=>[g.id,Object.assign(g,{tvs:[]})]));
    for(const tv of await read("cenario_estudio_tvs",10000)){
      if(!groups.has(tv.grupo_id))throw Error("integrity");
      groups.get(tv.grupo_id).tvs.push(tv);
    }
    for(const group of groups.values())group.tvs.sort((a,b)=>a.posicao-b.posicao);
    const participants=await read("agenda_participantes",50000);
    const agendas=new Map(commercial.agenda.map(a=>[a.id,Object.assign(a,{participantes:[]})]));
    for(const p of participants){
      if(!agendas.has(p.evento_id))throw Error("integrity");
      agendas.get(p.evento_id).participantes.push(p);
    }
    const categories=settings.dashboard_items?.smart_break_categories_v1,scene=settings.cenario_config;
    commercial["ads-categories"]=Array.isArray(categories)?[{id:adsCategoriesId,user_id:owner,categories}]:[];
    commercial["promo-screen"]=scene?.tela_promo_bg?[{...scene.tela_promo_bg,id:promoScreenId,user_id:owner}]:[];
    commercial.broadcast=scene?.broadcast?[{...scene.broadcast,id:broadcastId,user_id:owner}]:[];
    commercial["station-profile"]=stationProfileRows(station,owner);
    commercial["station-settings"]=settingsDefault?[]:stationSettingsRows(settings,owner);
    const adsReport=[];
    steps+=Math.ceil(commercial.campaigns.length/40);
    for(let n=0;n<commercial.campaigns.length;n+=40){
      const ids=commercial.campaigns.slice(n,n+40).map(r=>r.id);
      const events=await read("player_ads_events",100000-adsReport.length,{campaign_id:"in.("+ids.join(",")+")"});
      if(events.some(r=>!ids.includes(r.campaign_id)))throw Error("integrity");
      adsReport.push(...events);
    }
    const {user_id,infomusic_excecoes,music_source_mode,music_xml_url}=settings;
    const records=[{kind:"settings",id:owner,record:{user_id,infomusic_excecoes,music_source_mode,music_xml_url}}];
    for(const [kind,table] of Object.entries({history:"musicas_tocadas",curiosity:"infomusic",blocked:"infomusic_excecoes",shared_catalog:"music_curiosity_catalog"})){
      const data=await read(table,250000-records.length,kind==="shared_catalog"?{}:undefined);
      for(const record of data)records.push({kind,id:record.id,record});
    }
    return {station,settings,settingsDefault,program:{programs,presenters,scripts,commercial,adsReport},music:{records,sharedAvailable:true},rows,bytes};
  }
  return {identify,snapshot};
}
