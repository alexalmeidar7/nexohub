import { useCallback, useEffect, useMemo, useState } from "react";
import { LogOut, Maximize2, Minimize2, Pause, Play, Loader2, Radio, Tv, Volume2, VolumeX } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useDesktopMusicMode } from "@/hooks/useDesktopMusicMode";
import { useAlbumColors } from "@/hooks/useAlbumColors";
import { installLocalSupabase } from "@/lib/localSupabase";
import { STATION_SETTINGS_ID } from "@/lib/vmixData";
import { fetchTrackCover, getTrackCoverSync } from "@/lib/musicCoverResolver";
import { mountPlayerVideoHost, parkPlayerVideoHost } from "@/lib/playerVideoHost";
import { resolveEffectiveOnAir } from "@/lib/onAirResolver";
import { stationNow, stationZone } from "@/lib/stationZone";
import { createDesktopRequest } from "./LocalHouseMixWorkspace";
import LocalStationPlayer, { readStationPlayer, STATION_PLAYER_EVENT, type StationPlayerState } from "./LocalStationPlayer";
import "./station-player.css";

type Row = Record<string, unknown> & { id: string; nome?: string; horario_inicio?: string; horario_fim?: string };
const send = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));
const names = (list: string[]) => list.length > 1 ? list.slice(0, -1).join(", ") + " e " + list[list.length - 1] : list[0] ?? "";

/** The separate Player: the station's own channels, with what is on air, from the station's database. */
export default function StationPlayerWindow() {
  const mode = useDesktopMusicMode(), desktop = window.houseMixDesktop!;
  const request = useMemo(() => createDesktopRequest(desktop), [desktop]);
  const owner = mode.kind === "local" ? mode.config.sourceOwner : null, slug = mode.kind === "local" ? mode.config.slug ?? "" : "";
  const ready = useMemo(() => { if (!request || !owner) return false; installLocalSupabase(supabase as unknown as Parameters<typeof installLocalSupabase>[0], request, { owner, slug }, STATION_SETTINGS_ID); return true; }, [request, owner, slug]);
  const [player, setPlayer] = useState<StationPlayerState | null>(readStationPlayer), [song, setSong] = useState<{ title: string; artist: string } | null>(null), [cover, setCover] = useState("");
  const [programs, setPrograms] = useState<Row[]>([]), [people, setPeople] = useState<Row[]>([]), [now, setNow] = useState(() => new Date()), [full, setFull] = useState(false);

  useEffect(() => { const show = (event: Event) => setPlayer((event as CustomEvent<StationPlayerState>).detail); window.addEventListener(STATION_PLAYER_EVENT, show); return () => window.removeEventListener(STATION_PLAYER_EVENT, show); }, []);
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    let live = true;
    const show = (value: unknown) => {
      const state = (value as { state?: { playable?: boolean; musica?: string; artista?: string } } | null)?.state;
      if (!live || value === null) return;
      if (!state?.playable || !state.musica) { setSong(null); setCover(""); return; }
      const title = state.musica, artist = state.artista ?? "";
      setSong({ title, artist }); setCover(getTrackCoverSync(title, artist) ?? "");
      void fetchTrackCover(title, artist).then(found => { if (live && found) setCover(found); }).catch(() => {});
    };
    const off = desktop.onLocalMusic?.(show);
    void desktop.localMusic?.("last").then(value => { if (value) show(value); }).catch(() => {});
    return () => { live = false; off?.(); };
  }, [desktop]);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const read = () => void Promise.all([supabase.from("programas").select("*"), supabase.from("apresentadores").select("*")]).then(([list, faces]) => {
      if (!live) return;
      if (list.data) setPrograms(list.data as unknown as Row[]);
      if (faces.data) setPeople(faces.data as unknown as Row[]);
    }).catch(() => {});
    read(); const timer = setInterval(read, 60_000);
    return () => { live = false; clearInterval(timer); };
  }, [ready]);

  const local = stationNow(now);
  const program = useMemo(() => resolveEffectiveOnAir(programs.filter(row => row.ativo !== false && !row.deleted_at) as never[], now, stationZone()).current as unknown as Row | null, [programs, now]);
  const hosts = useMemo(() => { const ids = [...(Array.isArray(program?.apresentadores_ids) ? program!.apresentadores_ids as string[] : []), program?.apresentador_id as string].filter(Boolean); return people.filter(person => ids.includes(person.id)); }, [people, program]);
  const channel = player?.activeChannel, video = Boolean(channel?.type.includes("video")) && Boolean(player?.isPlaying || player?.isLoading);
  const slot = useCallback((node: HTMLDivElement | null) => { if (node) mountPlayerVideoHost(node); else parkPlayerVideoHost(); }, []);
  const art = cover || channel?.art || player?.station.logo || "";
  const colors = useAlbumColors(cover || null);
  const go = (index: number) => { if (!player || index === player.activeIdx) return; const step = index - player.activeIdx; for (let n = 0; n < Math.abs(step); n++) send(step > 0 ? "player:next" : "player:prev"); };
  const playing = Boolean(player?.isPlaying || player?.isLoading);
  if (!ready || !owner) return <main className="sp"/>;
  return <main className="sp" style={{ ["--sp-cor" as string]: colors?.[0] || "#0b3fb8" }}>
    <LocalStationPlayer owner={owner}/>
    <header className="sp-top">
      {player?.station.logo ? <img src={player.station.logo} alt={player.station.nome}/> : <strong>{player?.station.nome}</strong>}
      <time>{String(local.getHours()).padStart(2, "0")}:{String(local.getMinutes()).padStart(2, "0")}</time>
      <button type="button" aria-label={full ? "Sair da tela cheia" : "Tela cheia"} title={full ? "Sair da tela cheia" : "Tela cheia"} onClick={() => void desktop.toggleFullscreen().then(setFull)}>{full ? <Minimize2 size={19}/> : <Maximize2 size={19}/>}</button>
      <button type="button" aria-label="Sair" title="Sair" onClick={() => void desktop.localAccount?.("sign-out").then(() => location.reload())}><LogOut size={19}/></button>
    </header>
    <section className="sp-stage" data-video={video}>
      <div className="sp-art">{video ? <div ref={slot} className="sp-video"/> : art ? <img key={art} src={art} alt=""/> : <Radio size={96} strokeWidth={1.2}/>}</div>
      <div className="sp-now">
        {song ? <><h1 key={song.title}>{song.title}</h1><p className="sp-artist">{song.artist}</p></> : <h1>{program?.nome || player?.station.nome}</h1>}
        {program && <div className="sp-program">{hosts.map(host => typeof host.foto === "string" && host.foto ? <img key={host.id} src={host.foto} alt=""/> : null)}
          <p><b>{program.nome}</b><span>{String(program.horario_inicio).slice(0, 5)} às {String(program.horario_fim).slice(0, 5)}{hosts.length ? `, com ${names(hosts.map(host => String(host.nome ?? "")).filter(Boolean))}` : ""}</span></p></div>}
        <div className="sp-controls">
          <button type="button" className="sp-play" disabled={!channel} aria-label={playing ? "Pausar" : "Tocar"} onClick={() => send("player:toggle")}>{player?.isLoading ? <Loader2 size={30} className="animate-spin"/> : playing ? <Pause size={30} fill="currentColor"/> : <Play size={30} fill="currentColor"/>}</button>
          <button type="button" aria-label={player?.isMuted ? "Ligar o som" : "Tirar o som"} onClick={() => send("player:volume", { volume: player?.isMuted || !player?.volume ? .8 : 0 })}>{player?.isMuted ? <VolumeX size={22}/> : <Volume2 size={22}/>}</button>
          <input type="range" min={0} max={1} step={.01} aria-label="Volume" value={player?.isMuted ? 0 : player?.volume ?? .8} onChange={event => send("player:volume", { volume: Number(event.target.value) })}/>
        </div>
      </div>
    </section>
    <nav className="sp-channels" aria-label="Canais">
      {player && !player.channels.length && <p>Nenhum canal cadastrado. Adicione no House Mix, em Configuração do Player.</p>}
      {player?.channels.map((item, index) => <button key={item.id} type="button" aria-pressed={index === player.activeIdx} onClick={() => go(index)}>{item.art ? <img src={item.art} alt=""/> : item.type.includes("video") ? <Tv size={24}/> : <Radio size={24}/>}<span>{item.nome}<small>{item.type.includes("video") ? "Vídeo ao vivo" : "Áudio ao vivo"}</small></span></button>)}
    </nav>
  </main>;
}
