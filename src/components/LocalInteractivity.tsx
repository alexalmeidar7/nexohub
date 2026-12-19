import LocalCommercialImage from "./LocalCommercialImage";
import type {LocalProgramsRequest} from "@/hooks/useLocalCommercial";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type InteractivityRequest = (method: "GET" | "POST" | "PUT", path: string, body?: unknown) => Promise<unknown>;
export type ActivityKind = "poll" | "battle" | "quiz";
type Kind = ActivityKind;
type State = "draft" | "open" | "closed";
type ActivityMedia = Partial<Record<"cover"|"first"|"second"|"answer",string>>;
type Activity = { id: string; kind: Kind; state: State; version: number; title: string; choices: string[]; answer: number | null; scheduled_from?:string|null; scheduled_until?:string|null;media?:ActivityMedia|null };
type ChatMessage = { id: string; display_name: string; message: string };
type HistoryRow={id:string;title:string;day:string|null;start:string|null;finish:string|null;options:(string|null)[];totals:(number|null)[]|null;counts:(number|null)[]|null;answer:number|null};
type Results = { id: string; counts: number[]; answer: number | null };
type ChangePage = { cursor: string; longPoll?: boolean; events?: { kind: string; id: string }[]; hasMore?: boolean };
const labels: Record<Kind, string> = { poll: "Enquete", battle: "Batalha", quiz: "Quiz" };
const states: Record<State, string> = { draft: "Rascunho", open: "Aberta", closed: "Encerrada" };
const newActivity = (kind:Kind="poll") => ({ kind, title: "", choices: ["", ""], answer: 0, from:"", until:"",media:{} as ActivityMedia });
const dateTimeInput=(value?:string|null)=>{
  if(!value)return "";
  const date=new Date(value);
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
};
const failures: Record<string, string> = {
  invalid_activity_schedule:"Informe início e fim, com o fim posterior ao início.",
  invalid_legacy_activity:"O registro legado tem dados insuficientes para gerar um rascunho.",
  activity_media_missing:"A imagem precisa estar no armazenamento desta emissora.",
  activity_already_imported:"Esta atividade já possui um registro local.",
  vote_already_recorded: "Você já votou nesta atividade.",
  vote_not_available: "Esta votação está indisponível.",
  activity_transition_conflict: "A atividade foi alterada. Atualize a lista e tente novamente.",
  station_authority_frozen: "O servidor está em transição. Aguarde para gravar.",
  interactivity_write_forbidden: "Seu perfil ou dispositivo não pode realizar esta operação.",
};

export default function LocalInteractivity({ request, role,kind,history,mediaRequest }: { request: InteractivityRequest; role: string;kind?:Kind;history?:(after?:string)=>Promise<unknown>;mediaRequest?:LocalProgramsRequest }) {
  const canEdit = role === "owner" || role === "admin";
  const canParticipate = canEdit || role === "operator";
  const [archive,setArchive]=useState<{rows:HistoryRow[];next:string|null}>();
  const [archiveBusy,setArchiveBusy]=useState(false);
  const [archiveError,setArchiveError]=useState(false);
  async function loadArchive(after?:string) {
    if(!history||archiveBusy)return;
    setArchiveBusy(true);setArchiveError(false);
    try{
      const page=await history(after) as {rows:HistoryRow[];next:string|null};
      if(!Array.isArray(page?.rows))throw Error("invalid_interaction_history_page");
      setArchive(previous=>({rows:after?[...previous?.rows??[],...page.rows]:page.rows,next:page.next}));
    }catch{setArchiveError(true);}
    finally{setArchiveBusy(false);}
  }
  const [activities, setActivities] = useState<Activity[]>([]);
  const [windowTick,setWindowTick]=useState(0);
  const [moreActivities, setMoreActivities] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState(()=>newActivity(kind));
  const activityPath=(after?:string)=>{
    const query=new URLSearchParams({...kind&&{kind},...after&&{after}}).toString();
    return "/activities"+(query?"?"+query:"");
  };
  const [editingDraft, setEditingDraft] = useState<{ id: string; version: number } | null>(null);
  const [author, setAuthor] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [voted, setVoted] = useState<Record<string, number>>({});
  const resultSelection = useRef("");
  const pending = useRef<{ key: string; operationId: string } | null>(null);

  useEffect(()=>{
    const now=Date.now();
    const boundaries=activities.filter(row=>row.state==="open").flatMap(row=>[row.scheduled_from,row.scheduled_until])
      .map(value=>Date.parse(value??"")).filter(value=>value>now);
    if(!boundaries.length)return;
    const timer=setTimeout(()=>setWindowTick(value=>value+1),Math.min(2147483647,Math.min(...boundaries)-now+20));
    return ()=>clearTimeout(timer);
  },[activities,windowTick]);

  useEffect(() => {
    let active = true;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cursor: string | undefined;
    let longPoll = false;

    const load = async () => {
      try {
        const bootstrap = cursor === undefined;
        const path = bootstrap ? "/head" : "/changes?after=" + cursor + (longPoll ? "&wait_ms=25000" : "");
        const state = await request("GET", path) as ChangePage;
        const events = state.events ?? [];
        const activityChanged = bootstrap || events.some(({ kind }) => kind === "activity");
        const chatChanged = !kind && (bootstrap || events.some(event => event.kind === "chat"));
        const selected = resultSelection.current;
        const resultsChanged = selected && events.some(event => event.id === selected && event.kind !== "chat");
        const [page, chat, latestResults] = await Promise.all([
          activityChanged ? request("GET", activityPath()) as Promise<{ rows: Activity[]; next: string | null }> : null,
          chatChanged ? request("GET", "/chat") as Promise<{ rows: ChatMessage[] }> : null,
          resultsChanged ? request("GET", "/activities/" + selected + "/results") as Promise<Results> : null,
        ]);
        if (!active) return;
        if (page) {
          setActivities(page.rows);
          setMoreActivities(page.next);
        }
        if (chat) setMessages(chat.rows);
        if (latestResults && selected === resultSelection.current) setResults(latestResults);
        cursor = state.cursor;
        if (bootstrap) longPoll = state.longPoll === true;
        failures = 0;
        setLoadError(false);
        timer = setTimeout(load, longPoll || state.hasMore ? 0 : 5000);
      } catch {
        if (!active) return;
        failures++;
        setLoadError(true);
        timer = setTimeout(load, Math.min(60000, 5000 * 2 ** failures));
      }
    };
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [request,kind,windowTick]);

  async function action(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error && failures[failure.message] || "A operação local não foi confirmada. Você pode tentar novamente.");
    } finally {
      setBusy(false);
    }
  }

  async function mutate(method: "PUT" | "POST", path: string, payload: Record<string, unknown>) {
    const key = JSON.stringify([method, path, payload]);
    if (pending.current?.key !== key) pending.current = { key, operationId: crypto.randomUUID() };
    const { operationId } = pending.current;
    const result = await request(method, path === "/activities" ? path + "/" + operationId : path, { ...payload, operationId });
    pending.current = null;
    return result;
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void action(async () => {
      const {from,until,media,...fields}=draft;
      if(Boolean(from)!==Boolean(until)||(from&&from>=until))throw Error("invalid_activity_schedule");
      const schedule=from?{from:new Date(from).toISOString(),until:new Date(until).toISOString()}:null;
      const input = {...fields,answer:draft.kind==="quiz"?draft.answer:null,state:"draft" as const};
      const path = editingDraft ? "/activities/" + editingDraft.id : "/activities";
      const response = await mutate("PUT", path, { ...input, schedule, ...(mediaRequest?{media}:{}),expectedVersion: editingDraft?.version ?? 0 }) as { id: string; version: number };
      setActivities(current => [...current.filter(row => row.id !== response.id), { ...input, id: response.id, version: response.version,scheduled_from:schedule?.from,scheduled_until:schedule?.until,media }]);
      setDraft(newActivity(kind));
      setEditingDraft(null);
      setFeedback("Atividade salva.");
    });
  }

  function changeState(row: Activity, state: State) {
    void action(async () => {
      const response = await mutate("PUT", "/activities/" + row.id, {
        kind: row.kind, title: row.title, choices: row.choices, answer: row.answer, state,
        expectedVersion: row.version,
      }) as { version: number };
      setActivities(current => current.map(activity => activity.id === row.id ? { ...activity, state, version: response.version } : activity));
      setFeedback(state === "open" ? "Votação aberta." : "Votação encerrada.");
    });
  }

  function vote(row: Activity, choice: number) {
    void action(async () => {
      await mutate("POST", "/activities/" + row.id + "/votes", { choice });
      setVoted(previous => ({ ...previous, [row.id]: choice }));
      setFeedback("Voto registrado.");
    });
  }

  function sendChat(event: FormEvent) {
    event.preventDefault();
    void action(async () => {
      const { id } = await mutate("POST", "/chat", { displayName: author, message }) as { id: string };
      setMessages(previous => [...previous.filter(row => row.id !== id), { id, display_name: author.trim(), message: message.trim() }].slice(-50));
      setMessage("");
      setFeedback("Mensagem enviada.");
    });
  }

  return <div className={kind?"space-y-4":"grid gap-6 lg:grid-cols-2"}>
    <section className="space-y-4" aria-label="Atividades interativas">
      <h2 className="text-lg font-semibold">{kind ? labels[kind] : "Enquetes, batalhas e quizzes"}</h2>
      {canEdit && <form className="space-y-2 rounded border p-3" onSubmit={save}>
        {!kind && <label className="block">Tipo de atividade
          <select className="ml-2 rounded border bg-background p-1" value={draft.kind} disabled={!!editingDraft || busy} onChange={event => {
            const kind = event.target.value as Kind;
            setDraft(current => ({ ...current, kind,media:{},choices: kind === "battle" ? current.choices.slice(0, 2) : current.choices, answer: 0 }));
          }}>
            {Object.entries(labels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          </select>
        </label>}
        <Input aria-label="Título" placeholder="Título" value={draft.title} maxLength={300} required onChange={event => setDraft(current => ({ ...current, title: event.target.value }))} />
        {draft.choices.map((choice, index) => <div className="flex items-center gap-2" key={index}>
          {draft.kind === "quiz" && <input type="radio" name="housemix-quiz-answer" aria-label={`Resposta correta ${index + 1}`} checked={draft.answer === index} onChange={() => setDraft(current => ({ ...current, answer: index }))} />}
          <Input aria-label={`Opção ${index + 1}`} placeholder={`Opção ${index + 1}`} maxLength={160} required value={choice} onChange={event => {
            const value = event.target.value;
            setDraft(current => ({ ...current, choices: current.choices.map((item, position) => position === index ? value : item) }));
          }} />
          {draft.kind !== "battle" && draft.choices.length > 2 && <Button type="button" variant="ghost" disabled={busy}
            aria-label={`Remover opção ${index + 1}`} onClick={() => setDraft(current => ({
              ...current, choices: current.choices.filter((_, position) => position !== index),
              answer: current.answer === index ? 0 : current.answer > index ? current.answer - 1 : current.answer,
            }))}>Remover</Button>}
        </div>)}
        {mediaRequest&&<div className="grid gap-2 sm:grid-cols-2">
          {(draft.kind==="battle"?(["first","second"] as const):draft.kind==="quiz"?(["answer"] as const):(["cover"] as const))
            .map((key,index)=><div key={key} className="space-y-1">
              <label>{draft.kind==="battle"?`Imagem da opção ${index+1}`:draft.kind==="quiz"?"Imagem da resposta":"Imagem da enquete"}
                <Input type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" disabled={busy}
                  onChange={event=>{
                    const file=event.target.files?.[0];
                    if(!file)return;
                    void action(async()=>{
                      const reference=await mediaRequest("commercial-upload",{domain:"interactivity",
                        bytes:new Uint8Array(await file.arrayBuffer()),mime:file.type});
                      if(typeof reference!=="string")throw Error("activity_media_missing");
                      setDraft(current=>({...current,media:{...current.media,[key]:reference}}));
                    });
                  }}/>
              </label>
              {draft.media[key]&&<>
                <div className="h-16 w-24"><LocalCommercialImage request={mediaRequest} reference={draft.media[key]!} alt="Prévia da arte"/></div>
                <Button type="button" variant="ghost" disabled={busy} onClick={()=>setDraft(current=>{
                  const media={...current.media};delete media[key];return {...current,media};
                })}>Remover imagem</Button>
              </>}
            </div>)}
        </div>}
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="text-sm">Janela opcional de votação (horário do dispositivo)</legend>
          <label>Início <Input type="datetime-local" value={draft.from}
            onChange={event=>setDraft(current=>({...current,from:event.target.value}))}/></label>
          <label>Fim <Input type="datetime-local" value={draft.until}
            onChange={event=>setDraft(current=>({...current,until:event.target.value}))}/></label>
        </fieldset>
        <div className="flex gap-2">
          {draft.kind !== "battle" && draft.choices.length < 10 && <Button type="button" variant="outline" onClick={() => setDraft(current => ({ ...current, choices: [...current.choices, ""] }))}>Adicionar opção</Button>}
          <Button type="submit" disabled={busy}>Salvar rascunho</Button>
          {editingDraft && <Button type="button" variant="outline" disabled={busy} onClick={() => {
            setEditingDraft(null);
            setDraft(newActivity(kind));
          }}>Cancelar edição</Button>}
        </div>
      </form>}
      {activities.map(row => <article key={row.id} className="space-y-2 rounded border p-3">
        <h3 className="font-semibold">{row.title}</h3>
        <span className="text-sm text-muted-foreground">{labels[row.kind]} · {states[row.state]}</span>
        {mediaRequest&&row.media&&(row.kind!=="quiz"||canEdit||row.state==="closed"||results?.id===row.id&&results.answer!==null)&&
          <div className="flex gap-2">{Object.entries(row.media).map(([key,reference])=>reference&&
            <div key={key} className="h-16 w-24"><LocalCommercialImage request={mediaRequest} reference={reference} alt="Arte da atividade"/></div>)}</div>}
        {row.scheduled_from&&row.scheduled_until&&<p className="text-xs">
          {new Date(row.scheduled_from).toLocaleString("pt-BR")} ? {new Date(row.scheduled_until).toLocaleString("pt-BR")}
        </p>}
        <div className="flex flex-wrap gap-2">
          {canParticipate && row.state === "open" && (!row.scheduled_from||
            (Date.now()>=Date.parse(row.scheduled_from)&&Date.now()<Date.parse(row.scheduled_until??""))) && row.choices.map((choice, index) => (
            <Button key={choice} variant={voted[row.id] === index ? "default" : "outline"} disabled={busy || row.id in voted} onClick={() => vote(row, index)}>{choice}</Button>
          ))}
          {canEdit && row.state === "draft" && <Button variant="ghost" disabled={busy} onClick={() => {
            setEditingDraft({ id: row.id, version: row.version });
            setDraft({ kind: row.kind, title: row.title, choices: [...row.choices], answer: row.answer ?? 0,from:dateTimeInput(row.scheduled_from),until:dateTimeInput(row.scheduled_until),media:row.media??{} });
          }}>Editar rascunho</Button>}
          {canEdit && row.state !== "closed" && <Button variant="outline" disabled={busy || editingDraft?.id === row.id} onClick={() => changeState(row, row.state === "draft" ? "open" : "closed")}>{row.state === "draft" ? row.scheduled_from?"Programar abertura":"Abrir votação" : "Encerrar votação"}</Button>}
          {row.state !== "draft" && <Button variant="ghost" disabled={busy} onClick={() => void action(async () => {
            resultSelection.current = row.id;
            setResults(await request("GET", "/activities/" + row.id + "/results") as Results);
          })}>Ver resultados</Button>}
        </div>
        {results?.id === row.id && <ul className="space-y-1 text-sm">{row.choices.map((choice, index) => (
          <li key={choice}>{choice} · {results.counts[index] ?? 0}{results.answer === index ? " · Resposta correta" : ""}</li>
        ))}</ul>}
      </article>)}
      {moreActivities && <Button variant="outline" disabled={busy} onClick={() => void action(async () => {
        const page = await request("GET", activityPath(moreActivities)) as { rows: Activity[]; next: string | null };
        setActivities(current => [...current, ...page.rows.filter(row => !current.some(existing => existing.id === row.id))]);
        setMoreActivities(page.next);
      })}>Carregar mais atividades</Button>}
    </section>
    {history&&<section className="space-y-3" aria-label="Agenda e histórico legados">
      <Button variant="outline" disabled={archiveBusy} onClick={()=>void loadArchive()}>Consultar agenda e histórico legados</Button>
      {archiveError&&<p role="alert">Histórico local indisponível.</p>}
      {archive&&<ul className="divide-y">{archive.rows.map(row=><li className="py-2" key={row.id}>
        <strong>{row.title||"Atividade sem título"}</strong>
        {row.day&&<p className="text-sm">{row.day.split("-").reverse().join("/")} {row.start} {row.finish&&`? ${row.finish}`}</p>}
        {canEdit&&kind&&!activities.some(activity=>activity.id===row.id)&&<Button variant="outline" disabled={busy}
          onClick={()=>void action(async()=>{
            const imported=await mutate("POST","/activities/"+row.id+"/import",{kind}) as Activity;
            setActivities(previous=>[...previous.filter(activity=>activity.id!==imported.id),imported]);
            setEditingDraft({id:imported.id,version:imported.version});
            setDraft({kind:imported.kind,title:imported.title,choices:imported.choices,answer:imported.answer??0,
              from:dateTimeInput(imported.scheduled_from),until:dateTimeInput(imported.scheduled_until),media:imported.media??{}});
            setFeedback("Rascunho importado.");
          })}>Editar como rascunho local</Button>}
        {row.options?.some(Boolean)&&<ul className="text-sm">{row.options.map((option,index)=>option&&
          <li key={index}>{option}
            {typeof row.totals?.[index]==="number"&&(kind==="battle"?` ? ${row.totals[index]}%`:` ? ${row.totals[index]} voto(s)`)}
            {kind==="battle"&&typeof row.counts?.[index]==="number"&&` · ${row.counts[index]} voto(s)`}
            {kind==="quiz"&&row.answer===index+1?" ? Resposta correta":""}
          </li>)}</ul>}
      </li>)}</ul>}
      {archive?.rows.length===0&&<p role="status">Nenhum registro legado importado.</p>}
      {archive?.next&&<Button variant="outline" disabled={archiveBusy} onClick={()=>void loadArchive(archive.next??undefined)}>Mais registros</Button>}
    </section>}
    <section className="space-y-3" aria-label={kind?"Status da atividade":"Chat da emissora"}>
      {!kind && <>
      <h2 className="text-lg font-semibold">Chat local</h2>
      <ul className="max-h-96 space-y-2 overflow-auto">
        {messages.map(row => <li className="rounded border p-2" key={row.id}><strong>{row.display_name}</strong><p className="whitespace-pre-wrap break-words">{row.message}</p></li>)}
      </ul>
      {canParticipate && <form className="space-y-2" onSubmit={sendChat}>
        <Input placeholder="Nome no chat" aria-label="Nome no chat" maxLength={80} value={author} onChange={event => setAuthor(event.target.value)} required />
        <Input placeholder="Mensagem" aria-label="Mensagem" maxLength={500} value={message} onChange={event => setMessage(event.target.value)} required />
        <Button type="submit" disabled={busy}>Enviar mensagem</Button>
      </form>}
      </>}
      {loadError && <p role="status">A interatividade local está indisponível. A conexão será tentada novamente.</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {feedback && <p role="status">{feedback}</p>}
    </section>
  </div>;
}
