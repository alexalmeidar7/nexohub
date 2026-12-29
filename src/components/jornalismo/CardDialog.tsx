import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Copy, Download, Loader2, Palette, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { captionFor, readConfig, REASONS, saveConfig, writeArticles } from "@/lib/autoPauta";
import { downloadCard, MODELS, readBrand, type CardBrand, type CardFormat, type CardModel, type CardNews } from "@/lib/newsCards";
import CardBrandEditor from "./CardBrandEditor";
import CardPreview from "./CardPreview";
import { danger, field, fieldName, pill, soft, strong } from "./ui";

export type CardSource = CardNews & { resumo?: string; legenda?: string; fonte?: string };
/** Three models, chosen once and kept as the station's model. */
export function ModelPicker({ model, onChange }: { model: CardModel; onChange: (model: CardModel) => void }) {
  return <div role="radiogroup" aria-label="Modelo da arte" className="grid grid-cols-3 gap-2">{MODELS.map(item => <button key={item.key} type="button" role="radio" aria-checked={model === item.key} title={item.help} onClick={() => onChange(item.key)} className={"rounded-xl px-2 py-2.5 text-center text-[13px] font-semibold " + (model === item.key ? "bg-[#e5eeff] text-[#0047d4] outline outline-2 outline-[#0055ff]" : "bg-[#f3f6fb] text-[#0a2540] hover:bg-[#eaf0fa]")}>{item.name}</button>)}</div>;
}
/** "Criar arte": one news, or all of a block, in feed and stories. */
export default function CardDialog({ news, onClose, onDone }: { news: CardSource[]; onClose: () => void; onDone?: () => void }) {
  const [brand, setBrand] = useState<CardBrand | null>(null), [index, setIndex] = useState(0), [busy, setBusy] = useState(""), [editing, setEditing] = useState(false), [captions, setCaptions] = useState<Record<number, string>>({});
  const item = news[Math.min(index, news.length - 1)], caption = captions[index] ?? captionFor(item), many = news.length > 1;
  useEffect(() => { let live = true; void readConfig().catch(() => null).then(config => readBrand(config?.brand)).then(value => { if (live) setBrand(value); }); return () => { live = false; }; }, []);
  useEffect(() => { const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }; window.addEventListener("keydown", key, true); return () => window.removeEventListener("keydown", key, true); }, [onClose]);
  const download = async (name: string, formats: CardFormat[], list = [item]) => {
    if (!brand) return; setBusy(name);
    try { for (const one of list) for (const format of formats) { await downloadCard(one, brand, format); await new Promise(done => setTimeout(done, 350)); } onDone?.(); }
    catch (error) { console.warn("[Artes]", error); toast.error("Não foi possível baixar. Tente de novo."); } finally { setBusy(""); }
  };
  const write = async () => {
    setBusy("legenda");
    const made = await writeArticles([{ title: item.titulo, text: item.texto || item.resumo || item.subtitulo || "", source: item.fonte ?? "" }]), text = made.articles[0]?.caption;
    if (text) setCaptions(old => ({ ...old, [index]: captionFor({ ...item, legenda: text }) })); else toast.info(REASONS[made.reason ?? ""] ?? REASONS.unavailable);
    setBusy("");
  };
  const model = (value: CardModel) => { if (!brand) return; setBrand({ ...brand, model: value }); void readConfig().then(config => saveConfig({ brand: { ...config.brand, model: value } })).catch(() => {}); };
  const long = (item.texto || item.resumo || "").length >= 80;
  return createPortal(<div data-nexo-skip className="fixed inset-0 z-[10500] grid place-items-center bg-[#0a2540]/60 p-3 sm:p-6" style={{ fontFamily: "'Montserrat', sans-serif" }} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="arte-titulo" className="flex max-h-full w-full max-w-[1120px] flex-col overflow-hidden rounded-3xl bg-white text-[#0a2540]">
      <header className="flex items-center gap-3 border-b border-[#e6ebf3] px-5 py-4 sm:px-7">
        <div className="min-w-0 flex-1"><h3 id="arte-titulo" className="truncate text-[19px] font-extrabold !normal-case !tracking-normal text-[#0a2540]">{many ? `Artes do bloco: ${news.length} notícias` : "Arte para as redes"}</h3><p className="truncate text-[13px] text-[#4a5b73]">{item.titulo}</p></div>
        {many && <div className="flex items-center gap-1"><button type="button" aria-label="Notícia anterior" disabled={!index} onClick={() => setIndex(index - 1)} className="grid h-10 w-10 place-items-center rounded-full hover:bg-[#eaf0fa] disabled:opacity-30"><ChevronLeft size={19}/></button><span className="text-[13px] font-semibold tabular-nums">{index + 1} de {news.length}</span><button type="button" aria-label="Próxima notícia" disabled={index >= news.length - 1} onClick={() => setIndex(index + 1)} className="grid h-10 w-10 place-items-center rounded-full hover:bg-[#eaf0fa] disabled:opacity-30"><ChevronRight size={19}/></button></div>}
        <button type="button" aria-label="Fechar" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full text-[#4a5b73] hover:bg-[#eaf0fa]"><X size={21}/></button>
      </header>
      <div className="roteiro-scroll grid min-h-0 flex-1 gap-6 overflow-y-auto p-5 sm:p-7 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        {!brand ? <p role="status" className="grid min-h-[320px] place-items-center text-[14px] text-[#4a5b73]"><Loader2 size={26} className="animate-spin text-[#0055ff]"/></p> : <div className="grid grid-cols-[1.42fr_1fr] content-start items-end gap-4">{(["feed", "stories"] as CardFormat[]).map(format => <figure key={format}><CardPreview news={item} brand={brand} format={format}/><figcaption className="mt-2 flex items-center justify-between gap-2 text-[13px] font-semibold"><span>{format === "feed" ? "Feed" : "Stories"}</span><button type="button" disabled={Boolean(busy)} onClick={() => void download(format, [format])} className={pill + "!h-9 !px-3 " + soft}>{busy === format ? <Loader2 size={14} className="animate-spin"/> : <Download size={14}/>}Baixar</button></figcaption></figure>)}</div>}
        <div className="space-y-5">
          {brand && <div><span className={fieldName}>Modelo</span><ModelPicker model={brand.model} onChange={model}/></div>}
          {brand && <div><button type="button" aria-expanded={editing} onClick={() => setEditing(open => !open)} className={pill + soft}><Palette size={15}/>Marca da rádio</button>{editing && <div className="mt-3"><CardBrandEditor brand={brand} onChange={setBrand}/></div>}</div>}
          <div><label htmlFor="arte-legenda" className={fieldName}>Legenda</label><textarea id="arte-legenda" rows={9} value={caption} onChange={event => setCaptions(old => ({ ...old, [index]: event.target.value }))} className={field + "resize-y py-3 leading-relaxed"}/>
            <div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={() => void navigator.clipboard.writeText(caption).then(() => toast.success("Legenda copiada."), () => toast.error("Não foi possível copiar."))} className={pill + soft}><Copy size={15}/>Copiar legenda</button>
              <button type="button" disabled={Boolean(busy) || !long} title={long ? undefined : "Esta notícia ainda não tem texto."} onClick={() => void write()} className={pill + soft}>{busy === "legenda" ? <Loader2 size={15} className="animate-spin"/> : <Sparkles size={15}/>}Escrever com IA</button></div></div>
        </div>
      </div>
      <footer className="flex flex-wrap justify-end gap-2.5 border-t border-[#e6ebf3] px-5 py-3.5 sm:px-7">
        <button type="button" onClick={onClose} className={pill + "!h-11 " + (many ? soft : danger + "!text-[#4a5b73]")}>Fechar</button>
        {many && <button type="button" disabled={!brand || Boolean(busy)} onClick={() => void download("todas", ["feed", "stories"], news)} className={pill + "!h-11 " + soft}>{busy === "todas" ? <Loader2 size={16} className="animate-spin"/> : <Download size={16}/>}Baixar as {news.length * 2} artes</button>}
        <button type="button" disabled={!brand || Boolean(busy)} onClick={() => void download("dois", ["feed", "stories"])} className={pill + "!h-11 !px-6 " + strong}>{busy === "dois" ? <Loader2 size={16} className="animate-spin"/> : <Download size={16}/>}Baixar os dois</button>
      </footer>
    </section>
  </div>, document.body);
}
