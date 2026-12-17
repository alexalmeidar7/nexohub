import { useEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowLeft, ChevronRight, Heart, MessageCircle, Star, UserRound, Users, Vibrate, X, Hand, Send, Check, ImagePlus, UserMinus, UserPlus, ShoppingCart, Undo2 } from "lucide-react";
import { playerSupabase } from "@/integrations/supabase/playerClient";
import { usePlayerAuth } from "@/hooks/usePlayerAuth";
import { pair19PresenterCategory } from "@/pages/pair19Mobile";
type Friend = { id: string; name: string; color: string; photo?: string; presenter?: boolean };
export type PairPresenter = { id: string; nome: string; foto?: string | null; categoria?:string; cargo?:string; ativo?:boolean };
const AVATARS = ["/avatars/usr-default.png", ...Array.from({length:8},(_,i)=>`/avatars/usr-${i+1}.png`)];
function Avatar({friend,mark}:{friend:Friend;mark?:boolean}){
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[friend.photo]);
  const image=!failed?(friend.photo||(friend.presenter?"/avatars/usr-default.png":null)):null;
  return <span className="pair11-friend-avatar" data-attention={!!mark} data-presenter={friend.presenter?"true":"false"} style={friend.presenter?undefined:{background:friend.color}}><span className="pair14-avatar-clip">{image?<img src={image} alt="" onError={e=>{if(friend.presenter&&!e.currentTarget.src.endsWith("/avatars/usr-default.png")){e.currentTarget.src="/avatars/usr-default.png";}else setFailed(true);}}/>:friend.name.slice(0,1)}</span>{mark&&<span className="pair11-shake-icon" aria-label="Chamou sua atenção"><Vibrate size={12}/></span>}</span>;
}

export function PairFriends({open,onCount,presenters=[],onAirIds=[],realFriends,preview,slug,radioId}:{open:boolean;preview:boolean;onClose:()=>void;onCount:(n:number)=>void;presenters?:PairPresenter[];onAirIds?:string[];realFriends?:(requestsOnly:boolean)=>ReactNode;slug?:string;radioId?:string}){
  const [tab,setTab]=useState<"friends"|"requests"|"messages">("friends");
  useEffect(()=>{if(!open){setTab("friends");onCount(0)}},[open,onCount]);
  const {user}=usePlayerAuth();
  const [catalog,setCatalog]=useState<PairPresenter[]>([]),[catalogError,setCatalogError]=useState("");
  const [saved,setSaved]=useState<string[]>([]),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");const saving=useRef(false);
  const scope=(radioId||"")+":"+(user?.id||"");const scopeRef=useRef(scope);scopeRef.current=scope;
  useEffect(()=>{setCatalog([]);setCatalogError("");if(!open)return;if(preview&&presenters.some(pair19PresenterCategory)){setCatalog(presenters.filter(pair19PresenterCategory));return;}if(!slug||!radioId)return;let active=true;
    void playerSupabase.functions.invoke("public-promo-data",{body:{slug}}).then(({data,error})=>{if(!active)return;if(error||!data||data.userId!==radioId||!Array.isArray(data.apresentadores)){setCatalogError("Não foi possível consultar os apresentadores.");return;}const rows=(data.apresentadores as PairPresenter[]).filter(p=>p.id&&p.nome&&p.ativo!==false&&pair19PresenterCategory(p));setCatalog(Array.from(new Map(rows.map(p=>[p.id,p])).values()));},()=>{if(active)setCatalogError("Não foi possível consultar os apresentadores.");});return()=>{active=false;};
  },[open,preview,slug,radioId]);
  useEffect(()=>{setNotice("");setSaved([]);if(!open||preview||!radioId||!user||user.is_anonymous)return;const stored=user.user_metadata?.nexo_mobile_presenter_contacts?.[radioId];if(Array.isArray(stored))setSaved(stored.filter((id:unknown)=>typeof id==="string"));},[open,preview,radioId,user?.id,user?.user_metadata]);
  const togglePresenter=async(id:string)=>{if(saving.current||busy||!catalog.some(p=>p.id===id))return;const next=saved.includes(id)?saved.filter(x=>x!==id):[...saved,id];if(preview){setSaved(next);return;}if(!radioId||!user||user.is_anonymous)return;const captured=scope;saving.current=true;setBusy(true);setNotice("");try{const {data,error}=await playerSupabase.auth.getUser();if(error||data.user?.id!==user.id||data.user.is_anonymous)throw Error();const metadata=data.user.user_metadata?.nexo_mobile_presenter_contacts;const all=metadata&&typeof metadata==="object"&&!Array.isArray(metadata)?metadata:{};const current=Array.isArray(all[radioId])?all[radioId].filter((x:unknown)=>typeof x==="string"):[];if(scopeRef.current!==captured)return;const ids=saved.includes(id)?current.filter((x:string)=>x!==id):Array.from(new Set([...current,id]));const result=await playerSupabase.auth.updateUser({data:{nexo_mobile_presenter_contacts:{...all,[radioId]:ids}}});const confirmed=result.data.user?.user_metadata?.nexo_mobile_presenter_contacts?.[radioId];if(result.error||result.data.user?.id!==user.id||!Array.isArray(confirmed)||confirmed.includes(id)!==ids.includes(id))throw Error();if(scopeRef.current===captured)setSaved(confirmed);}catch{if(scopeRef.current===captured)setNotice("Não foi possível salvar o apresentador.");}finally{saving.current=false;setBusy(false);}};
  if(!open)return null;
  return <section className="pair11-friends-page" aria-label="Friends">
    <div className="pair11-friends-title"><h2>Friends</h2></div>
    <div className="pair11-tabs" aria-label="Área Friends">
      {(["friends","requests","messages"] as const).map((value,i)=><button key={value} type="button" aria-pressed={tab===value} onClick={()=>setTab(value)}>{["Friends","Solicitações","Mensagens"][i]}</button>)}
    </div>
    {tab==="friends"&&<section className="pair13-presenters">
      <h3>Apresentadores</h3>{catalogError&&<p role="status">{catalogError}</p>}<div className="pair13-presenter-strip">
        {catalog.map(p=><button type="button" key={p.id} aria-disabled={busy} aria-pressed={saved.includes(p.id)} aria-label={(saved.includes(p.id)?"Remover ":"Adicionar ")+p.nome} onClick={()=>void togglePresenter(p.id)}>
          <span className="pair13-presenter-wrap">
            <Avatar friend={{id:p.id,name:p.nome,color:"#303036",photo:p.foto||undefined,presenter:true}}/>
            {onAirIds.includes(String(p.id))&&<span className="pair14-presenter-live">no ar</span>}<span className="pair13-add">{saved.includes(p.id)?<UserMinus size={15}/>:<UserPlus size={15}/>}</span>
          </span>
          <span className="pair13-presenter-name">{p.nome}</span>
        </button>)}
      </div>{notice&&<p role="status">{notice}</p>}{catalog.some(p=>saved.includes(p.id))&&<div className="pair19-presenter-friends"><h3>Meus apresentadores</h3><div className="pair13-presenter-strip">{catalog.filter(p=>saved.includes(p.id)).map(p=><button type="button" key={p.id} onClick={()=>void togglePresenter(p.id)} aria-label={"Remover "+p.nome}><span className="pair13-presenter-wrap"><Avatar friend={{id:p.id,name:p.nome,color:"#303036",photo:p.foto||undefined,presenter:true}}/><span className="pair13-add"><UserMinus size={15}/></span></span><span className="pair13-presenter-name">{p.nome}</span></button>)}</div></div>}
    </section>}
    {tab==="messages"?<div className="pair11-empty"><MessageCircle size={30}/><p>Mensagens privadas ainda não estão disponíveis.</p></div>:
      realFriends ? realFriends(tab==="requests") :
      <div className="pair11-empty"><Users size={32}/><p>Entre na sua conta para ver as amizades.</p></div>}
  </section>
}

export function FriendGrid({friends,marked,onView,onShake,onRemove,busy}:{
  friends:Friend[];marked:Set<string>;onView:(id:string)=>void;onShake:(id:string)=>void;onRemove:(id:string)=>void;busy:boolean
}){
  const [selected,setSelected]=useState<Friend|null>(null);
  const actionsRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(selected)actionsRef.current?.scrollIntoView?.({block:"nearest"})},[selected]);
  const sortedFriends=friends;
  return <div className="pair11-friends-content"><h3 className="pair13-friends-label">Amigos do Chat</h3><div className="pair14-friend-rows">{Array.from({length:Math.ceil(sortedFriends.length/5)},(_,i)=>sortedFriends.slice(i*5,i*5+5)).map((row,i)=><div key={i} className="pair14-friend-row"><div className="pair11-friends-grid">{row.map(f=><button type="button" key={f.id} aria-pressed={selected?.id===f.id} onClick={()=>{setSelected(prev=>prev?.id===f.id?null:f);onView(f.id);}}><Avatar friend={f} mark={marked.has(f.id)}/><span>{f.name}</span></button>)}</div>{selected&&row.some(f=>f.id===selected.id)&&<div ref={actionsRef} className="pair11-friend-actions pair14-inline-actions"><div className="pair11-selected"><strong>{selected.name}</strong><button type="button" aria-label="Fechar opções" onClick={()=>setSelected(null)}><X size={17}/></button></div><button type="button" disabled={busy} onClick={()=>onShake(selected.id)}><Vibrate size={18}/> Chamar atenção</button><button type="button" disabled={busy} onClick={()=>onRemove(selected.id)}><UserMinus size={18}/> Desfazer amizade</button></div>}</div>)}</div></div>
}

type AreaProps={initialTab?:"profile"|"likes"|"data"|"cart";cart?:ReactNode;likes?:ReactNode;radioName:string;displayName:string;avatar?:string;googleAvatar?:string;onAvatarChange:(url:string)=>Promise<void>;points:number|null;preview:boolean;registrationComplete?:boolean;children:ReactNode};
export function PairMyRadio({radioName,displayName,avatar,googleAvatar,onAvatarChange,points,preview,registrationComplete=false,children,cart,likes,initialTab="profile"}:AreaProps){
  const [tab,setTab]=useState<"profile"|"likes"|"data"|"cart">(initialTab);
  const [gallery,setGallery]=useState(false);
  const [savingAvatar,setSavingAvatar]=useState(false);
  const [avatarError,setAvatarError]=useState("");
  async function chooseAvatar(url:string){if(savingAvatar)return;setSavingAvatar(true);setAvatarError("");try{await onAvatarChange(url);setGallery(false);}catch{setAvatarError("Não foi possível salvar a foto. Tente novamente.");}finally{setSavingAvatar(false);}}
  return <div className="pair11-my-radio" data-subpage={tab} data-gallery={gallery}>
    <h2 id="pair11-my-title"><Star className="pair13-filled-star" size={19}/> Minha {radioName}</h2>
    {tab!=="profile"&&<button className="pair09-profile-back" type="button" aria-label="Voltar ao meu perfil" onClick={()=>setTab("profile")}><Undo2 size={20}/></button>}
    {tab==="profile"?<><div className="pair11-profile-hero"><div className="pair13-avatar-wrap"><div className="pair11-big-avatar">{avatar?<img key={avatar} src={avatar} alt="Sua foto"/>:<UserRound size={55}/>}</div><button type="button" className="pair13-avatar-edit" aria-label="Trocar foto do perfil" aria-expanded={gallery} onClick={()=>{setGallery(v=>!v);setAvatarError("");}}><ImagePlus size={18}/></button></div>{gallery&&<section className="pair13-avatar-gallery" aria-label="Escolher avatar"><h3>Escolha sua foto</h3><div>{googleAvatar&&<button type="button" disabled={savingAvatar} aria-label="Foto original do Google" aria-pressed={avatar===googleAvatar} onClick={()=>void chooseAvatar(googleAvatar)}><img src={googleAvatar} alt=""/><small>Google</small></button>}{AVATARS.map((url,i)=><button type="button" key={url} disabled={savingAvatar} aria-label={`Avatar ${i+1}`} aria-pressed={avatar===url} onClick={()=>void chooseAvatar(url)}><img src={url} alt=""/></button>)}</div>{avatarError&&<p role="alert">{avatarError}</p>}{savingAvatar&&<p role="status">Salvando…</p>}</section>}<div className="pair11-score"><Star size={14}/>{points===null?"—":points.toLocaleString("pt-BR")} pontos</div><h3>{displayName}</h3></div><div className="pair11-profile-links"><button type="button" onClick={()=>setTab("likes")}><Heart size={22}/><span><strong>Minhas músicas curtidas</strong><small>Suas músicas favoritas</small></span><ChevronRight size={18}/></button><button type="button" onClick={()=>setTab("data")}><UserRound size={22}/><span><strong>Meus dados cadastrais</strong><small>{preview?(registrationComplete?"Cadastro completo":"Cadastro incompleto"):"Consultar e editar seu cadastro"}</small></span>{preview&&!registrationComplete&&<i className="pair11-pending" aria-label="Cadastro incompleto"/>}<ChevronRight size={18}/></button><button type="button" onClick={()=>setTab("cart")}><ShoppingCart size={22}/><span><strong>Meu carrinho</strong><small>Seus produtos salvos</small></span><ChevronRight size={18}/></button></div></>:tab==="likes"?<div className="pair11-likes">{preview?<><small className="pair11-demo">Exemplos de músicas curtidas</small>{[{title:"Amo Noite e Dia",artist:"Jorge & Mateus"},{title:"Te Assumi pro Brasil",artist:"Matheus & Kauan"},{title:"Propaganda",artist:"Jorge & Mateus"}].map(s=><article key={s.title}><span className="pair11-song-art">♫</span><div><strong>{s.title}</strong><small>{s.artist}</small></div><Heart size={19} fill="currentColor"/></article>)}</>:likes}</div>:tab==="cart"?cart:<div className="pair11-profile-form">{children}</div>}
  </div>;
}
