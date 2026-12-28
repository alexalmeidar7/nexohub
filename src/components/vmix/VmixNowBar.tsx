import { useCallback, useState } from "react";
import { Music2, Radio } from "lucide-react";
import { PresenterScore, PresenterStage, type StagePresenter } from "./VmixPresenterStage";

type Program = { nome?: string | null; horario_inicio?: string | null; horario_fim?: string | null; apresentador_nome?: string | null; apresentador_foto?: string | null; apresentadores_lista?: StagePresenter[] } | null | undefined;
const hours = (program: Program) => program ? `${program.horario_inicio?.slice(0, 5) || "--:--"} às ${program.horario_fim?.slice(0, 5) || "--:--"}` : "";
/** Category as people read it: CAMERAS → Câmeras. */
const NAMES: Record<string, string> = { CAMERAS: "Câmeras", AUDIO: "Áudio", ÁUDIO: "Áudio", DIVS: "Divs", GRAVACAO: "Gravação", GRAVAÇÃO: "Gravação", VINHETAS: "Vinhetas" };
export const categoryName = (value: string) => { const key = value.trim().toLocaleUpperCase("pt-BR"); return NAMES[key] ?? (value === key ? key.charAt(0) + key.slice(1).toLocaleLowerCase("pt-BR") : value); };
/** Hours as people read them, without the seconds of the database. */
const short = (value?: string) => value?.replace(/(\d{1,2}:\d{2}):\d{2}/g, "$1");
const isBreak = (value?: string) => /^(?:break|intervalo(?: comercial)?|commercial break)$/i.test((value ?? "").trim());

/** Layout B of the vMix Control: Passou / No ar / A seguir. Only what is on air is bold. */
export default function VmixNowBar({ previous, current, next, currentName, currentHours, nextHours, song, podcast, progress, logo, userId }: {
  previous: Program; current: Program; next: Program; currentName: string; currentHours?: string; nextHours?: string; progress: number; podcast: boolean;
  song?: { titulo?: string; artista?: string; capa?: string } | null; logo?: string; userId?: string;
}) {
  const [shown, setShown] = useState("");
  const onShow = useCallback((name: string) => setShown(name), []);
  const presenters = current?.apresentadores_lista?.length ? current.apresentadores_lista : current?.apresentador_nome ? [{ nome: current.apresentador_nome, foto: current.apresentador_foto }] : [];
  const pause = isBreak(song?.titulo) || isBreak(song?.artista);
  const cover = pause ? logo : song?.capa;
  return <div role="region" aria-label="Programação do estúdio" className="vb-now">
    <div className="vb-side"><small>Passou</small><span title={previous?.nome ?? ""}>{previous?.nome || "Sem programa"}</span><small>{hours(previous)}</small></div>
    <div className="vb-air">
      <div className="vb-program"><small><i/>No ar</small><strong title={currentName}>{currentName}</strong><small>{short(currentHours) || "Sem horário"}</small></div>
      {!podcast && <>
        {cover ? <img key={cover} src={cover} alt="" className={"vb-cover" + (pause ? " vb-logo" : "")}/> : <div className="vb-cover vb-empty">{pause ? <Radio size={26}/> : <Music2 size={26}/>}</div>}
        <div className="vb-song">{pause ? <b>Intervalo</b> : <><small>Tocando</small><b title={song?.titulo}>{song?.titulo || "Música não identificada"}</b><span title={song?.artista}>{song?.artista || ""}</span></>}</div>
      </>}
      <PresenterStage presenters={presenters} onShow={onShow}/>
      <PresenterScore name={shown} userId={userId}/>
      <div aria-hidden className="vb-progress"><i style={{ width: `${progress}%` }}/></div>
    </div>
    <div className="vb-side vb-right"><small>A seguir</small><span title={next?.nome ?? ""}>{next?.nome || "Sem programa"}</span><small>{short(nextHours) || hours(next)}</small></div>
  </div>;
}
