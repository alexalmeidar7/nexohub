import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Send,Undo2} from 'lucide-react';
import {playerSupabase} from '@/integrations/supabase/playerClient';
import {recordWebChatRepair} from '@/integrations/supabase/consumption';
import {usePlayerAuth} from '@/hooks/usePlayerAuth';
import {radioChatChannelId} from '@/lib/playerRadioChatScope';
import './web-live-chat.css';
type Msg={id:string;nome:string;message:string;created_at:string;avatar_url?:string|null};
export default function WebLiveChat({radioUserId,onClose}:{radioUserId?:string|null;onClose:()=>void}){
 const {user}=usePlayerAuth();const [owner,setOwner]=useState(radioUserId||null);const [rows,setRows]=useState<Msg[]>([]),[text,setText]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false);const list=useRef<HTMLDivElement>(null),follow=useRef(true);const channel=radioChatChannelId(owner);
 useEffect(()=>{let alive=true;setOwner(radioUserId||null);if(!radioUserId){const slug=location.pathname.split('/').filter(Boolean)[0];if(slug)void playerSupabase.functions.invoke('public-player-data',{body:{slug}}).then(r=>{if(alive&&!r.error&&r.data?.userId)setOwner(r.data.userId)})}return()=>{alive=false}},[radioUserId]);
 useEffect(() => {
   setRows([]);
   setLoaded(false);
   if (!channel) return;
   const controller = new AbortController();
   let running = false;
   let pendingChange = false;
   let previousRead: string | undefined;
   const load = async (source: "initial" | "realtime" | "repair" = "initial") => {
     if (controller.signal.aborted) return;
     if (running) {
       pendingChange ||= source === "realtime";
       return;
     }
     running = true;
     try {
       const { data, error } = await playerSupabase.from("player_chat_messages")
         .select("id,nome,message,created_at,avatar_url")
         .eq("channel_id", channel)
         .gte("created_at", new Date(Date.now() - 86_400_000).toISOString())
         .order("created_at", { ascending: false }).limit(60).abortSignal(controller.signal);
       if (controller.signal.aborted) return;
       if (error) throw error;
       const rows = (data || []).reverse();
       const currentRead = JSON.stringify(rows);
       if (source === "repair" && previousRead !== undefined && !pendingChange) {
         recordWebChatRepair(previousRead !== currentRead);
       }
       previousRead = currentRead;
       setLoaded(true);
       setError("");
       setRows(rows);
     } catch {
       if (!controller.signal.aborted) setError("Não foi possível carregar o chat.");
     } finally {
       running = false;
       if (pendingChange) {
         pendingChange = false;
         void load("realtime");
       }
     }
   };
   const ch = playerSupabase.channel(`web-chat-${channel}`)
     .on("postgres_changes", { event: "*", schema: "public", table: "player_chat_messages", filter: `channel_id=eq.${channel}` }, () => void load("realtime"))
     .subscribe(status => { if (status === "SUBSCRIBED") void load("realtime"); });
   void load();
   const timer = setInterval(() => void load("repair"), 5000);
   return () => {
     controller.abort();
     clearInterval(timer);
     void playerSupabase.removeChannel(ch);
   };
 }, [channel]);
 useEffect(()=>{if(follow.current&&list.current)list.current.scrollTop=list.current.scrollHeight},[rows]);
 const send=async(e:FormEvent)=>{e.preventDefault();if(!user||user.is_anonymous||busy||!text.trim()||!channel)return;setBusy(true);setError('');try{const auth=await playerSupabase.auth.getUser();if(auth.error||auth.data.user?.id!==user.id)throw Error('Sessão expirada.');const nome=String(user.user_metadata?.full_name||user.user_metadata?.name||user.email?.split('@')[0]||'Ouvinte').slice(0,100);const result=await playerSupabase.from('player_chat_messages').insert({channel_id:channel,nome,cidade:'',message:text.trim()}).select('id,nome,message,created_at,avatar_url').single();if(result.error||!result.data)throw result.error||Error('Envio não confirmado');const row=result.data;setRows(old=>[...old.filter(x=>x.id!==row.id),row].slice(-60));follow.current=true;setText('')}catch{setError('Não foi possível enviar. Tente novamente.')}finally{setBusy(false)}};
 return <aside className="ott-tv-chat nexo-web-chat" aria-label="Chat ao vivo"><div className="ott-tv-chat-top"><button className="ott-standard-back ott-tv-chat-back" type="button" onClick={onClose} aria-label="Fechar chat"><Undo2/></button></div><h2 className="ott-tv-chat-title">chat ao vivo</h2><div className="nexo-web-chat-list" ref={list} role="log" onScroll={()=>{const el=list.current;if(el)follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<60}}>{rows.map(m=><article key={m.id}><strong>{m.nome}</strong><p>{m.message}</p></article>)}{!rows.length&&<p>{loaded?'Aguardando mensagens dos ouvintes.':'Carregando mensagens…'}</p>}</div>{error&&<p role="alert">{error}</p>}{user&&!user.is_anonymous?<form onSubmit={send}><input aria-label="Digite sua mensagem" placeholder="Digite sua mensagem…" value={text} onChange={e=>setText(e.target.value)} maxLength={400}/><button aria-label="Enviar mensagem" type="submit" disabled={busy||!text.trim()||!channel}><Send size={18}/></button></form>:<p>Conecte sua conta Google para participar.</p>}</aside>
}
