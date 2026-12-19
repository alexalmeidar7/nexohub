import {useEffect,useRef,useState} from "react";
import {getStationLogoFallback} from "@/lib/playerBranding";
import {OTT_BUILD_VERSION} from "./nexoOttBuildVersion";
import "./R30Guest.css";

const avatars=["/avatars/usr-default.png",...Array.from({length:8},(_,i)=>"/avatars/usr-"+(i+1)+".png")];
type Draft={nome:string;avatar_url:string};
type Props={creating?:boolean;busy?:boolean;logo?:string|null;name:string;avatar:string;editing:boolean;draft:Draft;change:(values:Partial<Draft>)=>void;
  save:()=>void;cancel:()=>void;enter:()=>void;edit:()=>void;connect:()=>void};

export function R30Guest(p:Props){
  const [leaving,setLeaving]=useState(false);
  const timer=useRef<number>();
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  const fallback=getStationLogoFallback(location.pathname.split("/")[1]);
  function start(){
    if(timer.current!==undefined)return;
    setLeaving(true);
    if(window.matchMedia("(prefers-reduced-motion:reduce)").matches)p.enter();
    else timer.current=window.setTimeout(p.enter,285);
  }
  return <section data-editing={p.editing} data-leaving={leaving} className="r30-guest-body">
    {(p.logo||fallback)&&<img className="r30-guest-logo" src={p.logo||fallback||undefined} alt="Logo da emissora"/>}
    {!p.editing?<><h1>Entre com sua conta Google para uma melhor experiência</h1>
      <div className="r30-guest-main">
        <button className="r30-circle" data-ott-initial="" onClick={start} aria-label={"Continuar como "+p.name}>
          <img src={p.avatar||avatars[0]} alt=""/>
        </button>
        <div><b>{p.name}</b><div><small>Visitante</small>
          <button disabled={leaving} aria-label="Editar perfil" onClick={p.edit}>Editar</button>
        </div>{leaving&&<span>Entrar como visitante</span>}</div>
      </div>
      <div className="r30-guest-login">
        <button className="r30-circle" id="r30-google" disabled={leaving} onClick={p.connect} aria-label="Conectar minha conta Google"><span>G</span></button>
        <label htmlFor="r30-google">Conectar minha conta</label>
      </div>
    </>:<>
      <h1>{p.creating?"Criar novo perfil":"Editar perfil"}</h1>
      <form onSubmit={e=>{e.preventDefault();if(p.draft.nome.trim())p.save()}}>
        <label htmlFor="r30-guest-name">Nome do perfil</label>
        <input id="r30-guest-name" data-ott-initial="" disabled={p.busy} placeholder="Digite o nome do perfil" value={p.draft.nome} maxLength={60} onChange={e=>p.change({nome:e.target.value})}/>
        <span>Escolher avatar</span>
        <div data-ott-scroll="">{avatars.map((avatar,i)=>
          <button type="button" key={avatar} className="r30-circle" aria-label={"Avatar "+(i+1)}
            aria-pressed={p.draft.avatar_url===avatar} onClick={()=>p.change({avatar_url:avatar})}>
            <img src={avatar} alt=""/>
          </button>)}</div>
        <div><button disabled={p.busy||!p.draft.nome.trim()}>{p.busy?"Salvando…":p.creating?"Criar perfil":"Salvar"}</button><button type="button" disabled={p.busy} onClick={p.cancel}>Cancelar</button></div>
      </form>
      <img className="r30-guest-preview" src={p.draft.avatar_url||avatars[0]} alt="Avatar selecionado"/>
    </>}
    <small>V - {OTT_BUILD_VERSION}</small>
  </section>;
}
