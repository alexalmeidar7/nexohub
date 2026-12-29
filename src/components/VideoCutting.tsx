import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Pause, Play, Plus, Trash2 } from "lucide-react";
import { askEditor, clock, length, mark, newCut, problem, windowAt, type Cut, type Opened } from "@/lib/videoEditor";

const WINDOW = 120;
const typing = (target: EventTarget | null) => /^(?:INPUT|TEXTAREA|SELECT)$/.test((target as HTMLElement | null)?.tagName ?? "");
type Update = (update: (cuts: Cut[]) => Cut[]) => void;

/** Second step of the video editor: watch, mark the beginning and the end, as many cuts as wanted. */
export default function VideoCutting({ video, cuts, selected, copying, onCuts, onSelect, onBack, onNext }: { video: Opened; cuts: Cut[]; selected: string | null; copying: number | null; onCuts: Update; onSelect: (id: string | null) => void; onBack: () => void; onNext: () => void }) {
  const [source, setSource] = useState<{ video?: string; player?: string }>({ video: video.video, player: video.player }), [trouble, setTrouble] = useState<"" | "youtube" | "file" | "failed">(video.needsCopy ? "file" : ""), [message, setMessage] = useState("");
  const [time, setTime] = useState(0), [duration, setDuration] = useState(video.duration ?? 0), [playing, setPlaying] = useState(false), [ready, setReady] = useState(false), [from, setFrom] = useState(0), [wave, setWave] = useState<number[] | null>(null);
  const frame = useRef<HTMLIFrameElement>(null), media = useRef<HTMLVideoElement>(null), now = useRef(0), stopAt = useRef<number | null>(null), wanted = useRef<{ at: number; until: number } | null>(null), counter = useRef(cuts.length);
  const cut = cuts.find(item => item.id === selected) ?? null;

  const command = useCallback((value: { seek?: number; play?: boolean }) => {
    if (value.seek != null) { now.current = value.seek; setTime(value.seek); wanted.current = { at: value.seek, until: Date.now() + 1500 }; }
    if (media.current) { if (value.seek != null) media.current.currentTime = value.seek; if (value.play === true) void media.current.play().catch(() => {}); if (value.play === false) media.current.pause(); }
    else frame.current?.contentWindow?.postMessage({ hmVideo: value }, "*");
  }, []);
  const toggle = useCallback(() => { stopAt.current = null; command({ play: !playing }); }, [command, playing]);
  const seek = useCallback((at: number) => { stopAt.current = null; command({ seek: Math.max(0, Math.min(duration || at, at)) }); }, [command, duration]);
  const tick = useCallback((at: number, isPlaying: boolean) => {
    setPlaying(isPlaying);
    // Right after a jump the player still answers with the old place.
    if (wanted.current) { if (Math.abs(at - wanted.current.at) < 1.2 || Date.now() > wanted.current.until) wanted.current = null; else return; }
    now.current = at; setTime(at);
    if (stopAt.current !== null && at >= stopAt.current) { stopAt.current = null; command({ play: false }); }
  }, [command]);
  const copyBusy = useRef(false);
  const makeCopy = useCallback(async () => {
    if (copyBusy.current) return; copyBusy.current = true;
    setTrouble(video.kind === "file" ? "file" : "youtube"); setMessage("");
    try { const copy = await askEditor<{ video: string }>("copy", video.key); setReady(false); setSource(copy); setTrouble(""); }
    catch (reason) { setTrouble("failed"); setMessage(problem(reason)); }
    finally { copyBusy.current = false; }
  }, [video]);
  useEffect(() => { if (video.needsCopy) void makeCopy(); }, [video.needsCopy, makeCopy]);
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      const value = event.source && event.source === frame.current?.contentWindow ? event.data?.hmVideo : null; if (!value) return;
      if (value.duration) setDuration(value.duration);
      if (value.ready) setReady(true);
      // The YouTube did not let it play here (or did not answer): the program brings a light copy to watch.
      if (value.error) { void makeCopy(); return; }
      if (typeof value.time === "number") tick(value.time, Boolean(value.playing));
    };
    window.addEventListener("message", listen); return () => window.removeEventListener("message", listen);
  }, [tick, makeCopy]);
  // The page of the player did not even open (no internet): the same way out.
  useEffect(() => { if (ready || trouble || !source.player || source.video) return; const timer = window.setTimeout(() => void makeCopy(), 20_000); return () => window.clearTimeout(timer); }, [ready, trouble, source, makeCopy]);
  useEffect(() => { let live = true; void askEditor<number[] | null>("wave", video.key).then(value => { if (live) setWave(value); }).catch(() => {}); return () => { live = false; }; }, [video.key]);
  useEffect(() => { if (!playing || !source.video) return; let id = 0; const loop = () => { if (media.current) tick(media.current.currentTime, !media.current.paused); id = requestAnimationFrame(loop); }; id = requestAnimationFrame(loop); return () => cancelAnimationFrame(id); }, [playing, source.video, tick]);
  const span = duration ? Math.min(WINDOW, duration) : WINDOW;
  useEffect(() => { setFrom(old => windowAt(time, old, span, duration)); }, [time, span, duration]);

  const add = useCallback(() => { const next = newCut(now.current, duration, ++counter.current); onCuts(list => [...list, next]); onSelect(next.id); return next; }, [duration, onCuts, onSelect]);
  const setSide = useCallback((side: "start" | "end", at = now.current) => {
    const id = cut?.id ?? add().id;
    if (cut || side === "end") onCuts(list => list.map(item => item.id === id ? mark(item, side, at, duration) : item));
  }, [cut, add, duration, onCuts]);
  const watchCut = (item: Cut) => { onSelect(item.id); command({ seek: item.start, play: true }); stopAt.current = item.end; };
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (typing(event.target) || event.ctrlKey || event.altKey || event.metaKey) return;
      const key = event.key.toLowerCase(), move = event.shiftKey ? 5 : 1;
      if (key === "i") setSide("start"); else if (key === "o") setSide("end"); else if (key === " ") toggle();
      else if (key === "arrowleft") seek(now.current - move); else if (key === "arrowright") seek(now.current + move);
      else if (key === ",") seek(now.current - .1); else if (key === ".") seek(now.current + .1); else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", press); return () => window.removeEventListener("keydown", press);
  }, [setSide, seek, toggle]);

  return <section className="ve-card">
    <div className="ve-row" style={{ marginBottom: 14 }}><div className="ve-g"><h2 className="truncate">{video.title}</h2></div><button type="button" className="ve-link" onClick={onBack}>Trocar vídeo</button></div>
    <div className="ve-cutting">
      <div><div className="ve-screen">
        {source.video ? <video ref={media} src={source.video} playsInline onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={event => tick(event.currentTarget.currentTime, !event.currentTarget.paused)} onError={() => { if (!trouble) void makeCopy(); }}
            onLoadedMetadata={event => { setDuration(event.currentTarget.duration); setReady(true); if (now.current) event.currentTarget.currentTime = now.current; }}/>
          : source.player && !trouble && <iframe ref={frame} src={source.player} title={video.title} allow="autoplay; encrypted-media"/>}
        {(trouble || !ready) && <div className="ve-cover" role="status">{trouble === "failed" ? <><p>{message}</p><button type="button" className="ve-soft" onClick={() => void makeCopy()}>Tentar de novo</button></> :
          <><Loader2 className="animate-spin" size={30}/><p>{trouble === "youtube" ? "O YouTube não deixa este vídeo tocar aqui. Baixando uma cópia leve só para você marcar." : trouble === "file" ? "Preparando uma cópia leve para assistir. O corte sai do arquivo original." : "Abrindo o vídeo"}{copying !== null && trouble ? ` ${copying}%` : ""}</p></>}</div>}
      </div>
      <div className="ve-controls"><button type="button" className="ve-round" aria-label="Voltar 1 segundo" title="Voltar 1 segundo" onClick={() => seek(now.current - 1)}><ChevronLeft size={19}/></button>
        <button type="button" className="ve-play" aria-label={playing ? "Pausar" : "Tocar"} title={playing ? "Pausar" : "Tocar"} onClick={toggle}>{playing ? <Pause size={22} fill="currentColor"/> : <Play size={22} fill="currentColor"/>}</button>
        <button type="button" className="ve-round" aria-label="Avançar 1 segundo" title="Avançar 1 segundo" onClick={() => seek(now.current + 1)}><ChevronRight size={19}/></button>
        <time>{clock(time, true)} <span>/ {clock(duration)}</span></time>
        <button type="button" className="ve-soft" onClick={() => setSide("start")}>Marcar início <kbd>I</kbd></button><button type="button" className="ve-soft" onClick={() => setSide("end")}>Marcar fim <kbd>O</kbd></button></div></div>
      <div className="ve-list"><h3>Cortes marcados <span className="ve-dim">{cuts.length || ""}</span></h3>
        {!cuts.length && <p className="ve-dim" style={{ marginBottom: 10 }}>Vá até o começo do trecho e clique em Marcar início. Depois, vá até o final e clique em Marcar fim.</p>}
        <div>{cuts.map((item, index) => <div key={item.id} className="ve-cut" data-on={item.id === selected} onClick={() => { if (item.id !== selected) { onSelect(item.id); seek(item.start); } }}><i>{index + 1}</i>
          <div className="ve-g"><input aria-label={`Nome do corte ${index + 1}`} value={item.name} maxLength={90} onChange={event => { const name = event.target.value; onCuts(list => list.map(entry => entry.id === item.id ? { ...entry, name } : entry)); }}/><small className="block">{clock(item.start)} até {clock(item.end)}, {length(item.end - item.start)}</small></div>
          <button type="button" className="ve-icon" aria-label={`Ver o corte ${index + 1}`} title="Ver o corte" onClick={event => { event.stopPropagation(); watchCut(item); }}><Play size={17}/></button>
          <button type="button" className="ve-icon" aria-label={`Apagar o corte ${index + 1}`} title="Apagar" onClick={event => { event.stopPropagation(); onCuts(list => list.filter(entry => entry.id !== item.id)); if (item.id === selected) onSelect(null); }}><Trash2 size={17}/></button></div>)}</div>
        {cuts.length > 0 && <button type="button" className="ve-tint" onClick={add}><Plus size={17}/>Marcar outro corte</button>}
        <button type="button" className="ve-go" disabled={!cuts.length} onClick={onNext}>Continuar para o formato</button></div>
    </div>
    <Timeline time={time} duration={duration} from={from} span={span} wave={wave} cuts={cuts} selected={selected} onSeek={seek} onSide={setSide}/>
  </section>;
}

function Timeline({ time, duration, from, span, wave, cuts, selected, onSeek, onSide }: { time: number; duration: number; from: number; span: number; wave: number[] | null; cuts: Cut[]; selected: string | null; onSeek: (at: number) => void; onSide: (side: "start" | "end", at: number) => void }) {
  const line = useRef<HTMLDivElement>(null), all = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  // While something is dragged, the answers of the screen keep changing: always the newest ones.
  const latest = useRef({ onSeek, onSide }); latest.current = { onSeek, onSide };
  const place = (at: number) => `${(at - from) / span * 100}%`, share = (at: number) => duration ? `${at / duration * 100}%` : "0%";
  useEffect(() => {
    const area = canvas.current; if (!area) return;
    const draw = () => {
      const width = area.clientWidth, height = area.clientHeight, scale = window.devicePixelRatio || 1, pen = area.getContext("2d"); if (!pen || !width) return;
      area.width = width * scale; area.height = height * scale; pen.scale(scale, scale); pen.fillStyle = "#a9b8d6";
      for (let x = 0; x < width; x += 6) {
        const first = Math.floor((from + x / width * span) * 4), last = Math.max(first + 1, Math.floor((from + (x + 6) / width * span) * 4)); let top = 0;
        if (wave) for (let n = first; n < last; n++) top = Math.max(top, wave[n] ?? 0);
        const tall = wave ? Math.max(3, top / 100 * (height - 16)) : 4; pen.beginPath(); pen.roundRect(x, (height - tall) / 2, 4, tall, 2); pen.fill();
      }
    };
    draw(); const watch = new ResizeObserver(draw); watch.observe(area); return () => watch.disconnect();
  }, [wave, from, span]);
  const drag = (event: React.PointerEvent, box: HTMLElement | null, start: number, wide: number, move: (at: number) => void) => {
    if (!box || event.button !== 0) return; event.preventDefault(); event.stopPropagation();
    const area = box.getBoundingClientRect(), at = (x: number) => start + Math.min(1, Math.max(0, (x - area.left) / area.width)) * wide, follow = (next: PointerEvent) => move(at(next.clientX)), end = () => { window.removeEventListener("pointermove", follow); window.removeEventListener("pointerup", end); };
    move(at(event.clientX)); window.addEventListener("pointermove", follow); window.addEventListener("pointerup", end);
  };
  const current = cuts.find(item => item.id === selected), seekTo = (at: number) => latest.current.onSeek(at);
  const grip = (side: "start" | "end", at: number) => <button type="button" className="ve-grip" style={side === "start" ? { left: 0 } : { right: 0 }} aria-label={`${side === "start" ? "Início" : "Fim"} do corte, ${clock(at, true)}`} onPointerDown={event => drag(event, line.current, from, span, next => latest.current.onSide(side, next))}
    onKeyDown={event => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); event.nativeEvent.stopImmediatePropagation(); onSide(side, at + (event.key === "ArrowLeft" ? -.1 : .1)); } }}/>;
  return <div><div ref={line} className="ve-line" onPointerDown={event => drag(event, line.current, from, span, seekTo)}><canvas ref={canvas}/>
    {cuts.filter(item => item.id !== selected && item.end > from && item.start < from + span).map(item => <div key={item.id} className="ve-other" style={{ left: place(item.start), width: `${(item.end - item.start) / span * 100}%` }}/>)}
    {current && current.end > from && current.start < from + span && <div className="ve-sel" style={{ left: place(current.start), width: `${(current.end - current.start) / span * 100}%` }}><span>{length(current.end - current.start)}</span>{grip("start", current.start)}{grip("end", current.end)}</div>}
    <div className="ve-head" style={{ left: place(time) }}/></div>
    <div className="ve-ticks" aria-hidden>{[0, .25, .5, .75, 1].map(part => <span key={part}>{clock(from + span * part)}</span>)}</div>
    {duration > span && <div ref={all} className="ve-all" role="slider" tabIndex={0} aria-label="Vídeo inteiro" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(time)} aria-valuetext={clock(time)} onPointerDown={event => drag(event, all.current, 0, duration, seekTo)}>
      <i className="ve-win" style={{ left: share(from), width: share(span) }}/>{cuts.map(item => <i key={item.id} className="ve-in" style={{ left: share(item.start), width: share(item.end - item.start) }}/>)}<i className="ve-at" style={{ left: share(time) }}/></div>}
  </div>;
}
