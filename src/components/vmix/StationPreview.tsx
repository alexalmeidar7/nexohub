import { useEffect, useRef, useState } from "react";
import { Maximize2, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { ICE, StationView } from "@/lib/stationView";
import { VmixPreviewSession } from "@/lib/vmixPreviewSession";
import { captureNdiPreview, type PreviewVideoRate } from "@/lib/vmixPreviewMedia";
import FloatingNdiPreview from "./FloatingNdiPreview";

const AUDIO = "vmix:preview-audio:station", WATCHERS = 4, RATE: PreviewVideoRate = 900;
type Props = Omit<React.ComponentProps<typeof FloatingNdiPreview>, "controls" | "settings" | "onSources" | "onImage" | "onPreviewHidden">;

/** The preview of the vMix Control in the station. "Transmitir" shows it to the other vMix Controls, inside and outside the
 *  station; the ones without a video of their own see it by themselves. */
export default function StationPreview({ request, ...preview }: Props & { request: (operation: never, value?: unknown) => Promise<unknown> }) {
  const [room, setRoom] = useState<StationView | null>(null), [host, setHost] = useState<{ id: string; name: string } | null>(null), [supported, setSupported] = useState(true);
  const [sending, setSending] = useState(false), [busy, setBusy] = useState(false), [watchers, setWatchers] = useState(0);
  const [sources, setSources] = useState<{ name: string; address: string }[]>([]), [image, setImage] = useState<HTMLImageElement | null>(null);
  const [audio, setAudio] = useState(() => { try { return localStorage.getItem(AUDIO) || ""; } catch { return ""; } });
  const [own, setOwn] = useState(false), [stream, setStream] = useState<MediaStream | null>(null), [status, setStatus] = useState(""), [muted, setMuted] = useState(true);
  const video = useRef<HTMLVideoElement>(null), current = useRef({ image, audio }); current.current = { image, audio };
  useEffect(() => {
    const next = new StationView(request as never); setRoom(next);
    const off = next.listen(() => { setSupported(next.supported); setHost(next.state.hostId ? { id: next.state.hostId, name: next.hostName } : null); });
    return () => { off(); next.close(); };
  }, [request]);

  // Showing: one connection for each computer that asks.
  useEffect(() => {
    if (!room || !sending) return;
    const open = new Map<string, VmixPreviewSession>(), count = () => setWatchers(open.size);
    const off = room.listenMedia(note => {
      if (note.kind === "stop" && open.has(note.sender)) { const gone = open.get(note.sender)!; open.delete(note.sender); count(); window.setTimeout(() => gone.close(), 0); return; }
      if (note.kind !== "hello" || note.target !== room.actorId || open.has(note.sender)) return;
      if (open.size >= WATCHERS) { void room.sendMedia({ kind: "error", target: note.sender, session: note.session, message: `Já são ${WATCHERS} computadores assistindo. Feche um deles.` }); return; }
      const link = new VmixPreviewSession(room.forViewer(note.sender, note), true, ICE, said => { if (/sem operador/.test(said) && open.get(note.sender) === link) { open.delete(note.sender); count(); window.setTimeout(() => link.close(), 0); } }, () => {});
      link.setPublisher((signal, rate) => captureNdiPreview(current.current.image!, current.current.audio, signal, rate)); open.set(note.sender, link); count();
    });
    void room.sendMedia({ kind: "status", enabled: true });
    return () => { off(); for (const link of open.values()) link.close(); open.clear(); count(); void room.sendMedia({ kind: "status", enabled: false }); void room.hide(); };
  }, [room, sending]);

  const other = host && host.id !== room?.actorId ? host : null, watching = Boolean(other && !sending && !own && (!image || stream));
  // Whoever has a video of its own keeps it, and chooses to see the other one.
  const [asked, setAsked] = useState(false), remote = Boolean(other && !sending && (watching || asked) && !own);
  useEffect(() => { if (!other) { setOwn(false); setAsked(false); } }, [other]);
  useEffect(() => {
    if (!room || !remote) return;
    const link = new VmixPreviewSession(room, false, ICE, setStatus, setStream); link.watch(RATE);
    return () => { link.close(); setStream(null); };
  }, [room, remote]);
  useEffect(() => { if (video.current) { video.current.srcObject = stream; if (stream) void video.current.play().catch(() => {}); } }, [stream, remote]);

  const toggle = async () => {
    if (sending) { setSending(false); return; }
    if (!supported) { toast.error("Atualize o House Mix do computador principal para transmitir."); return; }
    if (!image) { toast.error("Escolha primeiro o vídeo do estúdio, em Vídeo e áudio."); return; }
    setBusy(true);
    try { const label = (await window.houseMixDesktop?.teamAccess?.({ op: "people" }).catch(() => null)) as { mine?: { person?: { name: string } | null; place?: string } } | null; await room!.show(label?.mine?.person?.name || label?.mine?.place || ""); setSending(true); }
    catch (error) { toast.error(String(error).includes("vmix_view_busy") ? `${other?.name || "Outro computador"} já está transmitindo.` : "Não consegui falar com o computador principal. Tente de novo."); }
    finally { setBusy(false); }
  };
  // The video was closed or changed: what is being shown stops with it.
  useEffect(() => { if (!image && sending) { const timer = window.setTimeout(() => setSending(false), 15_000); return () => window.clearTimeout(timer); } }, [image, sending]);
  const button = "flex-1 rounded-md px-2 py-2 text-[11px] font-bold text-white disabled:opacity-40 ";
  if (remote) return <aside aria-label="Vídeo do estúdio" className="relative w-full min-w-0 overflow-hidden rounded-xl border border-[#314766] bg-[#111b2d] text-white shadow-2xl">
    <header className="flex items-center gap-2 border-b border-[#314766] bg-[#17243d] px-3 py-2"><span className={`h-2 w-2 rounded-full ${stream ? "bg-lime-400" : "bg-slate-500"}`}/><span className="flex-1 truncate text-[10px] font-black uppercase">{other!.name ? `Ao vivo de ${other!.name}` : "Ao vivo do estúdio"}</span>
      <button type="button" className="rounded-full bg-slate-700 px-3 py-1.5 text-[12px] font-bold" onClick={() => { setAsked(false); setOwn(true); }}>Usar o meu vídeo</button>
      <button type="button" aria-label={muted ? "Ouvir" : "Silenciar"} title={muted ? "Ouvir" : "Silenciar"} disabled={!stream?.getAudioTracks().length} className="p-1 disabled:opacity-40" onClick={() => setMuted(value => !value)}>{muted ? <VolumeX size={15}/> : <Volume2 size={15}/>}</button>
      <button type="button" aria-label="Tela cheia" title="Tela cheia" disabled={!stream} className="p-1 disabled:opacity-40" onClick={() => void video.current?.requestFullscreen?.().catch(() => {})}><Maximize2 size={13}/></button></header>
    <div className="p-2">
      <div className="vb-pv-row"><div className="relative aspect-video overflow-hidden rounded-md bg-black"><video ref={video} autoPlay playsInline muted={muted} className="h-full w-full object-contain"/>
        {!stream && <div role="status" className="absolute inset-0 grid place-items-center px-4 text-center text-[12px] text-slate-300">{status || "Conectando ao vídeo do estúdio"}</div>}</div>{preview.meter}</div></div></aside>;
  const controls = <><button type="button" aria-pressed={sending} disabled={busy} onClick={() => void toggle()} title={sending ? `${watchers} assistindo` : "Mostrar este vídeo nos outros vMix Control"} className={button + (sending ? "bg-red-700" : "bg-blue-600")}>{sending ? watchers ? `Parar (${watchers} vendo)` : "Parar transmissão" : "Transmitir"}</button>
    {other && !sending && <button type="button" className={button + "bg-slate-700"} onClick={() => { setOwn(false); setAsked(true); }}>Ver {other.name || "o estúdio"}</button>}</>;
  const settings = <label className="mt-2 block text-[10px] text-slate-300">Áudio da mesa · fonte NDI (se quiser enviar som)
    <select value={audio} onChange={event => { setAudio(event.target.value); try { localStorage.setItem(AUDIO, event.target.value); } catch { /* chosen again next time */ } }} className="mt-1 h-8 w-full min-w-0 rounded border border-[#314766] bg-[#0c1525] px-2 text-[10px] text-white"><option value="">Só o vídeo, sem som</option>
      {audio && !sources.some(item => item.name === audio) && <option value={audio}>{audio} (aguardando rede)</option>}{sources.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label>;
  return <FloatingNdiPreview {...preview} controls={controls} settings={settings} onSources={setSources} onImage={setImage} onPreviewHidden={() => setSending(false)}/>;
}
