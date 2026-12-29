import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Image, Loader2, MessageSquare, Newspaper, Palette, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { NEWS_THEMES, newsTheme } from "@/lib/newsThemes";
import { localStation } from "@/lib/localSupabase";
import { scriptOfDay, scriptParts, type DayRow, type ScriptRow } from "@/lib/scriptsOfDay";
import { imageAddress, pill } from "./RoteiroNews";
import { danger, soft, strong } from "../jornalismo/ui";

type Program = { id: string; nome: string; estudio: string; horario_inicio: string; horario_fim: string; dias_semana: string[] | string | null };
type Tab = "hoje" | "agendados" | "anteriores";
const COLORS = { green: "text-[#0b7a4b]", blue: "text-[#0047d4]", amber: "text-[#7c4a00]", gray: "text-[#4a5b73]" };
const State = ({ row }: { row: DayRow }) => <span className={"inline-flex shrink-0 items-center gap-1.5 text-[13px] font-bold " + COLORS[row.state.color]}><i aria-hidden="true" className="h-2 w-2 rounded-full bg-current"/>{row.state.text}</span>;

/** Roteiros: the programmes on the left, the whole script of the chosen one on the right. */
export default function ScriptsList({ programs, scripts, scheduled, selected, onSelect, onNew, onEdit, onSend, onShare, onRemove, onCards, onPauta }: {
  programs: Program[]; scripts: ScriptRow[]; scheduled: ScriptRow[]; selected: string; onSelect: (key: string) => void;
  onNew: (programId?: string) => void; onEdit: (row: ScriptRow, focus?: { bi: number; ni: number }) => void; onSend: (row: ScriptRow) => Promise<void>; onShare: (row: ScriptRow) => Promise<void>; onRemove: (row: ScriptRow) => Promise<void>;
  onCards: (row: ScriptRow) => void; onPauta?: () => void;
}) {
  const [tab, setTab] = useState<Tab>("hoje"), [open, setOpen] = useState(false), [busy, setBusy] = useState(""), [asking, setAsking] = useState(false), [minute, setMinute] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setMinute(Date.now()), 60_000); return () => window.clearInterval(timer); }, []);
  const lists = useMemo(() => scriptOfDay(programs, scripts, scheduled, new Date(minute)), [programs, scripts, scheduled, minute]);
  // A script saved for another day opens in the list where it is.
  useEffect(() => { if (selected && !lists.hoje.some(row => row.key === selected)) { const where = (["agendados", "anteriores"] as Tab[]).find(name => lists[name].some(row => row.key === selected)); if (where) setTab(where); } }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = lists[tab], current = shown.find(row => row.key === selected) ?? shown.find(row => row.onAir) ?? shown.find(row => row.script) ?? shown[0];
  useEffect(() => { setAsking(false); }, [current?.key]);
  const act = async (name: string, task: () => Promise<void>) => { setBusy(name); try { await task(); } finally { setBusy(""); } };
  const script = current?.script ?? null, parts = scriptParts(script), filled = parts.blocks.some(b => b.noticias.some(n => n.titulo?.trim()));
  const wait = <Loader2 size={16} className="animate-spin"/>, names = parts.people.map(p => p.nome).filter(Boolean);
  const EMPTY = { hoje: "Nenhum programa na grade de hoje.", agendados: "Nenhum roteiro agendado.", anteriores: "Nenhum roteiro de outros dias." };
  return <div className="flex h-full min-h-0 flex-col text-[#0a2540]" style={{ fontFamily: "'Montserrat', sans-serif" }}>
    <header className={(open ? "hidden lg:flex " : "flex ") + "shrink-0 flex-wrap items-center gap-3 border-b border-[#e6ebf3] bg-white px-4 py-4 sm:px-6"}>
      <div className="min-w-[180px] flex-1"><h2 className="text-[22px] font-extrabold !normal-case !tracking-tight !text-[#0a2540]">Roteiros</h2><p className="mt-0.5 text-[13.5px] text-[#4a5b73]">Escolha um programa para ver o roteiro inteiro.</p></div>
      <button type="button" onClick={() => onNew()} className={pill + "!h-11 !px-5 !text-[14px] " + strong}><Plus size={16}/>Novo roteiro</button>
    </header>
    <div className="flex min-h-0 flex-1">
      <div className={"roteiro-scroll w-full shrink-0 overflow-y-auto bg-[#f3f6fb] p-3 sm:p-4 lg:block lg:w-[37%] lg:max-w-[470px] " + (open ? "hidden" : "")}>
        <div role="tablist" aria-label="Roteiros" className="mb-3 flex flex-wrap gap-1.5">{([["hoje", "Hoje"], ["agendados", "Agendados"], ["anteriores", "Anteriores"]] as [Tab, string][]).map(([key, name]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setOpen(false); }} className={pill + "!h-8 !px-3.5 " + (tab === key ? "bg-[#0a2540] text-white" : "bg-white text-[#0a2540]")}>{name}{key !== "hoje" && lists[key].length ? ` ${lists[key].length}` : ""}</button>)}</div>
        <div className="space-y-1.5">{shown.map(row => { const on = row.key === current?.key; return <button key={row.key} type="button" aria-current={on || undefined} onClick={() => { onSelect(row.key); setOpen(true); }} className={"flex w-full items-center gap-3.5 !rounded-[14px] !px-3.5 !py-3 text-left " + (on ? "bg-white ring-2 ring-[#0055ff]" : "hover:bg-white/70")}>
          <span className="w-[54px] shrink-0 text-[17px] font-extrabold tabular-nums">{row.start || "--:--"}</span>
          <span className="min-w-0 flex-1"><span className="block truncate text-[15.5px] font-bold leading-tight">{row.name}</span><span className="mt-1 block truncate text-[12.5px] text-[#4a5b73]">{row.detail}</span><span className="mt-1 block xl:hidden"><State row={row}/></span></span><span className="hidden xl:block"><State row={row}/></span>
        </button>; })}</div>
        {!shown.length && <p className="px-2 py-10 text-center text-[14px] text-[#4a5b73]">{EMPTY[tab]}</p>}
      </div>
      <section aria-label={current ? `Roteiro de ${current.name}` : "Roteiro"} className={"min-w-0 flex-1 flex-col border-l border-[#e6ebf3] bg-white lg:flex " + (open ? "flex" : "hidden")}>
        <button type="button" onClick={() => setOpen(false)} className={pill + "m-3 self-start lg:hidden " + soft}><ArrowLeft size={15}/>Voltar à lista</button>
        {!current ? <div className="grid flex-1 place-items-center p-8 text-center"><div><p className="text-[17px] font-bold">Comece um roteiro</p><button type="button" onClick={() => onNew()} className={pill + "mt-4 !h-11 " + strong}><Plus size={16}/>Novo roteiro</button></div></div> : <>
          <div className="roteiro-scroll min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-7">
            <div className="flex flex-wrap items-start gap-x-5 gap-y-2"><div className="min-w-[200px] flex-1"><h3 className="text-[24px] font-extrabold leading-tight !normal-case !tracking-tight !text-[#0a2540]">{current.name}</h3>
              <p className="mt-1.5 text-[14px] text-[#4a5b73]">{[current.start && current.end ? `Das ${current.start} às ${current.end}` : current.start && `Às ${current.start}`, names.length ? `com ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` e mais ${names.length - 3}` : ""}` : ""].filter(Boolean).join(", ")}</p></div>
              <div className="sm:text-right"><State row={current}/>{current.note && <p className="mt-1 text-[13px] text-[#4a5b73]">{current.note}</p>}</div></div>
            {parts.podcast ? <div className="mt-6 space-y-4 text-[14.5px] leading-relaxed">{parts.podcast.tituloTarja && <p className="text-[17px] font-bold">{parts.podcast.tituloTarja}</p>}{parts.podcast.introducao && <p className="whitespace-pre-wrap">{parts.podcast.introducao}</p>}<ol className="list-decimal space-y-2 pl-5">{(parts.podcast.perguntas ?? []).filter(Boolean).map((q, i) => <li key={i}>{q}</li>)}</ol>{parts.podcast.concluindo && <p className="whitespace-pre-wrap">{parts.podcast.concluindo}</p>}</div>
              : filled ? parts.blocks.map((block, bi) => <div key={bi}><h4 className="mb-1 mt-6 text-[16px] font-extrabold !normal-case !tracking-normal !text-[#0a2540]">Bloco {bi + 1}</h4>
                {block.noticias.some(n => n.titulo?.trim()) ? block.noticias.map((n, ni) => { if (!n.titulo?.trim()) return null; const image = imageAddress(n.imagemUrl), theme = newsTheme(n.titulo, n.texto_materia || n.resumo || ""); return <button key={ni} type="button" title="Editar esta notícia" aria-label={`Editar: ${n.titulo}`} onClick={() => onEdit(script!, { bi, ni })} className="flex w-full items-center gap-3.5 !rounded-[14px] !px-2 !py-2 text-left hover:bg-[#f3f6fb]">
                  <span className="w-5 shrink-0 text-[15px] font-bold text-[#4a5b73]">{ni + 1}</span>
                  <span className="grid h-[60px] w-[106px] shrink-0 place-items-center overflow-hidden rounded-lg bg-[#dbe4f1] text-[#4a5b73]">{image ? <img src={image} alt="" loading="lazy" className="h-full w-full object-cover"/> : <Image size={18}/>}</span>
                  <span className="min-w-0 flex-1"><span className="line-clamp-2 text-[15px] font-bold leading-snug">{n.titulo}</span><span className="mt-0.5 line-clamp-1 text-[13px] text-[#4a5b73]">{parts.subtitle && n.subtitulo?.trim() || NEWS_THEMES[theme].name}</span></span></button>; }) : <p className="px-2 py-2 text-[13.5px] text-[#4a5b73]">Bloco sem notícias.</p>}</div>)
              : <div className="mx-auto max-w-[420px] py-14 text-center"><span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#e5eeff] text-[#0055ff]"><Newspaper size={24}/></span><p className="mt-4 text-[17px] font-bold">{script ? "Este roteiro está vazio" : "Ainda sem roteiro"}</p><p className="mt-1.5 text-[14px] text-[#4a5b73]">Monte do zero ou aprove notícias na Auto Pauta e mande para este programa.</p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">{onPauta && <button type="button" onClick={onPauta} className={pill + "!h-11 " + soft}><Newspaper size={16}/>Trazer da Auto Pauta</button>}<button type="button" onClick={() => script ? onEdit(script) : onNew(current.programId)} className={pill + "!h-11 !px-5 " + strong}><Plus size={16}/>{script ? "Montar roteiro" : "Criar roteiro"}</button></div></div>}
          </div>
          {script && <footer className="flex shrink-0 flex-wrap items-center gap-1.5 xl:gap-2 border-t border-[#e6ebf3] px-3 py-3 sm:px-6">
            {asking ? <><p role="alert" className="min-w-[180px] flex-1 text-[14px] font-semibold">{current.scheduled ? "Cancelar este agendamento?" : `Excluir o roteiro de ${current.name}?`}</p><button type="button" autoFocus onClick={() => setAsking(false)} className={pill + "!h-11 " + soft}>Não</button><button type="button" disabled={Boolean(busy)} onClick={() => void act("excluir", () => onRemove(script)).then(() => setAsking(false))} className={pill + "!h-11 bg-[#b42318] text-white hover:bg-[#942015]"}>{busy === "excluir" ? wait : <Trash2 size={15}/>}{current.scheduled ? "Sim, cancelar" : "Sim, excluir"}</button></> : <>
              <button type="button" aria-label={current.scheduled ? undefined : "Excluir"} onClick={() => setAsking(true)} className={pill + "!h-11 max-sm:!px-3 " + danger}><Trash2 size={15}/>{current.scheduled ? "Cancelar agendamento" : <span className="hidden sm:inline">Excluir</span>}</button><span className="flex-1"/>
              <button type="button" disabled={Boolean(busy)} title="WhatsApp" aria-label="WhatsApp" onClick={() => void act("whats", () => onShare(script))} className={pill + "!h-11 " + soft}>{busy === "whats" ? wait : <MessageSquare size={16}/>}<span className="hidden xl:inline">WhatsApp</span></button>
              {localStation() && filled && !parts.podcast && <button type="button" title="Artes" aria-label="Artes" onClick={() => onCards(script)} className={pill + "!h-11 " + soft}><Palette size={16}/><span className="hidden xl:inline">Artes</span></button>}
              {filled && !parts.podcast && <button type="button" disabled={Boolean(busy)} onClick={() => void act("vmix", () => onSend(script))} className={pill + "!h-11 " + (current.changed ? "bg-[#fff0cc] text-[#7c4a00] hover:bg-[#ffe6ad]" : soft)}>{busy === "vmix" ? wait : <Send size={16}/>}<span className="hidden sm:inline">Mandar ao vMix</span><span className="sm:hidden">vMix</span></button>}
              <button type="button" onClick={() => onEdit(script)} className={pill + "!h-11 !px-5 " + strong}><Pencil size={15}/>Editar<span className="hidden xl:inline"> roteiro</span></button></>}
          </footer>}
        </>}
      </section>
    </div>
  </div>;
}
