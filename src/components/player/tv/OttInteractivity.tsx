import {lyricsFor} from "./r30Media";
import {isPlayerTvApp as tvClient} from "@/lib/playerTvApp";
import { OttSkeletonContent } from "./OttSkeleton";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ListChecks, RotateCcw } from "lucide-react";
import { playerSupabase } from "@/integrations/supabase/playerClient";
import { getActiveEnquete, getBrasiliaDateTime } from "@/lib/scheduledItemUtils";
import { useParams } from "react-router-dom";
import { guestVoteToken,localListenerBase, readLocalListenerPoll } from "@/lib/localListenerPoll";
import { getPlayerSessionUserId } from "@/lib/playerSession";

import OttWeatherForecast from "./NexoTvWeatherPanel";

async function localListenerToken(slug?: string,owner?:string|null) {
 if(slug&&owner&&window.location.pathname==="/housemix-votar/"+slug)return guestVoteToken(slug,owner);
 // The marker selects a credential, never authorizes a vote. The gateway
 // verifies the bearer token and station. Avoid a cloud refresh on each poll.
 const userId=getPlayerSessionUserId() ?? (await playerSupabase.auth.getSession()).data.session?.user.id;
 if(!userId)return undefined;
 try {
  const credential=JSON.parse(sessionStorage.getItem(`housemix-listener:${slug}:${userId}`) ?? "null");
  if(credential && typeof credential.token==="string" && /^[A-Za-z0-9_-]{43}$/.test(credential.token) &&
    Date.parse(credential.expiresAt)>Date.now())return credential.token as string;
 } catch { return undefined; }
}
type Interaction = "lyrics" | "weather" | "poll" | "battle" | "quiz";
interface ScheduledPoll {
 id: string;
 pergunta: string;
 data_enquete: string;
 horario_inicio: string;
 horario_fim: string;
 resposta1?: string | null;
 resposta2?: string | null;
 resposta3?: string | null;
 resposta4?: string | null;
}

export default function OttInteractivity({ page, owner, stationSlug, title, artist, canVote = true }: { page: Interaction; owner?:string|null; stationSlug?:string; title:string; artist?:string; canVote?: boolean; }) {
 const route=useParams();
 const userSlug=stationSlug ?? route.userSlug;
 const localBase=localListenerBase(userSlug);
 const activity=page==="poll"||page==="battle"||page==="quiz"?page:null;
 const activityLabel=activity==="battle"?"Batalha musical":activity==="quiz"?"Quiz":"Enquete";
 const localAttempt=useRef<{id:string;choice:number;operationId:string}|null>(null);
 const [text,setText]=useState(""),[loading,setLoading]=useState(false);
 const [sending,setSending]=useState(false);
 const [poll,setPoll]=useState<{id:string;pergunta:string;respostas:string[];cover?:string;images?:Array<string|undefined>}|null>(null);
 const [localActivityOpen,setLocalActivityOpen]=useState(false);
 const refreshLocalActivity=useRef<()=>void>();
 const localActivityId=useRef<string>();
 const [savedAnswer, setSavedAnswer] = useState<number | null>(null);
 const [editingVote, setEditingVote] = useState(false);
 const [voteCounts, setVoteCounts] = useState<number[] | null>(null);
 const [quizResult,setQuizResult]=useState<{id:string;answer:string;image?:string}|null>(null);
 const [checkingResult,setCheckingResult]=useState(false);
 const votePending = useRef(false);
 const answersRef = useRef<HTMLDivElement>(null);
 const changeVoteRef = useRef<HTMLButtonElement>(null);
 const lyricsRef = useRef<HTMLDivElement>(null);
 const nextVoteFocus = useRef<"change" | "answer" | null>(null);
 useLayoutEffect(() => {
  if (nextVoteFocus.current === "change" && !editingVote) {
   changeVoteRef.current?.focus({ preventScroll: true });
   nextVoteFocus.current = null;
  } else if (nextVoteFocus.current === "answer" && editingVote) {
   answersRef.current?.querySelectorAll("button")[savedAnswer ?? 0]?.focus({ preventScroll: true });
   nextVoteFocus.current = null;
  }
 }, [savedAnswer, editingVote, sending]);
 // NEXO_V7_1_INTERACTIVITY_FOCUS: aguarda dados antes de focar.
 useLayoutEffect(() => {
  if(loading)return;
  const frame=requestAnimationFrame(()=>{
   if(page==="lyrics")lyricsRef.current?.focus({preventScroll:true});
   if(activity&&poll){
    if(savedAnswer!==null&&!editingVote)changeVoteRef.current?.focus({preventScroll:true});
    else if(savedAnswer===null)answersRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll:true});
   }
  });
  return()=>cancelAnimationFrame(frame);
 },[page,activity,loading,poll?.id,savedAnswer,editingVote]);
 const lyricsTitle = page === "lyrics" ? title : undefined;
 const lyricsArtist = page === "lyrics" ? artist : undefined;
 useEffect(()=>{
  let cancelled=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let reading=false,queued=false,failures=0;
  localActivityId.current=undefined;
  setLocalActivityOpen(false);
  setText("");setLoading(true);setPoll(null);setSavedAnswer(null);setEditingVote(false);setQuizResult(null);
  if(activity&&owner&&localBase){
   const read=async()=>{
    if(cancelled)return;
    if(reading){queued=true;return;}
    reading=true;
    try{
     const token=canVote?await localListenerToken(userSlug,owner):undefined;
     if(cancelled)return;
     const item=await readLocalListenerPoll(localBase,owner,token,activity);
     if(cancelled)return;
     if(item===null){
      setLocalActivityOpen(false);
      if(activity!=="quiz"||!localActivityId.current){
       localActivityId.current=undefined;
       setPoll(null);setSavedAnswer(null);setVoteCounts(null);
       setText(`${activityLabel} indisponível no momento.`);
      }
     }else{
      if(typeof item?.id!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(item.id)||
        typeof item.title!=="string"||!Array.isArray(item.choices)||item.choices.length<2||item.choices.length>10||
        !item.choices.every((value:unknown)=>typeof value==="string"))throw Error("listener_poll_invalid");
      if(localActivityId.current!==item.id){
       const cover=typeof item.coverHash==="string"&&/^[a-f0-9]{64}$/.test(item.coverHash)
         ? localBase+"/listeners/active-poll/cover/"+item.coverHash : undefined;
       const images=activity==="battle"&&Array.isArray(item.optionHashes)
         ? item.optionHashes.slice(0,2).map((value:unknown)=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value)
           ? localBase+"/listeners/active-battle/media/"+value : undefined) : undefined;
       localActivityId.current=item.id;
       setPoll({id:item.id,pergunta:item.title,respostas:item.choices,cover,images});
       setQuizResult(null);setEditingVote(false);setSavedAnswer(null);setText("");
      }
      setLocalActivityOpen(true);
      setVoteCounts(Array.isArray(item.counts)?item.counts:null);
      if(Number.isInteger(item.myChoice)&&item.myChoice>=0&&item.myChoice<item.choices.length)setSavedAnswer(item.myChoice);
     }
     failures=0;
    }catch{
     failures++;
     if(!cancelled&&!localActivityId.current)setText("Não foi possível carregar a atividade local.");
    }finally{
     reading=false;
     if(!cancelled){
      setLoading(false);
      const delay=queued?0:Math.min(120_000,15000*2**Math.min(failures,3));
      queued=false;
      timer=setTimeout(read,delay);
     }
    }
   };
   refreshLocalActivity.current=()=>{clearTimeout(timer);void read();};
   void read();
   return()=>{cancelled=true;clearTimeout(timer);refreshLocalActivity.current=undefined;localActivityId.current=undefined;};
  }
  const load=async()=>{try{
   if(page==="lyrics"){
    if(!tvClient()){
     const words=await lyricsFor(owner||userSlug||"",lyricsTitle||"",lyricsArtist||"");
     if(!cancelled)setText(words||"Letra não encontrada para esta música.");
    }else{
    const {data,error}=await playerSupabase.functions.invoke("fetch-lyrics",{body:{title:lyricsTitle,artist:lyricsArtist}});
    if(!cancelled)setText(!error&&(data?.plainLyrics||data?.syncedLyrics)?String(data.plainLyrics||data.syncedLyrics).replace(/\[\d{2}:\d{2}[.:]\d{2,3}\]/g,""):"Letra indisponível para esta música.");
    }
   }else if(page==="poll"&&owner){
    const { today, currentTime } = getBrasiliaDateTime();
    const params = new URLSearchParams({ uid: owner, date: today, time: currentTime });
    const { data, error } = await playerSupabase.functions.invoke<{ enquetes: ScheduledPoll[] }>(
     `public-cenario-data?${params}`, { method: "GET" }
    );
    if (error || !Array.isArray(data?.enquetes)) throw new Error("Não foi possível carregar a enquete.");
    if (cancelled) return;
    const active = getActiveEnquete(data.enquetes, today, currentTime);
    if (active) {
     const respostas = [active.resposta1, active.resposta2, active.resposta3, active.resposta4]
      .filter((answer): answer is string => typeof answer === "string" && answer.trim().length > 0);
     setPoll({ id: active.id, pergunta: active.pergunta, respostas });
     if (canVote) {
      const { data: vote } = await playerSupabase.rpc("get_player_poll_vote", { p_poll_id: active.id });
      if (!cancelled && typeof vote === "number" && vote >= 0 && vote < respostas.length) setSavedAnswer(vote);
     }
    } else {
     setText("Opa, a gente não tem nenhuma enquete agora, volte depois.");
    }
   }else if(page==="poll"){
    if(!cancelled)setText("Opa, a gente não tem nenhuma enquete agora, volte depois.");
   }
  }catch{
   if(!cancelled)setText(page==="lyrics"&&!tvClient()?"Não foi possível consultar a letra.":"Não foi possível carregar. Volte e tente novamente.");
  }finally{if(!cancelled)setLoading(false);}};
  if(page!=="weather")void load();else setLoading(false);
  return()=>{cancelled=true;};
 },[page,owner,lyricsTitle,lyricsArtist,canVote,localBase,userSlug,activity,activityLabel]);
 // NEXO_ENQUETE_V8_CONTAGEM_REAL
 useEffect(() => {
  if(localBase)return;
  if (page !== "poll" || !poll?.id) { setVoteCounts(null); return; }
  let cancelled = false;
  setVoteCounts(null);
  const refresh = async () => {
   const { data, error } = await (playerSupabase as any).rpc("get_player_poll_results", { p_poll_id: poll.id });
   if (cancelled || error || !Array.isArray(data?.counts)) return;
   const counts = data.counts.slice(0, 4).map((value: unknown) => Math.max(0, Number(value) || 0));
   if (counts.length === 4) setVoteCounts(counts);
  };
  void refresh();
  const timer = window.setInterval(() => { void refresh(); }, 15000);
  return () => { cancelled = true; window.clearInterval(timer); };
 }, [page, poll?.id,localBase]);
 const checkQuizResult=async()=>{
  if(!localBase||!owner||!poll||checkingResult)return;
  setCheckingResult(true);
  try {
   const path=localBase+"/listeners/quiz-results/"+poll.id;
   const response=await fetch(path,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(6000)});
   if(!response.ok)throw Error("quiz_result_unavailable");
   const {userId,result}=await response.json();
   if(localActivityId.current!==poll.id)return;
   if(userId!==owner)throw Error("quiz_result_scope");
   if(!result){setText("A resposta aparece após o encerramento do quiz.");return;}
   if(result.id!==poll.id||typeof result.answer!=="string")throw Error("quiz_result_invalid");
   const image=typeof result.imageHash==="string"&&/^[a-f0-9]{64}$/.test(result.imageHash)
    ? path+"/media/"+result.imageHash : undefined;
   setQuizResult({id:poll.id,answer:result.answer,image});
   setText("");
  } catch {if(localActivityId.current===poll.id)setText("Não foi possível consultar a resposta.");}
  finally {setCheckingResult(false);}
 };
 const vote=async(index:number)=>{
  if (!poll || votePending.current || (localBase&&!localActivityOpen) || (savedAnswer !== null && !editingVote)) return;
  if (!canVote) { setText("Entre na sua conta para votar."); return; }
  votePending.current = true;
  setSending(true);setText("");
  try{
   if(localBase){
    const token=await localListenerToken(userSlug,owner);
    if(!token){setText("Pareie novamente a conta para votar nesta emissora.");return;}
    if(localAttempt.current?.id!==poll.id||localAttempt.current.choice!==index)
      localAttempt.current={id:poll.id,choice:index,operationId:crypto.randomUUID()};
    const response=await fetch(localBase+`/activities/${poll.id}/votes`,{method:"POST",cache:"no-store",redirect:"error",
      headers:{authorization:`Bearer ${token}`,"content-type":"application/json"},
      body:JSON.stringify({choice:index,operationId:localAttempt.current.operationId}),signal:AbortSignal.timeout(6500)});
    if(!response.ok)throw Error("listener_vote_failed");
    const confirmed=await response.json();
    if(confirmed.activityId!==poll.id||confirmed.choice!==index)throw Error("listener_vote_unconfirmed");
   if(localActivityId.current!==poll.id)return;
    setSavedAnswer(index);
    setText("Voto registrado.");
    refreshLocalActivity.current?.();
    return;
   }
   const {data,error}=await playerSupabase.rpc("submit_player_poll_vote",{p_poll_id:poll.id,p_answer_index:index});
   if(error)throw error;
   const result=data as {ok?:boolean;answer_index?:number;answer?:string;reason?:string};
   if(!result?.ok)throw new Error(result?.reason || "vote_failed");
   const recordedIndex = result.answer_index ?? poll.respostas.indexOf(result.answer ?? "");
   if (recordedIndex !== index) throw new Error("vote_not_changed");
   nextVoteFocus.current = "change";
   setSavedAnswer(recordedIndex);
   setEditingVote(false);
   setText("Voto registrado.");
   window.dispatchEvent(new Event("nexo:reward-refresh"));
   void (playerSupabase as any).rpc("get_player_poll_results", { p_poll_id: poll.id }).then(({data,error}: {data:any,error:any}) => {
    if (!error && Array.isArray(data?.counts) && data.counts.length === 4)
     setVoteCounts(data.counts.map((value:unknown) => Math.max(0, Number(value) || 0)));
   }).catch(() => {});
  }catch(error){
   const message=error instanceof Error?error.message:String((error as {message?:string})?.message||"");
   setText(/login_required|permission denied|42501|401|403/i.test(message)?"Entre na sua conta Google para votar.":/poll_closed/i.test(message)?"Esta enquete já foi encerrada.":/invalid_answer/i.test(message)?"Esta alternativa não está disponível.":"Não foi possível registrar o voto no servidor. Tente novamente mais tarde.");
  }finally{votePending.current = false;setSending(false);}
 };
 if(page==="lyrics"&&!tvClient()){
   const status=loading||!text||/^(Letra indisponível|Não foi possível consultar|Letra não encontrada)/.test(text);
   return <div className="ott-interaction-content r30-lyrics">
    {!status&&<><h3>{title}</h3><p>{artist}</p></>}
    <div key={title+"|"+artist} ref={lyricsRef} tabIndex={0} data-ott-initial data-ott-scroll
      className="ott-lyrics-text" data-status={status} aria-live="polite">
      {status&&<svg viewBox="0 0 100 48" aria-hidden="true">{[10,22,34,46,30,38,18,28,12].map((h,i)=>
       <rect key={i} x={i*11+2} y={(48-h)/2} width={6} height={h} rx={3} fill="currentColor"/>)}</svg>}
      {loading||!text?"Carregando letra...":text}
    </div>
   </div>
 }
 if(page==="weather")return <OttWeatherForecast radioUserId={owner}/>;
 return <div className="ott-interaction-content">{loading ? <OttSkeletonContent variant={page === "lyrics" ? "lyrics" : activity ? "poll" : "weather"} /> : <>
  {page==="lyrics"&&<><h3>{title}</h3><p>{artist}</p><div ref={lyricsRef} tabIndex={0} data-ott-initial data-ott-scroll className="ott-lyrics-text">{text}</div></>}
  {activity&&(
   poll ? <div className="ott-poll">
   {/* NEXO_ENQUETE_TITULO_20261121 */}
   <div className="ott-poll-headline">{activity==="poll"?"enquete da hora":activityLabel}</div>
   {poll.cover&&<img key={poll.cover} src={poll.cover} alt="" className="max-h-36 w-full object-contain"
     onError={event=>event.currentTarget.hidden=true}/>}
   <h3>{poll.pergunta}</h3>
   <div ref={answersRef} className="ott-poll-answers" role="group" aria-label="Opções de voto">
    {poll.respostas.map((answer, index) => <button className="ott-poll-answer" key={index} data-ott-initial={savedAnswer === null && index === 0 ? "" : undefined}
     disabled={sending || Boolean(localBase&&!localActivityOpen) || (savedAnswer !== null && !editingVote)} aria-pressed={savedAnswer === index}
     onClick={() => void vote(index)}>
     {poll.images?.[index]&&<img src={poll.images[index]} alt="" className="h-14 w-14 shrink-0 rounded object-cover"
       onError={event=>event.currentTarget.hidden=true}/>}
     <span className="ott-poll-option-letter" aria-hidden="true">{savedAnswer === index ? <Check/> : String.fromCharCode(65 + index)}</span>
     <span>{answer.replace(/^[🅰🅱🅲🅳](?:\uFE0F)?\s*/u, "")}</span>
     {voteCounts && <span title="Total de votos nesta alternativa" style={{marginLeft:"auto",flexShrink:0,borderRadius:999,padding:"3px 10px",background:"rgba(255,255,255,.14)",color:"#fff",fontSize:".8em",fontWeight:700,fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{voteCounts[index] ?? 0} voto{(voteCounts[index] ?? 0) === 1 ? "" : "s"}</span>}
    </button>)}
   </div>
   <footer>
    <p role="status">{text || (sending ? "Registrando voto…" : savedAnswer !== null && !editingVote ? "Voto registrado." : "")}</p>
    {activity==="quiz"&&localBase&&(quizResult?.id===poll.id
      ? <div role="status"><strong>Resposta correta</strong><p>{quizResult.answer}</p>
        {quizResult.image&&<img src={quizResult.image} alt="" className="max-h-36 w-full object-contain"/>}</div>
      : <button type="button" className="ott-poll-change" disabled={checkingResult} data-ott-initial={!localActivityOpen?"":undefined}
        onClick={()=>void checkQuizResult()}>{checkingResult?"Consultando…":"Consultar resposta"}</button>)}
    {!localBase && savedAnswer !== null && !editingVote && <button ref={changeVoteRef} data-ott-initial className="ott-poll-change" onClick={() => {
     nextVoteFocus.current = "answer";
     setEditingVote(true);
     setText("Escolha sua nova resposta.");
    }}><RotateCcw aria-hidden="true"/> Mudar meu voto</button>}
   </footer>
  </div> : <div className="ott-poll-empty" role="status" aria-live="polite">
    <div className="ott-poll-empty-icon" aria-hidden="true"><ListChecks strokeWidth={1.6}/></div>
    <p>{text}</p>
   </div>
  )}
 </>}</div>;
}
