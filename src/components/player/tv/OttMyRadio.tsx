import {Ranking,TopSelection} from "./R30Social";
import {isPlayerTvApp} from "@/lib/playerTvApp";
import {useEffect,useState} from "react";
import {QRCodeSVG} from "qrcode.react";
import {Heart,Undo2,Users,UserRound,QrCode} from "lucide-react";
import {playerSupabase} from "@/integrations/supabase/playerClient";
import {getPlayerSessionUserId} from "@/lib/playerSession";
import {emitProfileChanged,onProfileChanged} from "@/lib/profileSync";
import {readNexoPoints} from "./OttNativeRewards";
import {OttSkeletonContent} from "./OttSkeleton";
import OttArtwork from "./OttArtwork";
import type {OttProfileData} from "./OttProfiles";
import "./NexoNativeParity.css";
type Song={id:string;titulo?:string;musica?:string;artista?:string;capa?:string};
type Friend={id:string;requester_id:string;recipient_id:string;requester_name?:string;recipient_name?:string;status:string};
type Props={owner?:string|null;userId:string;radioName?:string;profile:OttProfileData;profileId:string;mobileUrl:string;onClose:()=>void;onProfiles:()=>void;onEdit:()=>void;onLogout:()=>void};
export default function OttMyRadio(p:Props){
 const web=!isPlayerTvApp();
 const extra=web&&!!p.owner;
 const tabs=["Início","Amigos","Músicas curtidas",...(extra?["Top ouvintes"]:[])];
 const [tab,setTab]=useState("Início");
 const [points,setPoints]=useState<number|null>(null),[pointsLoading,setPointsLoading]=useState(true);
 const [likes,setLikes]=useState<Song[]>([]),[friends,setFriends]=useState<Friend[]>([]);
 const [loading,setLoading]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState("");
 const [friendId,setFriendId]=useState(""),[qr,setQr]=useState(false);
 const db=playerSupabase as any;
 const allowed=!!p.userId&&p.userId===getPlayerSessionUserId();
 useEffect(()=>{let live=true;setPoints(null);setPointsLoading(true);if(!p.owner||!allowed){setPointsLoading(false);return;}
  const refresh=()=>void readNexoPoints(p.owner!,p.profileId).then(value=>{if(live){setPoints(value);setPointsLoading(false);}});
  refresh();const unsub=onProfileChanged(detail=>{if(!detail.radioUserId||detail.radioUserId===p.owner)refresh();});
  return()=>{live=false;unsub();};
 },[p.owner,p.userId,p.profileId,allowed]);
 useEffect(()=>{
  let live=true,request=0;setError("");setLoading(false);setLikes([]);setFriends([]);setFriendId("");
  if(!allowed||!p.owner||tab==="Início"||tab==="Top ouvintes"||(tab==="Músicas curtidas"&&p.profileId))return;
  const load=async()=>{const seq=++request;setLoading(true);try{
   if(tab==="Músicas curtidas"){
    const {data,error}=await db.from("music_likes").select("id,titulo,musica,artista,capa").eq("user_id",p.userId).eq("radio_user_id",p.owner).order("created_at",{ascending:false}).limit(100);
    if(error)throw error;if(live&&seq===request)setLikes(data||[]);
   }else{
    const profile=await db.from("player_listener_profiles").select("id").eq("auth_user_id",p.userId).eq("radio_user_id",p.owner).maybeSingle();
    if(profile.error)throw profile.error;const id=String(profile.data?.id||"");if(!id)return;
    const {data,error}=await db.from("player_listener_friendships").select("id,requester_id,recipient_id,requester_name,recipient_name,status").eq("radio_user_id",p.owner).or(`requester_id.eq.${id},recipient_id.eq.${id}`).limit(100);
    if(error)throw error;if(live&&seq===request){setFriendId(id);setFriends(data||[]);}
   }
  }catch{if(live&&seq===request)setError("Não foi possível atualizar os dados.");}finally{if(live&&seq===request)setLoading(false);}};
  void load();const unsubscribe=onProfileChanged(detail=>{if(!detail.radioUserId||detail.radioUserId===p.owner)void load();});
  return()=>{live=false;unsubscribe();};
 },[tab,p.owner,p.userId,p.profileId,allowed]);
 const unlike=async(song:Song)=>{if(!allowed||!p.owner||busy)return;setBusy(song.id);setError("");try{const {data,error}=await db.from("music_likes").delete().eq("id",song.id).eq("radio_user_id",p.owner).eq("user_id",p.userId).select("id");if(error||!data?.length)throw Error("Não confirmado");setLikes(old=>old.filter(s=>s.id!==song.id));emitProfileChanged({userId:p.userId,radioUserId:p.owner});}catch{setError("Não foi possível remover a curtida.");}finally{setBusy("");}};
 const friendAction=async(friend:Friend,accept:boolean)=>{if(!allowed||!p.owner||!friendId||friend.recipient_id!==friendId||friend.status!=="pending"||busy)return;setBusy(friend.id);setError("");try{const table=db.from("player_listener_friendships");const query=accept?table.update({status:"accepted"}):table.delete();const {data,error}=await query.eq("id",friend.id).eq("radio_user_id",p.owner).eq("recipient_id",friendId).eq("status","pending").select("id");if(error||!data?.length)throw Error("Não confirmado");setFriends(old=>accept?old.map(f=>f.id===friend.id?{...f,status:"accepted"}:f):old.filter(f=>f.id!==friend.id));}catch{setError("Não foi possível responder à solicitação.");}finally{setBusy("");}};
 const fields=p.profileId?[["Nome",p.profile.nome]]:[["Nome completo",p.profile.nome],["E-mail",p.profile.email],["CPF",p.profile.cpf],["Data de nascimento",p.profile.data_nascimento],["WhatsApp",p.profile.whatsapp],["Sexo",p.profile.sexo],["Cidade",p.profile.cidade],["Estado",p.profile.estado],["Setor / Bairro",p.profile.setor]];
 if(!allowed)return <main className="nexo-my-radio"><p>Conecte sua conta Google para acessar Minha Rádio.</p><button aria-label="Voltar" onClick={web?p.onProfiles:p.onClose}>{web?<Undo2 size={18}/>:"Voltar"}</button></main>;
 return <main className="nexo-my-radio">
 <nav aria-label="Minha rádio"><button type="button" className={web?"r01-my-radio-back":undefined} aria-label="Voltar" onClick={web?p.onProfiles:p.onClose}><Undo2 size={18}/>{!web&&"Voltar"}</button>{tabs.map(t=><button type="button" key={t} aria-pressed={t===tab} onFocus={()=>setTab(t)} onClick={()=>setTab(t)}>{t}</button>)}{!web&&<button type="button" onClick={p.onProfiles}><UserRound size={18}/>Perfis</button>}</nav>
 <div className="nexo-my-radio-tab" key={tab} data-ott-scroll>
 {extra&&tab==="Top ouvintes"?<Ranking key={JSON.stringify([p.userId,p.owner,p.profileId])} owner={p.owner!} user={p.userId}/>:tab==="Início"?<><div className="nexo-my-radio-person"><button type="button" className="nexo-my-radio-avatar" aria-label="Editar perfil" onClick={p.onEdit}><OttArtwork sources={[p.profile.avatar_url]}/></button><div><h2>{p.profile.nome}</h2><div className="nexo-my-radio-points"><span>★</span>{pointsLoading?<span className="nexo-lote14-bone"/>:points===null?"Pontuação indisponível":points.toLocaleString("pt-BR")+" pontos"}</div>{!p.profileId&&<button type="button" onClick={p.onLogout}>Sair da conta Google</button>}</div></div>
 <h3>Dados cadastrais</h3><div className="nexo-my-radio-fields">{fields.map(([name,value])=><div key={name}><small>{name}</small><strong>{value||"Não informado"}</strong></div>)}</div>
 {!web&&<div className="nexo-my-radio-mobile"><button type="button" onClick={()=>setQr(x=>!x)} aria-expanded={qr}><QrCode size={20}/> Acessar no celular</button>{qr&&<QRCodeSVG value={p.mobileUrl} size={160} includeMargin/>}</div>}</>:
 loading?<OttSkeletonContent variant="generic"/>:tab==="Músicas curtidas"?p.profileId?<p>Curtidas individuais deste perfil ainda não estão disponíveis.</p>:(likes.length||extra)?<>{extra?<TopSelection key={p.userId+p.owner} owner={p.owner!} user={p.userId} likes={likes} unlikeBusy={!!busy} onUnlike={id=>{const song=likes.find(s=>s.id===id);if(song)void unlike(song);}}/>:<div className="nexo-my-radio-likes">{likes.map(song=><button key={song.id} type="button" disabled={busy===song.id} aria-label={"Remover curtida de "+(song.titulo||song.musica||"música")} onClick={()=>void unlike(song)}><OttArtwork sources={[song.capa]}/><Heart fill="currentColor"/><span>{song.titulo||song.musica}</span><small>{song.artista}</small></button>)}</div>}</>:<p>{error?"":"Nenhuma música curtida."}</p>:
 friends.length?<div className="nexo-my-radio-friends">{friends.map(f=><article key={f.id}><Users size={22}/><div><strong>{f.requester_id===friendId?f.recipient_name:f.requester_name}</strong><small>{f.status==="accepted"?"Amigo":f.recipient_id===friendId?"Solicitação recebida":"Solicitação enviada"}</small></div>{f.status==="pending"&&f.recipient_id===friendId&&<><button type="button" disabled={!!busy} onClick={()=>void friendAction(f,true)}>Aceitar</button><button type="button" disabled={!!busy} onClick={()=>void friendAction(f,false)}>Recusar</button></>}</article>)}</div>:<p>{error?"":"Nenhum amigo ou solicitação."}</p>}
 {error&&<p role="alert">{error}</p>}
 </div></main>;
}
