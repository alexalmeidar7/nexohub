import {useEffect,useRef,useState,type ReactNode} from 'react';
import {Keyboard,BarChart3,Swords,MessageCircle,X} from 'lucide-react';
import {supabase} from '@/integrations/supabase/client';
import {playerSupabase} from '@/integrations/supabase/playerClient';
import {radioChatChannelId} from '@/lib/playerRadioChatScope';
import {getBrasiliaDateTime,getActiveEnquete} from '@/lib/scheduledItemUtils';
type Choice={label:string;artist?:string;image?:string;votes:number|null;percent?:number|null};type Vote={id:string;title:string;date:string;start:string;end:string;choices:Choice[]};type Chat={id:string;nome:string;message:string;created_at:string;avatar_url?:string|null;reply_to_id?:string|null};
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
export default function LocutorInteractivity({owner,shortcuts,preview=false}:{owner:string|null;shortcuts:ReactNode;preview?:boolean}){
 const [panel,setPanel]=useState<'keyboard'|'poll'|'battle'|'chat'|null>(null);const [poll,setPoll]=useState<Vote|null>(null),[battle,setBattle]=useState<Vote|null>(null),[voteError,setVoteError]=useState(false);const [messages,setMessages]=useState<Chat[]>([]),[unread,setUnread]=useState(0),[chatError,setChatError]=useState(false);const panelRef=useRef(panel);panelRef.current=panel;const bottom=useRef<HTMLDivElement>(null);
 useEffect(()=>{setPoll(null);setBattle(null);setVoteError(false);if(!owner||preview)return;let alive=true;let timer:ReturnType<typeof setTimeout>;const refresh=async()=>{try{const results=await Promise.all([activeVote(owner,'poll'),activeVote(owner,'battle')]);if(alive){setPoll(results[0]);setBattle(results[1]);setVoteError(false)}}catch{if(alive)setVoteError(true)}finally{if(alive)timer=setTimeout(refresh,10000)}};void refresh();return()=>{alive=false;clearTimeout(timer)}},[owner,preview]);
 useEffect(()=>{setMessages([]);setUnread(0);setChatError(false);const channel=radioChatChannelId(owner);if(!channel||preview)return;let alive=true;let timer:ReturnType<typeof setTimeout>;let initialized=false;const seen=new Set<string>();const refresh=async()=>{try{const {data,error}=await supabase.from('player_chat_messages').select('id,nome,message,created_at,avatar_url,reply_to_id').eq('channel_id',channel).gte('created_at',new Date(Date.now()-86400000).toISOString()).order('created_at',{ascending:false}).limit(50);if(error)throw error;if(!alive)return;const list=(data||[]) as unknown as Chat[];const count=list.filter(m=>!seen.has(m.id)).length;list.forEach(m=>seen.add(m.id));if(initialized&&count&&panelRef.current!=='chat')setUnread(n=>n+count);initialized=true;setMessages(list.reverse());setChatError(false)}catch{if(alive)setChatError(true)}finally{if(alive)timer=setTimeout(refresh,5000)}};void refresh();return()=>{alive=false;clearTimeout(timer)}},[owner,preview]);
 useEffect(()=>{if(panel==='chat'){setUnread(0);bottom.current?.scrollIntoView({block:'nearest'})}},[panel,messages]);
 const toggle=(v:typeof panel)=>{if(!preview)setPanel(p=>p===v?null:v)};const active=panel==='poll'?poll:battle;const total=active&&active.choices.every(c=>c.votes!==null)?active.choices.reduce((s,c)=>s+(c.votes??0),0):null;
 const percent=(c:Choice)=>total!==null&&c.votes!==null?(total?100*c.votes/total:0):c.percent??null;
 return <div className="nexo-locutor-footer"><div className="nexo-locutor-footer-inner">
 <button type="button" onClick={()=>toggle('keyboard')} aria-expanded={panel==='keyboard'}><Keyboard size={17}/>Atalhos teclado</button>
 <button type="button" disabled={!poll||voteError} onClick={()=>toggle('poll')} aria-expanded={panel==='poll'} title={voteError?'Consulta de votação indisponível':undefined}><BarChart3 size={17}/>Enquete{poll&&!voteError&&<span className="nexo-live-vote-dot" aria-label="Enquete no ar"/>}</button>
 <button type="button" disabled={!battle||voteError} onClick={()=>toggle('battle')} aria-expanded={panel==='battle'} title={voteError?'Consulta de votação indisponível':undefined}><Swords size={17}/>Batalha Musical{battle&&!voteError&&<span className="nexo-live-vote-dot" aria-label="Batalha no ar"/>}</button>
 <button type="button" className="nexo-locutor-chat-button" onClick={()=>toggle('chat')} aria-expanded={panel==='chat'}><MessageCircle size={17}/>Chat{unread>0&&<b className="nexo-locutor-unread">{unread}</b>}</button>
 {panel&&<section className={`nexo-locutor-panel ${panel==='chat'?'nexo-locutor-chat-panel':''}`} aria-label={panel==='chat'?'Chat ao vivo':'Interatividade'}><header><strong>{panel==='keyboard'?'Atalhos personalizados':panel==='chat'?'Chat ao vivo':panel==='poll'?'Enquete':'Batalha Musical'}</strong><button type="button" onClick={()=>setPanel(null)} aria-label="Fechar"><X size={16}/></button></header><div className="nexo-locutor-panel-body">
 {panel==='keyboard'?shortcuts:panel==='chat'?<>{chatError&&<p>Não foi possível consultar o chat.</p>}{!chatError&&!messages.length&&<p>Aguardando mensagens.</p>}{messages.map(m=><article key={m.id} className="nexo-locutor-message">{m.avatar_url&&<img src={m.avatar_url} alt=""/>}<div><strong>{m.nome}</strong> <small>{new Date(m.created_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</small>{m.reply_to_id&&<small className="block">Resposta</small>}<p>{m.message}</p></div></article>)}<div ref={bottom}/></>:voteError?<p>Não foi possível consultar os votos.</p>:active?<><h3>{active.title}</h3><p>{total===null?"Total de votos indisponível":`${total} votos`}</p>{active.choices.map((c,i)=><div key={i} className="nexo-locutor-choice">{c.image&&<img src={c.image} alt=""/>}<div><strong>{c.label}{c.artist&&` — ${c.artist}`}</strong><p>{c.votes===null?"Votos: —":`${c.votes} votos`} · {percent(c)===null?"—":`${percent(c)!.toLocaleString("pt-BR",{maximumFractionDigits:1})}%`}</p><div className="nexo-locutor-vote-track"><i style={{width:`${percent(c)??0}%`}}/></div></div></div>)}</>:<p>Votação encerrada.</p>}
 </div></section>}
 </div></div>
}
