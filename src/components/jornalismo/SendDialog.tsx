import { stationZone } from "@/lib/stationZone";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, Send, X } from "lucide-react";
import { toast } from "sonner";
import { readConfig, saveConfig, topicName, type PautaItem } from "@/lib/autoPauta";
import { downloadCard, readBrand, type CardBrand, type CardFormat } from "@/lib/newsCards";
import { scriptPrograms, scriptState, sendToScript, type ScriptProgram, type ScriptState } from "@/lib/scriptNews";
import { ModelPicker } from "./CardDialog";
import CardPreview from "./CardPreview";
import { field, fieldName, pill, soft, strong } from "./ui";

const DAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const day = (value: string) => value.split("-").reverse().slice(0, 2).join("/");
/** The programme of today that comes next is the first choice. */
export function nextProgram(list: ScriptProgram[], now = new Date()): ScriptProgram | undefined {
  const clock = now.toTimeString().slice(0, 5), today = DAYS[now.getDay()];
  const runs = list.filter(p => { const days = Array.isArray(p.dias_semana) ? p.dias_semana.join(" ") : p.dias_semana ?? ""; return !days || days.toLowerCase().includes(today); });
  const news = (group: ScriptProgram[]) => group.find(p => /jornal/i.test(p.tipo_programa ?? "")) ?? group[0];
  return news(runs.filter(p => String(p.horario_inicio ?? "").slice(0, 5) >= clock)) ?? news(runs) ?? list[0];
}
function Box({ on, disabled, label, onChange, size = 24 }: { on: boolean; disabled?: boolean; label: string; onChange: (on: boolean) => void; size?: number }) {
  return <button type="button" role="checkbox" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className={"!grid shrink-0 place-items-center !rounded-[7px] border-2 !p-0 disabled:opacity-40 " + (on ? "border-[#0055ff] bg-[#0055ff]" : "border-[#94a3b8] bg-white")} style={{ width: size, height: size }}>{on && <Check size={size - 9} strokeWidth={3} color="#fff"/>}</button>;
}
/** "Para onde vai esta notícia?" */
export default function SendDialog({ item, onClose, onSent }: { item: PautaItem; onClose: () => void; onSent: (sent: NonNullable<PautaItem["enviado"]>) => Promise<void> }) {
  const [programs, setPrograms] = useState<ScriptProgram[] | null>(null), [programId, setProgramId] = useState(""), [state, setState] = useState<ScriptState | undefined>(undefined), [block, setBlock] = useState(0), [opening, setOpening] = useState(false), [clear, setClear] = useState(false);
  const [script, setScript] = useState(!item.enviado?.roteiro), [art, setArt] = useState(false), [formats, setFormats] = useState<Record<CardFormat, boolean>>({ feed: true, stories: true }), [brand, setBrand] = useState<CardBrand | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const program = programs?.find(p => p.id === programId), today = new Date().toLocaleDateString("en-CA", { timeZone: stationZone() }), blocks = clear ? state?.blocks.map(() => 0) ?? [] : state?.blocks ?? [], old = Boolean(state && state.date && state.date < today && state.blocks.some(Boolean));
  useEffect(() => { let live = true;
    void scriptPrograms().then(list => { if (live) { setPrograms(list); setProgramId(nextProgram(list)?.id ?? ""); } }).catch(() => { if (live) { setPrograms([]); setProblem("Não foi possível ler os programas."); } });
    void readConfig().catch(() => null).then(config => readBrand(config?.brand)).then(value => { if (live) setBrand(value); });
    return () => { live = false; }; }, []);
  useEffect(() => { if (!program) return; let live = true; setState(undefined); setClear(false); setBlock(0); void scriptState(program).then(value => { if (live) setState(value); }).catch(() => { if (live) setState(null); }); return () => { live = false; }; }, [program]);
  useEffect(() => { const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) { event.stopPropagation(); onClose(); } }; window.addEventListener("keydown", key, true); return () => window.removeEventListener("keydown", key, true); }, [onClose, busy]);
  const chosen = (Object.keys(formats) as CardFormat[]).filter(format => formats[format]), count = Number(script) + Number(art), ready = count > 0 && (!script || program && state !== undefined) && (!art || chosen.length > 0 && brand);
  const send = async () => {
    let notice = ""; setBusy(true); setProblem(""); const sent: NonNullable<PautaItem["enviado"]> = {};
    try {
      if (script && program) { const { onAir } = await sendToScript(item, program, { block, opening, clear }); if (onAir) notice = onAir === "?" ? "O roteiro foi salvo, mas o arquivo do vMix não foi escrito. Abra o roteiro e clique em Salvar." : `O vMix continua com o roteiro de ${onAir}. Na hora de usar este, abra o roteiro e clique em Salvar.`; sent.roteiro = `${program.nome}, bloco ${block + 1}`; }
      if (art && brand) { for (const format of chosen) { await downloadCard({ ...item, assunto: topicName(item.assunto) === "Geral" ? undefined : topicName(item.assunto), texto: item.texto_materia }, brand, format); await new Promise(done => setTimeout(done, 350)); } sent.arte = chosen.map(format => format === "feed" ? "Feed" : "Stories").join(" e "); }
      await onSent(sent); toast.success(sent.roteiro ? `Notícia enviada para ${sent.roteiro}.` : "Arte baixada."); if (notice) toast.info(notice, { duration: 12000 }); onClose();
    } catch (error) {
      setProblem(error instanceof Error && /[áéíóúãç ]/i.test(error.message) && !/^Error/.test(error.message) ? error.message : "Não foi possível enviar agora. Tente de novo.");
      // What was done stays marked, so nothing is sent twice.
      if (sent.roteiro) { await onSent(sent).catch(() => {}); setScript(false); }
    } finally { setBusy(false); }
  };
  const card = (on: boolean, off = false) => "rounded-2xl bg-white p-[18px] " + (on ? "outline outline-2 outline-[#0055ff]" : off ? "opacity-60" : "");
  const news = { ...item, assunto: topicName(item.assunto) === "Geral" ? undefined : topicName(item.assunto), texto: item.texto_materia };
  return createPortal(<div data-nexo-skip className="fixed inset-0 z-[10400] grid place-items-center bg-[#0a2540]/60 p-3 sm:p-6" style={{ fontFamily: "'Montserrat', sans-serif" }} onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="envio-titulo" className="flex max-h-full w-full max-w-[1180px] flex-col overflow-hidden rounded-3xl bg-white text-[#0a2540]">
      <header className="flex items-center gap-4 border-b border-[#e6ebf3] px-5 py-4 sm:px-7">{item.imagemUrl && <img src={item.imagemUrl} alt="" className="hidden h-[54px] w-24 rounded-lg object-cover sm:block"/>}
        <div className="min-w-0 flex-1"><h3 id="envio-titulo" className="text-[19px] font-extrabold !normal-case !tracking-normal text-[#0a2540]">Para onde vai esta notícia?</h3><p className="truncate text-[13px] text-[#4a5b73]">{item.titulo}. Marque um ou mais destinos.</p></div>
        <button type="button" aria-label="Fechar" disabled={busy} onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full text-[#4a5b73] hover:bg-[#eaf0fa]"><X size={21}/></button></header>
      <div className="roteiro-scroll grid min-h-0 flex-1 items-stretch gap-4 overflow-y-auto bg-[#f3f6fb] p-5 sm:p-7 lg:grid-cols-[1.1fr_1.5fr_.8fr]">
        <div className={card(script)}>
          <div className="flex items-center gap-3 text-[17px] font-extrabold"><Box on={script} label="Roteiro" onChange={setScript}/>Roteiro</div><p className="mb-4 mt-1 text-[13px] leading-snug text-[#4a5b73]">Entra no roteiro do programa, com o texto no teleprompter e a tarja no vMix.</p>
          <label htmlFor="envio-programa" className={fieldName}>Programa</label><select id="envio-programa" disabled={!script || !programs?.length} value={programId} onChange={event => setProgramId(event.target.value)} className={field + "mb-3 h-11 font-semibold"}>{!programs ? <option>Carregando…</option> : !programs.length ? <option value="">Nenhum programa cadastrado</option> : programs.map(p => <option key={p.id} value={p.id}>{p.nome}{p.horario_inicio ? `, ${String(p.horario_inicio).slice(0, 5)}` : ""}</option>)}</select>
          <label htmlFor="envio-bloco" className={fieldName}>Bloco</label><select id="envio-bloco" disabled={!script || state === undefined} value={block} onChange={event => setBlock(Number(event.target.value))} className={field + "h-11 font-semibold"}>{(blocks.length ? blocks : [0]).map((total, index) => <option key={index} value={index}>Bloco {index + 1}{total ? `, ${total} ${total === 1 ? "notícia" : "notícias"}` : ""}</option>)}<option value={Math.max(1, blocks.length)}>Novo bloco</option></select>
          <div className="mt-3.5 flex items-center gap-2.5 text-[14px] font-semibold"><Box size={22} on={opening} disabled={!script} label="Colocar na escalada" onChange={setOpening}/>Colocar na escalada</div>
          {state === null && script && program && <p className="mt-3 text-[13px] text-[#4a5b73]">Este programa ainda não tem roteiro. Vou criar um.</p>}
          {old && script && <div className="mt-3.5 rounded-xl bg-[#fff4dc] p-3 text-[13px] text-[#7c4a00]"><p>Este roteiro é de {day(state!.date)}.</p><div className="mt-2 flex items-center gap-2.5 font-semibold"><Box size={22} on={clear} label="Tirar as notícias antigas" onChange={on => { setClear(on); setBlock(0); }}/>Tirar as notícias antigas</div></div>}
        </div>
        <div className={card(art)}>
          <div className="flex items-center gap-3 text-[17px] font-extrabold"><Box on={art} label="Arte para as redes" onChange={setArt}/>Arte para as redes</div><p className="mb-4 mt-1 text-[13px] leading-snug text-[#4a5b73]">Baixa o feed e o stories prontos, com a marca da rádio.</p>
          {brand ? <><div className={"grid grid-cols-[1.42fr_1fr] items-end gap-4 " + (art ? "" : "opacity-60")}>{(["feed", "stories"] as CardFormat[]).map(format => <div key={format}><CardPreview news={news} brand={brand} format={format}/><div className="mt-2 flex items-center gap-2 text-[13px] font-semibold"><Box size={20} disabled={!art} on={formats[format]} label={format === "feed" ? "Feed" : "Stories"} onChange={on => setFormats(old => ({ ...old, [format]: on }))}/>{format === "feed" ? "Feed" : "Stories"}</div></div>)}</div>
            <div className="mt-4"><ModelPicker model={brand.model} onChange={model => { setBrand({ ...brand, model }); void readConfig().then(config => saveConfig({ brand: { ...config.brand, model } })).catch(() => {}); }}/></div></> : <Loader2 size={22} className="mx-auto my-16 animate-spin text-[#0055ff]"/>}
        </div>
        <div className={card(false, true)}><div className="flex items-center gap-3 text-[17px] font-extrabold"><Box on={false} disabled label="Site" onChange={() => {}}/>Site</div><p className="mt-1 text-[13px] leading-snug text-[#4a5b73]">Publica a matéria no site da rádio.</p><span className="mt-4 inline-block rounded-full bg-[#eaf0fa] px-3.5 py-1.5 text-[13px] font-semibold">Em breve</span></div>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#e6ebf3] px-5 py-3.5 sm:px-7">{problem && <p role="alert" className="mr-auto text-[13px] font-semibold text-[#b42318]">{problem}</p>}
        <button type="button" disabled={busy} onClick={onClose} className={pill + "!h-11 " + soft}>Voltar</button><button type="button" disabled={!ready || busy} onClick={() => void send()} className={pill + "!h-11 !px-6 " + strong}>{busy ? <Loader2 size={16} className="animate-spin"/> : <Send size={16}/>}{busy ? "Enviando…" : count === 2 ? "Enviar para os 2" : art && !script ? "Baixar a arte" : "Enviar para o roteiro"}</button></footer>
    </section>
  </div>, document.body);
}
