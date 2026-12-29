import { useCallback, useState } from "react";
import { Music2, Radio } from "lucide-react";
import { hoursSpan } from "@/lib/programHours";
import { Swap } from "./Swap";
import { PresenterScore, PresenterStage, type StagePresenter } from "./VmixPresenterStage";

type Program = { nome?: string | null; horario_inicio?: string | null; horario_fim?: string | null; apresentador_nome?: string | null; apresentador_foto?: string | null; apresentadores_lista?: StagePresenter[] } | null | undefined;
const hours = (program: Program) => program ? `${program.horario_inicio?.slice(0, 5) || "--:--"} às ${program.horario_fim?.slice(0, 5) || "--:--"}` : "";
/** Category as people read it: CAMERAS → Câmeras. */
const NAMES: Record<string, string> = { CAMERAS: "Câmeras", AUDIO: "Áudio", ÁUDIO: "Áudio", DIVS: "Divs", GRAVACAO: "Gravação", GRAVAÇÃO: "Gravação", VINHETAS: "Vinhetas" };
export const categoryName = (value: string) => { const key = value.trim().toLocaleUpperCase("pt-BR"); return NAMES[key] ?? (value === key ? key.charAt(0) + key.slice(1).toLocaleLowerCase("pt-BR") : value); };
/** Hours as people read them, without the seconds of the database. */
const short = (value?: string) => value?.replace(/(\d{1,2}:\d{2}):\d{2}/g, "$1");
const isBreak = (value?: string) => /^(?:break|intervalo(?: comercial)?|commercial break)$/i.test((value ?? "").trim());

/** Minutes since the start, as people say them: "31 min", "1h05". */
export function elapsedText(hoursText: string | undefined, progress: number) {
  const [start, end] = hoursText?.match(/\d{1,2}:\d{2}(?::\d{2})?/g) ?? [], span = hoursSpan(start, end);
  if (!span) return "";
  const minutes = Math.floor((span.to - span.from) * Math.min(100, Math.max(0, progress)) / 6000 + 1e-6);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}

/** The top of the vMix Control: presenter, programme, song in the middle over the colours of its cover, next and last. */
export default function VmixNowBar({ previous, current, next, currentName, currentHours, nextHours, song, podcast, progress, logo, userId }: {
  previous: Program; current: Program; next: Program; currentName: string; currentHours?: string; nextHours?: string; progress: number; podcast: boolean;
  song?: { titulo?: string; artista?: string; capa?: string } | null; logo?: string; userId?: string;
}) {
  const [shown, setShown] = useState("");
  const onShow = useCallback((name: string) => setShown(name), []);
  const presenters = current?.apresentadores_lista?.length ? current.apresentadores_lista : current?.apresentador_nome ? [{ nome: current.apresentador_nome, foto: current.apresentador_foto }] : [];
  const pause = isBreak(song?.titulo) || isBreak(song?.artista);
  const cover = pause ? logo : song?.capa, track = pause ? "intervalo" : `${song?.titulo ?? ""}|${song?.artista ?? ""}`;
  const time = short(currentHours) || hours(current), [from, to] = time.match(/\d{1,2}:\d{2}/g) ?? [], elapsed = elapsedText(currentHours || hours(current), progress), place = Math.min(100, Math.max(0, progress));
  const side = (label: string, program: Program, text: string, css: string) => <div className={"vb-side " + css}><small>{label}</small>
    <Swap id={(program?.nome ?? "") + text}><span title={program?.nome ?? ""}>{program?.nome || "Sem programa"}</span><small>{text}</small></Swap></div>;
  return <div role="region" aria-label="Programação do estúdio" className="vb-now">
    <Swap id={!podcast && !pause && cover ? cover : "sem capa"} className="vb-glow" ms={1100}>{!podcast && !pause && cover ? <img src={cover} alt=""/> : <i/>}</Swap>
    <PresenterStage presenters={presenters} onShow={onShow}/>
    <div className="vb-program">
      <small><i/>No ar</small>
      <Swap id={currentName + time}><strong title={currentName}>{currentName}</strong><small className="vb-hours">{time || "Sem horário"}</small></Swap>
      {shown && <div className="vb-who"><PresenterScore name={shown} userId={userId}/><Swap id={shown} className="vb-name"><span title={shown}>{shown}</span></Swap></div>}
    </div>
    {!podcast && <Swap id={track} className="vb-music" ms={700}><div className={"vb-cover" + (pause ? " vb-logo" : "")}>
      {cover ? <img key={cover} src={cover} alt=""/> : pause ? <Radio size={54}/> : <Music2 size={54}/>}
      <div className="vb-song">{pause ? <b>Intervalo</b> : <><small>Tocando</small><b title={song?.titulo}>{song?.titulo || "Música não identificada"}</b><span title={song?.artista}>{song?.artista || ""}</span></>}</div>
    </div></Swap>}
    <div className="vb-next">{side("A seguir", next, short(nextHours) || hours(next), "")}{side("Passou", previous, hours(previous), "vb-past")}</div>
    {from && to && <div className="vb-progress" role="progressbar" aria-label="Tempo do programa" aria-valuenow={Math.round(place)} aria-valuetext={elapsed + " no ar"}><span>{from}</span><div><i style={{ width: `${place}%` }}/><em style={{ left: `clamp(30px, ${place}%, calc(100% - 30px))` }}>{elapsed}</em></div><span>{to}</span></div>}
  </div>;
}
