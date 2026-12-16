import {useEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {useNavigate,useLocation} from "react-router-dom";
import {setTvRadioStandby} from "./tvAudio";
import "./R30Catalog.css";

type Channel={id:string;name:string;type:string;catalog_name?:string;cover_url?:string|null;
  background_url?:string|null;logo_url?:string|null;descricao?:string|null;categoria?:string;tipo_programa?:string};
export type Episode={videoId:string;title:string;thumbnail:string;published?:string;artist?:string};
export const validClip=(id:string)=>/^[a-zA-Z0-9_-]{11}$/.test(id);
export function catalogGroups(channels:Channel[]){
  const groups=new Map<string,Channel[]>();
  for(const ch of channels){
    if(ch.type!=="catalog")continue;
    const key=ch.catalog_name?.trim()||ch.name.trim()||"Catálogo";
    const group=groups.get(key)??[];
    group.push(ch);groups.set(key,group);
  }
  return [...groups].map(([name,rows])=>({name,rows}));
}
export function catalogEpisodes(rows:Channel[],videos:Record<string,Episode[]>){
  const seen=new Set<string>();
  return rows.flatMap(row=>(videos[row.id]??[]).map(v=>({...v,channelId:row.id})))
    .filter(v=>validClip(v.videoId)&&!seen.has(v.videoId)&&seen.add(v.videoId))
    .sort((a,b)=>(b.published||"").localeCompare(a.published||""));
}
function logo(row:Channel){
  return row.background_url!==row.cover_url&&row.background_url!==row.logo_url?row.background_url:null;
}
export function R30Catalog({channels,videos,detail,pick,top,owner,user,programs}:{
  channels:Channel[];videos:Record<string,Episode[]>;detail:string|null;pick:(id:string|null)=>void;
  top:ReactNode;owner?:string|null;user?:string;programs:{nome?:string;tipo_programa?:string;foto?:string;apresentadores_ids?:string[];apresentador_id?:string}[];
}){
  const navigate=useNavigate(),location=useLocation();
  const groups=useMemo(()=>catalogGroups(channels),[channels]);
  const current=groups.find(g=>g.rows[0].id===detail);
  const row=current?.rows[0];
  const episodes=current?catalogEpisodes(current.rows,videos):[];
  const [portrait,setPortrait]=useState<string|null>(null);
  useEffect(()=>{const normalize=(v:string)=>v.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();const name=normalize(current?.name||"");const match=name?programs.find(p=>normalize(p.nome||"")===name):undefined;setPortrait(match?.foto||null)},[current?.name,programs]);
  const ref=useRef<HTMLElement>(null),last=useRef<string>("top");
  useEffect(()=>{
    const root=ref.current;
    const candidates=Array.from(root?.querySelectorAll("button")??[]);
    const next=candidates.find(b=>b.dataset.group===last.current)??candidates[0];
    next?.focus({preventScroll:true});
    // Focus without moving the document or the TV frame during the entrance transition.
    const rail=next?.closest<HTMLElement>("[data-ott-scroll]");
    if(next&&rail){const a=next.getBoundingClientRect(),b=rail.getBoundingClientRect();const pad=16;if(a.left<b.left+pad)rail.scrollLeft+=a.left-b.left-pad;else if(a.right>b.right-pad)rail.scrollLeft+=a.right-b.right+pad;}
    if(detail)last.current=detail;
  },[detail,episodes.length>0]);
  const category=(name:string,ch:Channel)=>{
    const norm=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
    const n=norm(name);
    const prog=programs.find(p=>norm(p.nome||"")===n)??programs.find(p=>{
      const title=norm(p.nome||"");return title&&(n.startsWith(title+" ")||title.startsWith(n+" "));
    });
    return prog?.tipo_programa||ch.tipo_programa||ch.categoria||
      (location.pathname.includes("/positivafm/")&&n.includes("primeira hora")?"Jornalístico":"");
  };
  function play(clip:typeof episodes[number]){
    setTvRadioStandby(true);
    const query=new URLSearchParams({ch:clip.channelId,vid:clip.videoId});
    navigate(location.pathname.replace(/\/$/,"")+"/watch?"+query,{state:{
      fromPath:location.pathname,r30Catalog:{owner,user,detail,name:current?.name,episodes}
    }});
  }
  return <main ref={ref} className="r30-catalog" aria-label="On Demand">
    {!detail?<><h1>on demand</h1>
      <div className="r30-categories" data-ott-scroll="">
        <button data-group="top" aria-label="Seu Top 10" onClick={()=>pick("top")}>
          <span className="r30-cover-title"><i aria-hidden="true">10</i><small>S E U</small><strong>TOP</strong><b>10</b></span><em>Musical</em>
        </button>
        {groups.map(({name,rows:[ch]})=>{
          const brand=logo(ch),tag=category(name,ch);
          return <button key={ch.id} aria-label={name} data-group={ch.id} onClick={()=>pick(ch.id)}>
            {ch.cover_url&&<img src={ch.cover_url} alt=""/>}
            {brand?<img className="r30-catalog-logo" src={brand} alt=""/>:<b>{name}</b>}
            {tag&&<em>{tag}</em>}
          </button>;
        })}
      </div>
    </>:detail==="top"?top:row&&current?<article>{portrait&&<img className="r05-catalog-presenter" src={portrait} alt=""/>}
      {logo(row)?<img src={logo(row)!} alt={current.name}/>:<h1>{current.name}</h1>}
      <p>{row.descricao}</p><h2>Episódios</h2>
      {!episodes.length&&<div role="status">{current.rows.some(c=>!(c.id in videos))?"Não foi possível consultar os episódios. Tente novamente.":"Nenhum episódio disponível."}</div>}
      <div className="r30-episodes" data-ott-scroll="">
        {episodes.map(v=><button key={v.videoId} onClick={()=>play(v)}>
          <img src={v.thumbnail} alt="" loading="lazy"/><b>{v.title}</b>
        </button>)}
      </div>
    </article>:<div role="status">Catálogo indisponível.</div>}
  </main>;
}
