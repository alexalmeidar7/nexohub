import { Mic, Music2 } from "lucide-react";

type Program = { nome?: string | null; horario_inicio?: string | null; horario_fim?: string | null; apresentador_nome?: string | null; apresentador_foto?: string | null } | null | undefined;
const hours = (program: Program) => program ? `${program.horario_inicio?.slice(0, 5) || "--:--"} às ${program.horario_fim?.slice(0, 5) || "--:--"}` : "";
/** Category as people read it: CAMERAS → Câmeras. */
const NAMES: Record<string, string> = { CAMERAS: "Câmeras", AUDIO: "Áudio", ÁUDIO: "Áudio", DIVS: "Divs", GRAVACAO: "Gravação", GRAVAÇÃO: "Gravação", VINHETAS: "Vinhetas" };
export const categoryName = (value: string) => { const key = value.trim().toLocaleUpperCase("pt-BR"); return NAMES[key] ?? (value === key ? key.charAt(0) + key.slice(1).toLocaleLowerCase("pt-BR") : value); };

/** Layout B of the vMix Control: Passou / No ar / A seguir. Only what is on air is bold. */
export default function VmixNowBar({ previous, current, next, currentName, currentHours, nextHours, song, podcast, progress }: {
  previous: Program; current: Program; next: Program; currentName: string; currentHours?: string; nextHours?: string; progress: number; podcast: boolean;
  song?: { titulo?: string; artista?: string; capa?: string } | null;
}) {
  const presenter = current?.apresentador_nome;
  return <div role="region" aria-label="Programação do estúdio" className="vb-now">
    <div className="vb-side"><small>Passou</small><span title={previous?.nome ?? ""}>{previous?.nome || "Sem programa"}</span><small>{hours(previous)}</small></div>
    <div className="vb-air">
      {!podcast && (song?.capa ? <img src={song.capa} alt="" className="vb-cover"/> : <div className="vb-cover vb-empty"><Music2 size={24}/></div>)}
      <div className="vb-program"><small><i/>No ar</small><strong title={currentName}>{currentName}</strong><small>{currentHours || "Sem horário"}</small></div>
      {!podcast && <div className="vb-song"><small>Tocando</small><b title={song?.titulo}>{song?.titulo || "Música não identificada"}</b><span title={song?.artista}>{song?.artista || ""}</span></div>}
      <div className="vb-presenter" title={presenter || "Locutor"}>{current?.apresentador_foto ? <img src={current.apresentador_foto} alt=""/> : <Mic size={24}/>}<span>{presenter || "Locutor"}</span></div>
      <div aria-hidden className="vb-progress"><i style={{ width: `${progress}%` }}/></div>
    </div>
    <div className="vb-side vb-right"><small>A seguir</small><span title={next?.nome ?? ""}>{next?.nome || "Sem programa"}</span><small>{nextHours || hours(next)}</small></div>
  </div>;
}
