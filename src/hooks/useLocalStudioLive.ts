import {useEffect,useMemo,useState} from "react";
import {findCurrentProgram, type Programa} from "@/components/OnAirWidget";
import {useLocalCommercial,type LocalProgramsRequest} from "@/hooks/useLocalCommercial";
import type {LocalLocutorSnapshot} from "@/lib/localLocutor";
import {projectLocalMusic,type LocalMusicSnapshot} from "@/lib/localMusicProjection";
import type {SceneLive} from "@/lib/sceneLayers";

const text = (value:unknown) => typeof value==="string" ? value : "";
const list = (value:unknown) => Array.isArray(value) ? value.filter(item=>typeof item==="string") as string[] : [];
type ObserveMusic = (listener:(snapshot:LocalMusicSnapshot|null)=>void)=>()=>void;

export function useLocalStudioLive(request?:LocalProgramsRequest,observeMusic?:ObserveMusic) {
  const [snapshot,setSnapshot]=useState<LocalLocutorSnapshot["programs"]>();
  const [music,setMusic]=useState<LocalMusicSnapshot|null>(null);
  const [minute,setMinute]=useState(()=>Math.floor(Date.now()/60000));
  const [assets,setAssets]=useState<Record<string,string>>({});
  const sponsors=useLocalCommercial("clients",request);
  useEffect(()=>{
    if (!request?.subscribePrograms) return;
    const off=request.subscribePrograms(value=>{
      const state=value as LocalLocutorSnapshot["programs"]|null;
      if (Array.isArray(state?.programs) && Array.isArray(state?.presenters)) setSnapshot(state);
    });
    const timer=setInterval(()=>setMinute(Math.floor(Date.now()/60000)),1000);
    return ()=>{off();clearInterval(timer);};
  },[request]);
  useEffect(()=>request&&observeMusic ? observeMusic(value=>{if(value)setMusic(value);}) : undefined,[request,observeMusic]);
  const current = useMemo(()=>{
    const date = new Date(minute*60000);
    const day=[date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,"0")).join("-");
    const schedule=(snapshot?.programs??[]).filter(({data})=>data.ativo&&!data.deleted_at&&(!data.variavel||data.data_variavel===day))
      .sort((a,b)=>Number(Boolean(b.data.variavel))-Number(Boolean(a.data.variavel)))
      .map(({id,data}):Programa=>({id,nome:text(data.nome),apresentadorId:text(data.apresentador_id),
        apresentadoresIds:list(data.apresentadores_ids),selo:text(data.selo),diasSemana:list(data.dias_semana),
        horarioInicio:text(data.horario_inicio),horarioFim:text(data.horario_fim),estudio:text(data.estudio),
        classificacaoEtaria:text(data.classificacao_etaria)}));
    return {program:findCurrentProgram(schedule)?.programa,day};
  },[snapshot,minute]);
  const {program,day}=current;
  const references=useMemo(()=>{
    const ids=[...program?.apresentadoresIds??[],program?.apresentadorId];
    const presenters=ids.filter(Boolean).map(id=>snapshot?.presenters.find(row=>text(row.id)===id))
      .filter((row):row is Record<string,unknown>=>Boolean(row));
    const logos=sponsors.rows.filter(({data})=>data.ativo&&!data.excluido&&
      (!data.programa_id||data.programa_id===program?.id)&&(!data.data_final||text(data.data_final)>=day))
      .map(({data})=>({nome:text(data.nome),reference:text(data.logo_url)}));
    return {presenters,logos};
  },[snapshot,program,sponsors.rows,day]);
  const assetKey=JSON.stringify([...new Set([program?.selo??"",...references.presenters.map(row=>text(row.foto)),...references.logos.map(logo=>logo.reference)])]
    .filter(ref=>/^\/__housemix_program_media\/[a-f0-9]{64}$/.test(ref)).sort());
  useEffect(()=>{
    if (!request) return;
    let live=true;
    void (async()=>{
      for (const ref of JSON.parse(assetKey) as string[]) {
        if (!live) return;
        try {
          const value=await request("media",ref.slice(-64));
          if(live&&typeof value==="string"&&/^data:image\/(png|jpeg|gif|webp|avif);base64,/.test(value))
            setAssets(previous=>({...previous,[ref]:value}));
        } catch {/* Keep the remaining layers available. */}
      }
    })();
    return ()=>{live=false;};
  },[request,assetKey]);
  return useMemo(()=>{
    const presenter=references.presenters[0];
    const live:SceneLive & {presenter:{nome:string;instagram:string;cargo:string}|null;programLogo:string}={
      currentProgram:program?{id:program.id,nome:program.nome,
        apresentadoresFotos:references.presenters.map(row=>assets[text(row.foto)]).filter(Boolean)}:null,
      presenter:presenter?{nome:text(presenter.nome),instagram:text(presenter.instagram),cargo:text(presenter.cargo)}:null,
      programLogo:program?assets[program.selo]??"":"",
      sponsorLogos:references.logos.filter(logo=>assets[logo.reference]).map(logo=>({nome:logo.nome,logo_url:assets[logo.reference]})),
      musicData:projectLocalMusic(music),
    };
    return live;
  },[program,references,assets,music]);
}
