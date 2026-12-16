import { useEffect, useRef, useState, type RefObject } from "react";
import { Undo2 } from "lucide-react";
import OttArtwork from "./OttArtwork";
import "./R30Panels.css";

type Hit = {id:string; title:string; subtitle:string; image?:string|null; fallbackImage?:string|null};

export function R30Search<T extends Hit>({query,change,hits,recent,select,close,input,loading}:{
  query:string;change:(q:string)=>void;hits:T[];recent:string[];select:(hit:T)=>void;
  close:()=>void;input:RefObject<HTMLInputElement>;loading:boolean;
}) {
  useEffect(()=>{input.current?.focus({preventScroll:true})},[input]);
  return <div className="r30-overlay" onPointerDown={e=>{if(e.target===e.currentTarget)close()}}>
    <section className="r30-search" role="dialog" aria-modal="true" aria-label="Buscar conteúdos">
      <div>
        <input ref={input} className="ott-home-search-input" aria-label="Buscar em tudo" placeholder="Buscar em tudo..."
          maxLength={120} autoComplete="off" value={query} onChange={e=>change(e.target.value)}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing)return;
            if(e.key==="Enter"&&hits[0]){e.preventDefault();select(hits[0])}
            if(e.key==="ArrowDown"){
              const first=e.currentTarget.closest("section")?.querySelector<HTMLButtonElement>(".r30-hits button");
              if(first){e.preventDefault();first.focus()}
            }
          }}/>
        <button aria-label="Voltar e fechar busca" onClick={close}><Undo2/></button>
      </div>
      <div className="r30-hits ott-home-search-results" data-ott-scroll="">
        {query.trim()?hits.length?hits.map(hit=>
          <button key={hit.id} onClick={()=>select(hit)}>
            <span>{(hit.image||hit.fallbackImage)&&<OttArtwork sources={[hit.image,hit.fallbackImage]}/>}</span>
            <span><b>{hit.title}</b><small>{hit.subtitle}</small></span>
          </button>):<span role="status">{loading?"Carregando…":"Nenhum conteúdo encontrado."}</span>
          :<><span>Últimas pesquisas</span>{recent.length?recent.map(term=>
            <button key={term} onClick={()=>change(term)}>{term}</button>):<span>Suas últimas pesquisas aparecem aqui.</span>}</>}
      </div>
    </section>
  </div>;
}

export function R30Confirm({station,accept,cancel}:{station?:string;accept:()=>void;cancel:()=>void}) {
  const stay=useRef<HTMLButtonElement>(null);
  const [closing,setClosing]=useState<boolean|null>(null);
  const action=useRef({accept,cancel});
  action.current={accept,cancel};
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    stay.current?.focus({preventScroll:true});
    return ()=>{if(previous?.isConnected)previous.focus({preventScroll:true})};
  },[]);
  useEffect(()=>{
    if(closing===null)return;
    const timer=setTimeout(()=>closing?action.current.accept():action.current.cancel(),
      window.matchMedia("(prefers-reduced-motion: reduce)").matches?0:180);
    return ()=>clearTimeout(timer);
  },[closing]);
  const message=station===undefined?"Faça login para uma melhor experiência.":"Deseja sair do "+station+" Play?";
  return <div className="r30-overlay r30-confirm" data-closing={closing!==null} onPointerDown={e=>{
    if(e.target===e.currentTarget&&closing===null)setClosing(false);
  }}>
    <section role="dialog" aria-modal="true" aria-label={message} data-login={station===undefined}
      onKeyDown={e=>{
        if(e.key==="Tab"){e.preventDefault();const buttons=e.currentTarget.querySelectorAll("button");
          buttons[document.activeElement===buttons[0]?1:0]?.focus()}
      }}>
      <h2>{message}</h2>
      <div>
        <button disabled={closing!==null} onClick={()=>setClosing(true)}>{station===undefined?"Conectar minha conta Google":"Sair"}</button>
        <button data-r30-cancel="" disabled={closing!==null} ref={stay} onClick={()=>setClosing(false)}>{station===undefined?"Continuar como visitante":"Vou continuar"}</button>
      </div>
    </section>
  </div>;
}

// R09: the loading frame mirrors the current Web home, not the retired TV layout.
export function R30HomeLoading(){
 return <div className="r30-loading ott-skeleton-page r09-home-loading" role="status" aria-label="Carregando informações da rádio">
   <div aria-hidden="true" className="r09-sk-header"><i className="r09-sk-logo"/><div className="r09-sk-mini"><i/><span><i/><i/></span><i className="r09-sk-play"/></div><div className="r09-sk-right"><i/><i/></div></div>
   <div aria-hidden="true" className="r09-sk-rail">{Array.from({length:5},(_,n)=><i key={n}/>)}</div>
   <div aria-hidden="true" className="r09-sk-highlights"><div className="r09-sk-track"><div className="r09-sk-card"><div className="r09-sk-program"><i/><i/><i/><i/></div><i className="r09-sk-portrait"/></div><div className="r09-sk-card r09-sk-top"><i className="r09-sk-seal"/><div className="r09-sk-song"><i/><span><i/><i/></span></div></div></div><div className="r09-sk-bars"><i/><i/></div></div>
   <i aria-hidden="true" className="r09-sk-banner"/><i aria-hidden="true" className="r09-sk-interaction"/>
 </div>;
}
