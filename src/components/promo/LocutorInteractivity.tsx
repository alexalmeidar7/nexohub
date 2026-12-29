import { stationZone } from "@/lib/stationZone";
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {Keyboard,BarChart3,Swords,MessageCircle,X,UserRound} from 'lucide-react';
import {supabase} from '@/integrations/supabase/client';
import {playerSupabase} from '@/integrations/supabase/playerClient';
import {radioChatChannelId} from '@/lib/playerRadioChatScope';
import {getBrasiliaDateTime,getActiveEnquete} from '@/lib/scheduledItemUtils';
import LocalLocutorArt from './LocalLocutorArt';
import VmixKeyboard,{type Shortcut} from './VmixKeyboard';
import type {LocalLocutorRequest,LocalLocutorSnapshot} from '@/lib/localLocutor';
type Choice={label:string;artist?:string;image?:string;votes:number|null;percent?:number|null};type Vote={id:string;title:string;date:string;start:string;end:string;choices:Choice[]};type Chat={id:string;nome:string;message:string;created_at:string;avatar_url?:string|null;reply_to_id?:string|null;cidade?:string|null;setor?:string|null;author_listener_id?:string|null};
// Owner reports return counts. Public locutor routes use the same read-only active APIs as the Player.
const validCount=(n:unknown):number|null=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:null;
const validPct=(n:unknown):number|null=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=100?n:null;
async function activeVote(owner:string,kind:'poll'|'battle'):Promise<Vote|null>{
 const {today,currentTime}=getBrasiliaDateTime();
 const report=await (supabase.rpc as any)('housemix_interaction_vote_report',{p_radio_id:owner,p_kind:kind,p_start:today,p_end:today});
 if(!report.error&&Array.isArray(report.data))return getActiveEnquete((report.data as Vote[]).map(r=>({...r,data_enquete:r.date,horario_inicio:r.start,horario_fim:r.end})),today,currentTime);
 if(kind==='poll'){
  const params=new URLSearchParams({uid:owner,date:today,time:currentTime});
  const result=await playerSupabase.functions.invoke(`public-cenario-data?${params}`,{method:'GET'});
  if(result.error||!Array.isArray(result.data?.enquetes))throw result.error||Error('Enquete indisponível');
  const active=getActiveEnquete(result.data.enquetes as Array<{id:string;pergunta:string;data_enquete:string;horario_inicio:string;horario_fim:string;resposta1?:string;resposta2?:string;resposta3?:string;resposta4?:string}>,today,currentTime);
  if(!active)return null;
  const labels=[active.resposta1,active.resposta2,active.resposta3,active.resposta4].filter((x):x is string=>typeof x==='string'&&!!x.trim());
  const votes=await (playerSupabase.rpc as any)('get_player_poll_results',{p_poll_id:active.id});
  const counts=!votes.error&&Array.isArray(votes.data?.counts)?votes.data.counts:[];
  return {id:active.id,title:active.pergunta,date:active.data_enquete,start:active.horario_inicio,end:active.horario_fim,choices:labels.map((label,i)=>({label,votes:validCount(counts[i])}))};
 }
 const result=await (playerSupabase.rpc as any)('nexo_tv_active_battle_v24',{p_radio_id:owner});
 if(result.error)throw result.error;const b=result.data;if(!b)return null;
 return {id:b.id,title:`${b.artista1_musica} × ${b.artista2_musica}`,date:b.data_batalha,start:b.horario_inicio,end:b.horario_fim,choices:[1,2].map(i=>({label:String(b[`artista${i}_musica`]||''),artist:String(b[`artista${i}_nome`]||''),image:b[`artista${i}_imagem`],votes:null,percent:validPct(b[`artista${i}_porcentagem`])}))};
}
/** Poll and battle of this moment in the station's database, the same rule as the XML files. The votes kept with them, when there are any. */
export function localActiveVote(rows:LocalLocutorSnapshot['polls'],kind:'poll'|'battle',clock=getBrasiliaDateTime()):Vote|null{
 const text=(v:unknown)=>typeof v==='string'?v.trim():'';
 const active=getActiveEnquete((rows??[]).map(({id,data})=>({...data,id,data_enquete:text(data.data_enquete)||text(data.data_batalha),horario_inicio:text(data.horario_inicio),horario_fim:text(data.horario_fim)} as Record<string,unknown>&{id:string;data_enquete:string;horario_inicio:string;horario_fim:string})),clock.today,clock.currentTime);
 if(!active)return null;
 const counts=Array.isArray(active._historyCounts)?active._historyCounts:[],base={id:active.id,date:active.data_enquete,start:active.horario_inicio,end:active.horario_fim};
 if(kind==='poll')return {...base,title:text(active.pergunta),choices:[1,2,3,4].flatMap(i=>text(active[`resposta${i}`])?[{label:text(active[`resposta${i}`]),votes:validCount(counts[i-1])}]:[])};
 return {...base,title:`${text(active.artista1_musica)} × ${text(active.artista2_musica)}`,choices:[1,2].map(i=>({label:text(active[`artista${i}_musica`]),artist:text(active[`artista${i}_nome`]),image:text(active[`artista${i}_imagem`]),votes:validCount(counts[i-1]),percent:validPct(active[`artista${i}_porcentagem`])}))};
}
function ChatAvatar({url}:{url?:string|null}){const [failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[url]);return <span className="nexo-locutor-chat-avatar">{url&&!failed&&/^https?:\/\//i.test(url)?<img src={url} alt="" onError={()=>setFailed(true)}/>:<UserRound size={19} aria-hidden="true"/>}</span>}
export default function LocutorInteractivity({owner,shortcuts,preview=false,local,keys,update,exit}:{owner:string|null;shortcuts:ReactNode;keys?:Shortcut[];preview?:boolean;local?:{request:LocalLocutorRequest;polls:LocalLocutorSnapshot['polls'];battles:LocalLocutorSnapshot['battles']};update?:ReactNode;exit?:ReactNode}){
 const [panel,setPanel]=useState<'keyboard'|'poll'|'battle'|'chat'|null>(null);const [board,setBoard]=useState(false);const [poll,setPoll]=useState<Vote|null>(null),[battle,setBattle]=useState<Vote|null>(null),[voteError,setVoteError]=useState(false);const [messages,setMessages]=useState<Chat[]>([]),[unread,setUnread]=useState(0),[chatError,setChatError]=useState(false);const panelRef=useRef(panel);panelRef.current=panel;const bottom=useRef<HTMLDivElement>(null);
 const request=local?.request,polls=local?.polls,battles=local?.battles;
 useEffect(()=>{if(!request)return;const read=()=>{setPoll(localActiveVote(polls,'poll'));setBattle(localActiveVote(battles,'battle'));};read();const timer=setInterval(read,10000);return()=>clearInterval(timer)},[request,polls,battles]);
 // Chat of the station's own database.
 useEffect(()=>{if(!request)return;let alive=true,timer:ReturnType<typeof setTimeout>,last='';const refresh=async()=>{try{const page=await request('interactivity',{method:'GET',path:'/chat'}) as {rows:{id:string;display_name:string;message:string;created_at:string;reply_to_id?:string|null}[]};if(!alive)return;const news=last?page.rows.findIndex(m=>m.id===last):page.rows.length-1;if(last&&panelRef.current!=='chat')setUnread(n=>n+page.rows.length-1-news);last=page.rows.at(-1)?.id??'';setMessages(page.rows.map(({display_name,...m})=>({...m,nome:display_name})));setChatError(false)}catch{if(alive)setChatError(true)}finally{if(alive)timer=setTimeout(refresh,8000)}};void refresh();return()=>{alive=false;clearTimeout(timer)}},[request]);
 useEffect(()=>{if(request)return;setPoll(null);setBattle(null);setVoteError(false);if(!owner||preview)return;let alive=true;let timer:ReturnType<typeof setTimeout>;const refresh=async()=>{try{const results=await Promise.all([activeVote(owner,'poll'),activeVote(owner,'battle')]);if(alive){setPoll(results[0]);setBattle(results[1]);setVoteError(false)}}catch{if(alive)setVoteError(true)}finally{if(alive)timer=setTimeout(refresh,10000)}};void refresh();return()=>{alive=false;clearTimeout(timer)}},[owner,preview,request]);
 useEffect(()=>{if(request)return;setMessages([]);setUnread(0);setChatError(false);const channel=radioChatChannelId(owner);if(!channel||preview)return;let alive=true;let timer:ReturnType<typeof setTimeout>;let initialized=false;const seen=new Set<string>();const refresh=async()=>{try{const {data,error}=await supabase.from('player_chat_messages').select('id,nome,message,created_at,avatar_url,reply_to_id,cidade,author_listener_id').eq('channel_id',channel).gte('created_at',new Date(Date.now()-86400000).toISOString()).order('created_at',{ascending:false}).limit(50);if(error)throw error;if(!alive)return;const list=(data||[]) as unknown as Chat[];const ids=Array.from(new Set(list.map(m=>m.author_listener_id).filter((id):id is string=>!!id)));if(ids.length){const profiles=await supabase.from('player_listener_profiles').select('id,cidade,setor,avatar_url').eq('radio_user_id',owner!).in('id',ids);if(!alive)return;if(!profiles.error){const map=new Map((profiles.data||[]).map(p=>[p.id,p]));for(const m of list){const p=m.author_listener_id?map.get(m.author_listener_id):undefined;if(p){m.cidade=p.cidade||m.cidade;m.setor=p.setor;m.avatar_url=p.avatar_url||m.avatar_url}}}}const count=list.filter(m=>!seen.has(m.id)).length;list.forEach(m=>seen.add(m.id));if(initialized&&count&&panelRef.current!=='chat')setUnread(n=>n+count);initialized=true;setMessages(list.reverse());setChatError(false)}catch{if(alive)setChatError(true)}finally{if(alive)timer=setTimeout(refresh,5000)}};void refresh();return()=>{alive=false;clearTimeout(timer)}},[owner,preview,request]);
 useEffect(()=>{if(panel==='chat'){setUnread(0);bottom.current?.scrollIntoView({block:'nearest'})}},[panel,messages]);
 const toggle=(v:typeof panel)=>{if(!preview)setPanel(p=>p===v?null:v)};const active=panel==='poll'?poll:battle;const total=active&&active.choices.every(c=>c.votes!==null)?active.choices.reduce((s,c)=>s+(c.votes??0),0):null;
 const percent=(c:Choice)=>total!==null&&c.votes!==null?(total?100*c.votes/total:0):c.percent??null;
 return <div className="nexo-locutor-footer"><div className="nexo-locutor-footer-inner">
 <button type="button" onClick={()=>{if(board){setBoard(false);return;}toggle('keyboard');}} aria-expanded={panel==='keyboard'||board}><Keyboard size={17}/>Atalhos teclado</button>
 <button type="button" disabled={!poll||voteError} onClick={()=>toggle('poll')} aria-expanded={panel==='poll'} title={voteError?'Consulta de votação indisponível':undefined}><BarChart3 size={17}/>Enquete{poll&&!voteError&&<span className="nexo-live-vote-dot" aria-label="Enquete no ar"/>}</button>
 <button type="button" disabled={!battle||voteError} onClick={()=>toggle('battle')} aria-expanded={panel==='battle'} title={voteError?'Consulta de votação indisponível':undefined}><Swords size={17}/>Batalha Musical{battle&&!voteError&&<span className="nexo-live-vote-dot" aria-label="Batalha no ar"/>}</button>
 <span className="nexo-locutor-right">{update}
 <button type="button" className="nexo-locutor-chat-button" onClick={()=>toggle('chat')} aria-expanded={panel==='chat'}><MessageCircle size={17}/>Chat{unread>0&&<b className="nexo-locutor-unread">{unread}</b>}</button>
 {exit}</span>
 {board&&request&&keys&&<VmixKeyboard shortcuts={keys} owner={owner??'locutor'} request={request} onList={()=>{setBoard(false);setPanel('keyboard');}} onClose={()=>setBoard(false)}/>}
 {panel&&<section className={`nexo-locutor-panel ${panel==='chat'?'nexo-locutor-chat-panel':''}`} aria-label={panel==='chat'?'Chat ao vivo':'Interatividade'}><header><strong>{panel==='keyboard'?'Atalhos personalizados':panel==='chat'?'Chat ao vivo':panel==='poll'?'Enquete':'Batalha Musical'}</strong><span className="nexo-locutor-panel-actions">{panel==='keyboard'&&request&&keys&&<button type="button" onClick={()=>{setPanel(null);setBoard(true);}}><Keyboard size={16}/>Teclado</button>}<button type="button" onClick={()=>setPanel(null)} aria-label="Fechar"><X size={16}/></button></span></header><div className="nexo-locutor-panel-body">
 {panel==='keyboard'?shortcuts:panel==='chat'?<>{chatError&&<p>Não foi possível consultar o chat.</p>}{!chatError&&!messages.length&&<p>Aguardando mensagens.</p>}{messages.map(m=><article key={m.id} className="nexo-locutor-message"><ChatAvatar url={m.avatar_url}/><div className="nexo-locutor-message-content"><div className="nexo-locutor-message-heading"><strong>{m.nome}</strong><time dateTime={m.created_at}>{new Date(m.created_at).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',timeZone: stationZone()})} · {new Date(m.created_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone: stationZone()})}</time></div>{(m.cidade||m.setor)&&<small className="nexo-locutor-message-location">{[m.cidade,m.setor].filter(Boolean).join(' / ')}</small>}{m.reply_to_id&&<small className="block">Resposta</small>}<p>{m.message}</p></div></article>)}<div ref={bottom}/></>:voteError?<p>Não foi possível consultar os votos.</p>:active?<><h3>{active.title}</h3><p>{total===null?"Total de votos indisponível":`${total} votos`}</p>{active.choices.map((c,i)=><div key={i} className="nexo-locutor-choice">{c.image&&(request&&!/^https?:/.test(c.image)?<LocalLocutorArt request={request} src={c.image} alt="" className="nexo-locutor-choice-image"/>:<img src={c.image} alt=""/>)}<div><strong>{c.label}{c.artist&&` — ${c.artist}`}</strong><p>{c.votes===null?"Votos: —":`${c.votes} votos`} · {percent(c)===null?"—":`${percent(c)!.toLocaleString("pt-BR",{maximumFractionDigits:1})}%`}</p><div className="nexo-locutor-vote-track"><i style={{width:`${percent(c)??0}%`}}/></div></div></div>)}</>:<p>Votação encerrada.</p>}
 </div></section>}
 </div></div>
}
