import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronLeft, FolderOpen, Loader2, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { askEditor, clock, length, problem, short, total, validCuts, type Cut, type EditorState, type Format, type Opened, type Video } from "@/lib/videoEditor";
import VideoCutting from "./VideoCutting";
import VideoRenders from "./VideoRenders";
import "./video-editor.css";

const STEPS = ["Escolher o vídeo", "Marcar os cortes", "Formato e render"], FORMATS: Format[] = ["9:16", "16:9"];
const day = (value: string | null) => value ? value.slice(8, 10) + "/" + value.slice(5, 7) : "";
const draftKey = (video: Opened) => "housemix:cortes:" + (video.kind === "youtube" ? video.player?.split("v=")[1] : video.title);
const readDraft = (video: Opened) => { try { return validCuts(JSON.parse(localStorage.getItem(draftKey(video)) ?? "null")); } catch { return []; } };
type Attempt = (work: () => Promise<void>) => Promise<void>;
type Listed = { state: EditorState; videos: Video[] | null };

/** House Mix, video editor: choose the video, mark the cuts, choose the format. The render happens outside this screen. */
export default function CortesVideoPage() {
  const [state, setState] = useState<EditorState | null>(null), [videos, setVideos] = useState<Video[] | null>(null), [step, setStep] = useState(1);
  const [chosen, setChosen] = useState<string | null>(null), [video, setVideo] = useState<Opened | null>(null), [cuts, setCuts] = useState<Cut[]>([]), [selected, setSelected] = useState<string | null>(null);
  const [copying, setCopying] = useState<{ key: string; percent: number } | null>(null), [busy, setBusy] = useState(false), known = useRef<Set<string> | null>(null);
  const available = Boolean(window.houseMixDesktop?.videoEditor);

  const take = useCallback((next: EditorState) => {
    setState(next);
    if (known.current) for (const item of next.history) if (!known.current.has(item.id)) toast.success(`Vídeo pronto: ${item.name} (${item.format})`);
    known.current = new Set(next.history.map(item => item.id));
  }, []);
  useEffect(() => {
    if (!available) return;
    let live = true;
    void askEditor<EditorState>("state").then(next => { if (!live) return; take(next); if (next.channel) void askEditor<Listed>("videos").then(answer => { if (live) setVideos(answer.videos); }).catch(() => {}); }, () => {});
    const off = window.houseMixDesktop!.onVideoEditor?.(value => { const news = value as EditorState & { copy?: { key: string; percent: number } }; if (news.copy) setCopying(news.copy); else take(news); });
    return () => { live = false; off?.(); };
  }, [available, take]);
  // The program looks at the channel by itself: when it finishes, the list of the screen follows.
  const looking = state?.loading, hasChannel = Boolean(state?.channel);
  useEffect(() => { if (looking === false && hasChannel) void askEditor<Listed>("videos").then(answer => setVideos(answer.videos)).catch(() => {}); }, [looking, hasChannel]);
  useEffect(() => { if (video) try { localStorage.setItem(draftKey(video), JSON.stringify(cuts)); } catch { /* the cuts stay in this screen */ } }, [cuts, video]);

  const attempt: Attempt = async work => { if (busy) return; setBusy(true); try { await work(); } catch (reason) { toast.error(problem(reason)); } finally { setBusy(false); } };
  const enter = (next: Opened | null) => { if (!next) return; const draft = readDraft(next); setVideo(next); setCuts(draft); setSelected(draft[0]?.id ?? null); setStep(2); };
  const openVideo = (value: unknown) => void attempt(async () => enter(await askEditor<Opened>("open", value)));
  const render = () => void attempt(async () => {
    const count = await askEditor<number>("render", { key: video!.key, cuts: cuts.filter(cut => cut.formats.length) });
    toast.success(count === 1 ? "1 vídeo na fila" : `${count} vídeos na fila`); setCuts([]); setSelected(null); toQueue.current = true; setStep(2);
  });

  // Each step starts at its top; after sending the cuts, the queue is what the person wants to see.
  const page = useRef<HTMLDivElement>(null), toQueue = useRef(false);
  useEffect(() => { const queue = toQueue.current && page.current?.querySelector(".ve-bottom"); toQueue.current = false; (queue || page.current)?.scrollIntoView({ block: queue ? "end" : "start" }); }, [step]);
  if (!available) return <div className="ve"><section className="ve-card ve-empty"><p>O Editor de Vídeo funciona no House Mix instalado no computador da rádio.</p></section></div>;
  if (!state) return <div className="ve"><section className="ve-card ve-empty"><Loader2 className="animate-spin"/></section></div>;
  const reach = [true, Boolean(video), Boolean(video) && cuts.length > 0];
  return <div className="ve" ref={page}>
    <nav className="ve-steps" aria-label="Etapas">{STEPS.map((name, index) => { const own = index + 1; return <Fragment key={name}>{index > 0 && <hr className={step > index ? "on" : ""}/>}
      <button type="button" className="ve-step" data-on={step > own ? "done" : step === own ? "now" : ""} aria-current={step === own ? "step" : undefined} disabled={!reach[index]} onClick={() => setStep(own)}><i>{step > own ? <Check size={17}/> : own}</i><span>{name}</span></button></Fragment>; })}</nav>
    {!state.ready && <p role="alert" className="ve-warn">{problem("tools")}</p>}
    {step === 1 && <Choose state={state} videos={videos} chosen={chosen} busy={busy} onChoose={setChosen} attempt={attempt} onState={answer => { take(answer.state); if (answer.videos) setVideos(answer.videos); }}
      onOpen={item => { setVideos(list => list?.map(entry => entry.id === item.id ? { ...entry, fresh: false } : entry) ?? null); openVideo({ id: item.id, title: item.title, duration: item.duration }); }}
      onAddress={address => openVideo({ address })} onFile={() => void attempt(async () => enter(await askEditor<Opened | null>("open-file")))}/>}
    {step === 2 && video && <VideoCutting key={video.key} video={video} cuts={cuts} selected={selected} copying={copying?.key === video.key ? copying.percent : null} onCuts={setCuts} onSelect={setSelected} onBack={() => setStep(1)} onNext={() => setStep(3)}/>}
    {step === 3 && video && <Formats video={video} cuts={cuts} state={state} busy={busy} onCuts={setCuts} onBack={() => setStep(2)} attempt={attempt} onState={take} onRender={render}/>}
    <VideoRenders state={state}/>
  </div>;
}

function Choose({ state, videos, chosen, busy, onChoose, onOpen, onAddress, onFile, onState, attempt }: { state: EditorState; videos: Video[] | null; chosen: string | null; busy: boolean; onChoose: (id: string) => void; onOpen: (video: Video) => void;
  onAddress: (address: string) => void; onFile: () => void; onState: (answer: Listed) => void; attempt: Attempt }) {
  const [typed, setTyped] = useState(""), [address, setAddress] = useState(""), [changing, setChanging] = useState(false), { channel } = state;
  const link = /(?:youtube\.com|youtu\.be)\//i.test(typed), found = videos?.filter(item => link || item.title.toLowerCase().includes(typed.trim().toLowerCase())) ?? [], picked = found.find(item => item.id === chosen && !item.live);
  const fileButton = <button type="button" className="ve-soft" disabled={busy} onClick={onFile}><FolderOpen size={17}/>Usar arquivo do computador</button>;
  if (!channel || changing) return <section className="ve-card ve-empty">
    <h2>Qual canal do YouTube você quer acompanhar?</h2><p>Cole o link do canal ou de uma playlist. O House Mix procura vídeos novos sozinho e mostra aqui.</p>
    <form className="ve-row" style={{ width: "min(640px,100%)" }} onSubmit={event => { event.preventDefault(); if (address.trim()) void attempt(async () => { onState(await askEditor<Listed>("channel", address)); setChanging(false); setAddress(""); }); }}>
      <label className="ve-field ve-g"><input aria-label="Link do canal" placeholder="youtube.com/@suaradio" value={address} disabled={busy} onChange={event => setAddress(event.target.value)}/></label>
      <button className="ve-go" disabled={busy || !address.trim()}>{busy && <Loader2 size={17} className="animate-spin"/>}{busy ? "Procurando" : "Acompanhar"}</button></form>
    <div className="ve-row">{changing && <button type="button" className="ve-link" onClick={() => setChanging(false)}>Continuar com {channel?.name}</button>}{fileButton}</div>
  </section>;
  return <section className="ve-card">
    <div className="ve-top">
      <div className="ve-field"><em aria-hidden>{channel.name.slice(0, 1).toUpperCase()}</em><div className="ve-g"><small>Canal</small><b className="block truncate">{channel.name}</b></div><button type="button" className="ve-link" onClick={() => setChanging(true)}>Trocar</button></div>
      <label className="ve-field"><span className="ve-g"><small>Playlist</small><select value={channel.playlist ?? ""} disabled={busy} onChange={event => { const value = event.target.value || null; void attempt(async () => onState(await askEditor<Listed>("playlist", value))); }}>
        <option value="">Todas as playlists</option>{channel.playlists.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></span><ChevronDown size={17} className="pointer-events-none shrink-0"/></label>
      <form className="ve-field" onSubmit={event => { event.preventDefault(); if (link) onAddress(typed); }}><Search size={18} className="shrink-0"/><input aria-label="Buscar vídeo ou colar link do YouTube" placeholder="Buscar vídeo ou colar link do YouTube" value={typed} onChange={event => setTyped(event.target.value)}/>{link && <button className="ve-link" disabled={busy}>Abrir</button>}</form>
      {fileButton}
    </div>
    {state.channelError && <p role="alert" className="ve-warn" style={{ marginBottom: 14 }}>{problem(state.channelError)}</p>}
    {!found.length ? <div className="ve-empty">{state.loading || videos === null ? <><Loader2 className="animate-spin"/><p>Procurando os vídeos</p></> : <p>{typed && !link ? "Nenhum vídeo com esse nome." : "Nenhum vídeo encontrado aqui."}</p>}</div> :
      <div className="ve-videos">{found.map(item => <button key={item.id} type="button" className="ve-video" aria-pressed={chosen === item.id} disabled={busy} onClick={() => onChoose(item.id)} onDoubleClick={() => { if (!item.live) onOpen(item); }}>
        <span className="ve-thumb"><img src={item.thumb} alt="" loading="lazy" onError={event => { event.currentTarget.style.visibility = "hidden"; }}/>{item.live ? <em>Ao vivo agora</em> : item.fresh && <em>Novo</em>}{item.duration && <span>{short(item.duration)}</span>}</span><b>{item.title}</b><small>{day(item.day)}</small></button>)}</div>}
    <div className="ve-row" style={{ marginTop: 18 }}><small className="ve-g">O House Mix confere o canal sozinho e marca os vídeos novos.</small>
      <button type="button" className="ve-soft" disabled={busy || state.loading} onClick={() => void askEditor<Listed>("videos", "refresh").then(onState, () => {})}><RefreshCw size={16} className={state.loading ? "animate-spin" : ""}/>Procurar agora</button>
      <button type="button" className="ve-go" disabled={busy || !picked} onClick={() => picked && onOpen(picked)}>{busy && <Loader2 size={17} className="animate-spin"/>}Continuar para os cortes</button></div>
  </section>;
}

function Formats({ video, cuts, state, busy, onCuts, onBack, onRender, onState, attempt }: { video: Opened; cuts: Cut[]; state: EditorState; busy: boolean; onCuts: (update: (cuts: Cut[]) => Cut[]) => void; onBack: () => void; onRender: () => void; onState: (state: EditorState) => void; attempt: Attempt }) {
  const count = total(cuts), change = (id: string, part: Partial<Cut>) => onCuts(list => list.map(item => item.id === id ? { ...item, ...part } : item));
  return <section className="ve-card"><div className="ve-row"><div className="ve-g"><h2>Formato de cada corte</h2><small className="block" style={{ marginTop: 3 }}>Ligue o 9:16, o 16:9 ou os dois. No 9:16, arraste a imagem para enquadrar quem está falando.</small></div><button type="button" className="ve-link" onClick={onBack}><ChevronLeft size={17}/>Voltar aos cortes</button></div>
    <div className="ve-formats">{cuts.map(cut => <FormatCard key={cut.id} video={video} cut={cut} onChange={part => change(cut.id, part)}/>)}</div>
    <div className="ve-row" style={{ marginTop: 20 }}><div className="ve-folder"><FolderOpen size={19}/><div className="ve-g"><b>Salvar sozinho em</b><small title={state.folder}>{state.folder}</small></div><button type="button" className="ve-link" onClick={() => void attempt(async () => onState(await askEditor<EditorState>("folder")))}>Trocar</button>
      <button type="button" role="switch" aria-checked={state.auto} aria-label="Salvar sozinho na pasta" className="ve-switch" onClick={() => void attempt(async () => onState(await askEditor<EditorState>("auto", !state.auto)))}/></div><span className="ve-g"/>
      <button type="button" className="ve-go" disabled={busy || !count} onClick={onRender}>{busy && <Loader2 size={17} className="animate-spin"/>}{count === 1 ? "Renderizar 1 vídeo" : `Renderizar ${count} vídeos`}</button></div>
  </section>;
}
function FormatCard({ video, cut, onChange }: { video: Opened; cut: Cut; onChange: (part: Partial<Cut>) => void }) {
  const [picture, setPicture] = useState<string | null>(null), at = Math.min(cut.end - .1, cut.start + 1), box = useRef<HTMLDivElement>(null);
  useEffect(() => { let live = true; void askEditor<string | null>("frame", { key: video.key, at }).then(value => { if (live) setPicture(value); }).catch(() => {}); return () => { live = false; }; }, [video.key, at]);
  const image = picture ?? video.thumb?.replace("mqdefault", "maxresdefault") ?? null, on = (format: Format) => cut.formats.includes(format), place = (x: number) => onChange({ x: Math.min(1, Math.max(0, x)) });
  const drag = (event: React.PointerEvent) => {
    const area = box.current?.getBoundingClientRect(); if (!area) return; event.preventDefault();
    const first = event.clientX, before = cut.x, hidden = area.height * 16 / 9 - area.width, follow = (next: PointerEvent) => place(before - (next.clientX - first) / hidden), end = () => { window.removeEventListener("pointermove", follow); window.removeEventListener("pointerup", end); };
    window.addEventListener("pointermove", follow); window.addEventListener("pointerup", end);
  };
  return <article className="ve-format"><b className="truncate">{cut.name || "Corte"}</b><small>{clock(cut.start)} até {clock(cut.end)}, {length(cut.end - cut.start)}</small>
    <div className="ve-frames">
      {on("9:16") ? <div ref={box} className="ve-frame" data-kind="v" role="slider" tabIndex={0} aria-label="Enquadramento do 9:16" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(cut.x * 100)} onPointerDown={drag}
        onKeyDown={event => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); place(cut.x + (event.key === "ArrowLeft" ? -.02 : .02)); } }}>{image && <img src={image} alt="" style={{ objectPosition: `${cut.x * 100}% 50%` }}/>}</div> : <div className="ve-frame" data-kind="v" data-off="true">Sem 9:16</div>}
      {on("16:9") ? <div className="ve-frame" data-kind="h">{image && <img src={image} alt=""/>}</div> : <div className="ve-frame" data-kind="h" data-off="true">Sem 16:9</div>}</div>
    <div className="ve-row">{FORMATS.map(format => <button key={format} type="button" className="ve-chip" aria-pressed={on(format)} onClick={() => onChange({ formats: FORMATS.filter(name => name === format ? !on(name) : on(name)) })}><i style={format === "9:16" ? { width: 9, height: 14 } : { width: 16, height: 10 }}/>{format}</button>)}</div>
  </article>;
}
