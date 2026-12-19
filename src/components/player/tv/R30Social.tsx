import {Heart,Plus,Minus} from "lucide-react";
import OttArtwork from "./OttArtwork";
import {useState,useRef,useLayoutEffect} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {playerSupabase} from "@/integrations/supabase/playerClient";
import {getPlayerSessionUserId} from "@/lib/playerSession";

type Scope={owner:string;user:string};
export type Song={titulo:string;artista:string;capa:string|null;videoId?:string};
type Row={profile_id:string;nome:string;avatar_url?:string;points:number};
type Relationship={requester_id:string;recipient_id:string;status:string};

const db=playerSupabase as any;
function guard(user:string){
 if(!user||getPlayerSessionUserId()!==user)throw Error("Sessão alterada");
}
export function songKey(song:Song){
 return [song.artista,song.titulo].map(v=>v.trim().toLocaleLowerCase("pt-BR")).join("\u001f");
}
export function playlist(rows:Array<Song & {musica?:string;title?:string}>){
 const seen=new Set<string>();
 const result:Song[]=[];
 for(const row of rows){
  const song={...row,titulo:row.titulo||row.musica||row.title||""};
  if(!song.artista?.trim()||!song.titulo.trim()||seen.has(songKey(song)))continue;
  seen.add(songKey(song));result.push(song);
  if(result.length===10)break;
 }
 return result;
}
const topKey=({owner,user}:Scope)=>["ott-top10",owner,user];
export function useTop(scope:Scope){
 return useQuery<Song[]>({queryKey:topKey(scope),enabled:!!scope.owner&&!!scope.user,
  queryFn:async({signal})=>{
   guard(scope.user);
   const {data,error}=await db.rpc("nexo_v24_top10_list",{p_radio:scope.owner}).abortSignal(signal);
   if(error||!Array.isArray(data))throw Error();
   guard(scope.user);
   return playlist(data);
  },staleTime:10000,retry:false,refetchOnWindowFocus:true,refetchOnReconnect:true});
}

export function TopSelection({owner,user,likes,onUnlike,unlikeBusy}:Scope & {likes:Array<{id?:string;titulo?:string;musica?:string;artista?:string;capa?:string}>;onUnlike?:(id:string)=>void;unlikeBusy?:boolean}){
 const client=useQueryClient();
 const {data:top,isError}=useTop({owner,user});
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const current=top??[];
 const rail=useRef<HTMLDivElement>(null),locked=useRef(false);
 const drag=useRef<string|null>(null);const [dragging,setDragging]=useState<string|null>(null),[dropOn,setDropOn]=useState<string|null>(null);
 const reorderMotion=useRef<Map<string,DOMRect>|null>(null);
 useLayoutEffect(()=>{const before=reorderMotion.current;reorderMotion.current=null;if(!before||!rail.current||window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)return;for(const el of Array.from(rail.current.querySelectorAll<HTMLElement>("[data-song-key]"))){const old=before.get(el.dataset.songKey||"");if(!old)continue;const now=el.getBoundingClientRect();el.animate?.([{transform:`translateX(${old.left-now.left}px)`},{transform:"translateX(0)"}],{duration:330,easing:"ease-out"});}},[top]);
 async function move(from:string,to:string){
  if(locked.current||!top||from===to)return;const a=top.findIndex(s=>songKey(s)===from),b=top.findIndex(s=>songKey(s)===to);if(a<0||b<0)return;
  locked.current=true;setBusy(true);setMessage("");const next=[...top];const [song]=next.splice(a,1);next.splice(b,0,song);const key=topKey({owner,user});
  const capture=()=>new Map(Array.from(rail.current?.querySelectorAll<HTMLElement>("[data-song-key]")||[]).map(el=>[el.dataset.songKey||"",el.getBoundingClientRect()]));
  try{guard(user);await client.cancelQueries({queryKey:key});guard(user);reorderMotion.current=capture();client.setQueryData(key,next);
   const {data,error}=await db.rpc("nexo_v24_top10_mutate",{p_radio:owner,p_action:"reorder",p_song:{...song,position:b+1,expected:top.map(s=>({titulo:s.titulo,artista:s.artista}))}});
   if(error||!Array.isArray(data))throw error||Error();guard(user);const actual=playlist(data);if(actual.map(songKey).join("\n")!==next.map(songKey).join("\n"))throw Error("Ordem não confirmada");client.setQueryData(key,actual);
  }catch(error){reorderMotion.current=capture();client.setQueryData(key,top);void client.invalidateQueries({queryKey:key});console.warn("[Top 10] reorder",error);setMessage(String((error as {message?:string})?.message||"").includes("order_changed")?"A playlist mudou em outro dispositivo. Tente novamente com a ordem atualizada.":"Não foi possível salvar a nova ordem. Verifique se a atualização SQL foi aplicada ao servidor.");}finally{locked.current=false;setBusy(false)}
 }
 const flight=useRef<{source:DOMRect;image:string|null;before:Map<string,DOMRect>;last?:HTMLElement}|null>(null);
 useLayoutEffect(()=>{
  const motion=flight.current;if(!motion||!rail.current)return;flight.current=null;
  if(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches||!Element.prototype.animate)return;
  const first=rail.current.querySelector<HTMLElement>(".r03-top10-art");if(!first)return;
  first.scrollIntoView?.({block:"nearest",inline:"nearest",behavior:"instant" as ScrollBehavior});
  const target=first.getBoundingClientRect();
  for(const el of Array.from(rail.current.querySelectorAll<HTMLElement>("[data-song-key]"))){const old=motion.before.get(el.dataset.songKey||"");if(old){const now=el.getBoundingClientRect();el.animate([{transform:`translate(${old.left-now.left}px,${old.top-now.top}px)`},{transform:"translate(0,0)"}],{duration:520,easing:"cubic-bezier(.2,.75,.2,1)"});}}
  const ghost=document.createElement("div");ghost.className="r05-flying-cover";Object.assign(ghost.style,{position:"fixed",left:motion.source.left+"px",top:motion.source.top+"px",width:motion.source.width+"px",height:motion.source.height+"px",zIndex:"9999",pointerEvents:"none",overflow:"hidden",borderRadius:"16px",background:"#18181a"});
  if(motion.image){const img=document.createElement("img");img.src=motion.image;Object.assign(img.style,{width:"100%",height:"100%",objectFit:"cover"});ghost.append(img);}
  document.body.append(ghost);const animation=ghost.animate([{transform:"translate(0,0) scale(1)",opacity:1},{transform:`translate(${target.left-motion.source.left+(target.width-motion.source.width)/2}px,${target.top-motion.source.top+(target.height-motion.source.height)/2}px) scale(${target.width/Math.max(1,motion.source.width)})`,opacity:1,offset:.88},{opacity:0}],{duration:650,easing:"cubic-bezier(.2,.75,.2,1)",fill:"forwards"});animation.finished.then(()=>ghost.remove(),()=>ghost.remove());
  first.animate([{opacity:0},{opacity:0,offset:.75},{opacity:1}],{duration:650});
  if(motion.last){const el=motion.last;document.body.append(el);el.animate([{opacity:1,transform:"translateX(0)"},{opacity:0,transform:"translateX(80px)"}],{duration:500,fill:"forwards"}).finished.then(()=>el.remove(),()=>el.remove());}
 },[top]);
 async function change(song:Song,action:"add"|"remove",source?:HTMLElement){
  if(locked.current||busy||(action==="add"&&(!top||top.some(t=>songKey(t)===songKey(song)))))return;
  locked.current=true;setBusy(true);setMessage("");
  const origin=source?.closest<HTMLElement>(".r04-liked-card");
  const cards=Array.from(rail.current?.querySelectorAll<HTMLElement>("[data-song-key]")||[]);
  const before=new Map(cards.map(el=>[el.dataset.songKey||"",el.getBoundingClientRect()]));
  let last:HTMLElement|undefined;
  if(action==="add"&&current.length===10&&cards.length===10){const el=cards[9];const b=el.getBoundingClientRect();last=el.cloneNode(true) as HTMLElement;last.removeAttribute("data-song-key");last.setAttribute("aria-hidden","true");last.inert=true;Object.assign(last.style,{position:"fixed",left:b.left+"px",top:b.top+"px",width:b.width+"px",height:b.height+"px",zIndex:"9998",pointerEvents:"none",background:"#161616",borderRadius:"12px",overflow:"hidden"});}
  const motion=origin?{source:origin.getBoundingClientRect(),image:song.capa,before,last}:null;
  try{
   guard(user);
   const key=topKey({owner,user});
   await client.cancelQueries({queryKey:key});
   guard(user);
   const {data,error}=await db.rpc("nexo_v24_top10_mutate",{p_radio:owner,p_action:action==="add"?"prepend":action,p_song:song});
   if(error||!Array.isArray(data))throw error||Error();
   guard(user);const result=playlist(data);
   if(action==="add"&&songKey(result[0]||{titulo:"",artista:"",capa:null})!==songKey(song))throw Error("Ordem não confirmada");
   if(action==="add")flight.current=motion;
   client.setQueryData(key,result);
   setMessage(action==="add"?"Música adicionada.":"Música retirada da playlist.");
  }catch(error){flight.current=null;setMessage(String((error as {message?:string})?.message||"").includes("invalid_request")?"A nova função do Top 10 precisa ser habilitada no servidor.":"Não foi possível atualizar seu Top 10.")}
  finally{locked.current=false;setBusy(false)}
 }
 const unique=new Map<string,Song & {id?:string}>();
 likes.forEach(like=>{
  const song={titulo:like.titulo||like.musica||"",artista:like.artista||"",capa:like.capa||null};
  if(song.titulo&&song.artista)unique.set(songKey(song),{...song,id:like.id});
 });
 return <div className="r30-social"><h2>Seu Top 10</h2>
  <div ref={rail} className="r03-top10" aria-label="Seu Top 10">{current.map((song,i)=><article key={songKey(song)} data-song-key={songKey(song)} draggable={!busy} data-dragging={dragging===songKey(song)} data-drop={dropOn===songKey(song)&&dragging!==dropOn} onDragStart={e=>{if(busy||(e.target as HTMLElement).closest("button")){e.preventDefault();return;}drag.current=songKey(song);setDragging(drag.current);e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",drag.current);}} onDragOver={e=>{if(!drag.current)return;e.preventDefault();e.dataTransfer.dropEffect="move";setDropOn(songKey(song));}} onDrop={e=>{e.preventDefault();const from=drag.current;drag.current=null;setDragging(null);setDropOn(null);if(from)void move(from,songKey(song));}} onDragEnd={()=>{drag.current=null;setDragging(null);setDropOn(null);}}>
   <div className="r03-top10-art" onDragStart={e=>{if(e.target instanceof HTMLImageElement){e.target.draggable=false;}}}><OttArtwork sources={[song.capa]}/><b className="r03-rank">#{i+1}</b>
   <button type="button" className="r03-remove" disabled={busy} onClick={()=>void change(song,"remove")} aria-label={"Retirar "+song.titulo+" do Top 10"}><Minus aria-hidden="true"/></button></div>
   <strong title={song.titulo}>{song.titulo}</strong><small title={song.artista}>{song.artista}</small></article>)}</div>
  <p role="status">{message||(!top?(isError?"Não foi possível carregar seu Top 10.":"Carregando seu Top 10…"):!current.length?"Escolha suas músicas curtidas para montar a playlist.":"")}</p>

  <div className="r04-liked-grid" aria-label="Músicas curtidas">{Array.from(unique.values()).map(({id,...song})=>{
   const inTop=current.some(t=>songKey(t)===songKey(song));
   return <article className="r04-liked-card" key={songKey(song)}>
    <OttArtwork sources={[song.capa]}/><Heart className="r04-liked-marker" fill="currentColor" aria-hidden="true"/>
    <div className="r04-liked-copy"><strong title={song.titulo}>{song.titulo}</strong><small title={song.artista}>{song.artista}</small></div>
    <div className="r04-liked-actions"><button type="button" title={inTop?"Retirar do Top 10":"Adicionar ao Top 10"} aria-label={inTop?"Retirar da playlist "+song.titulo:"Adicionar ao Top 10 "+song.titulo} disabled={busy||!top} onClick={e=>void change(song,inTop?"remove":"add",e.currentTarget)}>{inTop?<Minus/>:<Plus/>}<span>{inTop?"Retirar":"Adicionar"}</span><span className="r04-action-suffix">{inTop?"do Top 10":"ao Top 10"}</span></button>
    {id&&onUnlike&&<button type="button" title="Descurtir música" aria-label={"Descurtir "+song.titulo} disabled={!!unlikeBusy||busy} onClick={()=>onUnlike(id)}><Heart/><span>Descurtir</span><span className="r04-action-suffix">música</span></button>}</div>
   </article>;
  })}</div>
 </div>
}

export function Ranking({owner,user}:Scope){
 const client=useQueryClient();
 const key=["ott-ranking",owner,user];
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const ranking=useQuery({queryKey:key,staleTime:20000,retry:false,refetchOnWindowFocus:false,queryFn:async({signal})=>{
  guard(user);
  const [profile,privacy,scores]=await Promise.all([
   db.from("player_listener_profiles").select("id").eq("auth_user_id",user).eq("radio_user_id",owner).abortSignal(signal).maybeSingle(),
   db.rpc("nexo_v25_ranking_hidden",{p_radio:owner}).abortSignal(signal),
   db.rpc("nexo_v25_listener_ranking",{p_radio:owner}).abortSignal(signal)
  ]);
  if(profile.error||privacy.error||scores.error||!profile.data?.id)throw Error();
  const id=profile.data.id;
  const friends=await db.from("player_listener_friendships").select("requester_id,recipient_id,status").eq("radio_user_id",owner)
    .or("requester_id.eq."+id+",recipient_id.eq."+id).abortSignal(signal);
  if(friends.error)throw Error();
  guard(user);
  return {id,hidden:!!privacy.data,rows:(scores.data||[]) as Row[],friends:(friends.data||[]) as Relationship[]};
 }});
 if(!ranking.data)return ranking.isError?<button onClick={()=>void ranking.refetch()}>Tentar carregar o ranking novamente</button>:<p>Carregando ranking…</p>;
 const {id,hidden,rows,friends}=ranking.data;
 async function action(other?:string){
  if(busy||other===id)return;
  setBusy(true);setError("");
  try{
   guard(user);
   const result=other?await db.from("player_listener_friendships").insert({radio_user_id:owner,requester_id:id,recipient_id:other}):
    await db.rpc("nexo_v25_ranking_privacy",{p_radio:owner,p_hidden:!hidden});
   if(result.error)throw result.error;
   guard(user);
   await client.invalidateQueries({queryKey:key});
  }catch{setError("Não foi possível concluir a solicitação.")}
  finally{setBusy(false)}
 }
 return <div className="r30-social"><h2>Ranking de ouvintes</h2>
  <button disabled={busy} aria-pressed={hidden} onClick={()=>void action()}>{hidden?"Mostrar meu perfil no ranking":"Ocultar meu perfil do ranking"}</button>
  {error&&<p role="alert">{error}</p>}
  {rows.map((row,i)=>{
   const relation=friends.find(f=>f.requester_id===row.profile_id||f.recipient_id===row.profile_id);
   const self=id===row.profile_id;
   return <button key={row.profile_id} disabled={busy||self||!!relation||!row.profile_id} data-own={self} onClick={()=>void action(row.profile_id)}>
    <b>{i+1}º</b><img src={row.avatar_url||"/avatars/usr-default.png"} alt="" loading="lazy"/><span>{row.nome||"Ouvinte"}</span>
    <strong>★ {Number(row.points||0).toLocaleString("pt-BR")}</strong>
    {self?"Você":relation?.status==="accepted"?"Amigos":relation?"Solicitação pendente":"Adicionar amigo"}
   </button>
  })}
 </div>
}
