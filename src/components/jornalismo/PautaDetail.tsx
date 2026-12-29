import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, ImagePlus, Loader2, Palette, RotateCcw, Send, X } from "lucide-react";
import { toast } from "sonner";
import { changePauta, REASONS, topicName, withArticle, writeArticles, type PautaItem } from "@/lib/autoPauta";
import { fitHeadline } from "@/lib/newsText";
import { NewsImagePicker, NewsTextHelp } from "../roteiro/NewsHelp";
import CardDialog from "./CardDialog";
import SendDialog from "./SendDialog";
import { danger, field, fieldName, pill, soft, strong } from "./ui";

const LIMITS = { titleLimit: 90, subtitleLimit: 160 };
/** The chosen news: everything can be corrected, and nothing leaves before someone approves. */
export default function PautaDetail({ item, onChanged, onRefused }: { item: PautaItem; onChanged: (item: PautaItem) => void; onRefused: (item: PautaItem) => void }) {
  const [news, setNews] = useState(item), [changing, setChanging] = useState(false), [busy, setBusy] = useState(""), [sending, setSending] = useState(false), [card, setCard] = useState(false);
  const pending = useRef<Partial<PautaItem>>({}), timer = useRef(0), saving = useRef<Promise<void>>(Promise.resolve()), changed = useRef(onChanged); changed.current = onChanged;
  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current); const patch = pending.current; pending.current = {};
    if (!Object.keys(patch).length) return saving.current;
    return saving.current = saving.current.catch(() => {}).then(() => changePauta(item.id, patch)).catch(error => { pending.current = { ...patch, ...pending.current }; toast.error("Não foi possível guardar a alteração. Tente de novo."); throw error; });
  }, [item.id]);
  useEffect(() => () => { void flush().catch(() => {}); }, [flush]);
  const edit = (patch: Partial<PautaItem>, now = false) => { const next = { ...news, ...patch }; setNews(next); changed.current(next); pending.current = { ...pending.current, ...patch }; window.clearTimeout(timer.current); if (now) return flush(); timer.current = window.setTimeout(() => void flush().catch(() => {}), 900); return Promise.resolve(); };
  const act = async (name: string, run: () => Promise<void>) => { setBusy(name); try { await run(); } catch (error) { console.warn("[Auto Pauta]", error); } finally { setBusy(""); } };
  const rewrite = () => act("texto", async () => {
    const base = news.tituloBase || news.titulo, made = await writeArticles([{ title: base, text: news.texto_materia, source: news.fonte }]);
    if (!made.articles[0]) { toast.info(REASONS[made.reason ?? ""] ?? REASONS.unavailable); return; }
    const { titulo, subtitulo, resumo, texto_materia, legenda, original, conferir, manchetes, tituloAuto, subtituloAuto, foto } = withArticle(news, made.articles[0], base, news.texto_materia);
    await edit({ titulo, subtitulo, resumo, texto_materia, legenda, original, conferir, manchetes, tituloAuto, subtituloAuto, foto }, true);
  });
  const approve = () => act("aprovar", async () => { await edit({ status: "aprovada" }, true); toast.success("Notícia aprovada."); });
  const label = (text: string, id: string) => <label htmlFor={id} className={fieldName}>{text}</label>, approved = news.status === "aprovada", subject = topicName(news.assunto) === "Geral" ? undefined : topicName(news.assunto);
  return <div className="flex h-full min-h-0 flex-col bg-white">
    <div className="roteiro-scroll min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
      {news.original && <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-[#fff4dc] px-4 py-3 text-[13px] font-medium text-[#7c4a00]"><p className="min-w-[200px] flex-1">Este texto ainda é o da fonte. Reescreva antes de usar.</p><button type="button" disabled={Boolean(busy)} onClick={() => void rewrite()} className={pill + "bg-white text-[#0a2540] hover:bg-[#fffaf0]"}>{busy === "texto" && <Loader2 size={14} className="animate-spin"/>}Reescrever com IA</button></div>}
      {!news.original && Boolean(news.conferir?.length) && <div role="note" className="mb-4 flex items-start gap-3 rounded-xl bg-[#fff4dc] px-4 py-3 text-[13px] font-medium text-[#7c4a00]"><p className="flex-1"><b>Confira na matéria original:</b> {news.conferir!.join(", ")}.</p><button type="button" onClick={() => void edit({ conferir: [] }, true).catch(() => {})} className="shrink-0 font-bold text-[#0047d4] underline">Já conferi</button></div>}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,330px)_minmax(0,1fr)]">
        <div className="grid aspect-video w-full max-w-[210px] place-items-center xl:max-w-[420px] overflow-hidden rounded-xl bg-[#e2e9f4] text-[13px] text-[#4a5b73]">{news.imagemUrl ? <img src={news.imagemUrl} alt="Imagem da notícia" className="h-full w-full object-cover"/> : "Sem imagem"}</div>
        <div className="space-y-3">
          <div>{label("Título", "pauta-titulo")}<input id="pauta-titulo" value={news.titulo} maxLength={LIMITS.titleLimit} onChange={event => void edit({ titulo: event.target.value })} className={field + "h-11 !text-[15px] font-semibold"}/></div>
          <div>{label("Subtítulo", "pauta-subtitulo")}<textarea id="pauta-subtitulo" rows={2} value={news.subtitulo} maxLength={LIMITS.subtitleLimit} onChange={event => void edit({ subtitulo: event.target.value.replace(/\n/g, " ") })} className={field + "resize-none py-2.5 font-semibold leading-snug"}/></div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-start gap-2">
        <button type="button" aria-expanded={changing} onClick={() => setChanging(open => !open)} className={pill + (changing ? "bg-[#d5e3ff] text-[#0047d4]" : soft)}><ImagePlus size={15}/>Trocar imagem</button>
        <NewsTextHelp toolbar title={news.titulo} subtitle={news.subtitulo} text={news.texto_materia} titleLimit={LIMITS.titleLimit} subtitleLimit={LIMITS.subtitleLimit} onChoose={next => void edit({ titulo: fitHeadline(next.title, LIMITS.titleLimit), subtitulo: fitHeadline(next.subtitle, LIMITS.subtitleLimit) })}/>
        <button type="button" onClick={() => setCard(true)} className={pill + soft}><Palette size={15}/>Criar arte</button>
      </div>
      {changing && <div className="mt-3"><NewsImagePicker bare options title={news.titulo} text={news.texto_materia} url={news.imagemUrl} isArt={Boolean(news.imagemArte)} photo={news.foto} siteImage={news.imagemSite} busy={false} onImage={(imagemUrl, imagemArte) => void edit({ imagemUrl, imagemArte }, true).catch(() => {})}/></div>}
      <div className="mt-4">{label("Resumo", "pauta-resumo")}<textarea id="pauta-resumo" rows={2} value={news.resumo} onChange={event => void edit({ resumo: event.target.value })} className={field + "resize-y py-3 leading-relaxed"}/></div>
      <div className="mt-4">{label("Texto da matéria", "pauta-texto")}<textarea id="pauta-texto" rows={11} value={news.texto_materia} onChange={event => void edit({ texto_materia: event.target.value })} className={field + "resize-y py-3 leading-relaxed"}/></div>
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#4a5b73]"><span>Fonte: {news.fonte}</span><a href={news.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-[#0055ff] hover:underline"><ExternalLink size={13}/>Abrir a matéria original</a></p>
    </div>
    <footer className="flex items-center gap-1.5 border-t border-[#e6ebf3] px-3 py-3 xl:gap-2.5 xl:px-6">
      {approved ? <button type="button" disabled={Boolean(busy)} onClick={() => void act("voltar", () => edit({ status: "nova" }, true))} className={pill + "!h-11 text-[#4a5b73] hover:bg-[#eaf0fa]"}><RotateCcw size={15}/>Voltar para a reunião</button>
        : <button type="button" disabled={Boolean(busy)} onClick={() => void act("recusar", async () => { await edit({ status: "recusada" }, true); onRefused(news); })} className={pill + "!h-11 whitespace-nowrap max-sm:!px-2.5 " + danger}><X size={16} className="shrink-0"/>Recusar</button>}
      <span className="flex-1"/>
      {!approved && <button type="button" disabled={Boolean(busy)} onClick={() => void approve()} className={pill + "!h-11 whitespace-nowrap max-sm:!px-3 " + soft}>{busy === "aprovar" && <Loader2 size={15} className="animate-spin"/>}<span className="xl:hidden">Só aprovar</span><span className="hidden xl:inline">Aprovar e decidir depois</span></button>}
      <button type="button" disabled={Boolean(busy) || !news.titulo.trim()} onClick={() => void flush().then(() => setSending(true), () => {})} className={pill + "!h-11 whitespace-nowrap max-sm:!px-3 xl:!px-6 " + strong}><Send size={16} className="shrink-0 max-sm:hidden"/>{approved ? "Enviar" : "Aprovar e enviar"}</button>
    </footer>
    {sending && <SendDialog item={news} onClose={() => setSending(false)} onSent={sent => edit({ status: "aprovada", enviado: { ...news.enviado, ...sent } }, true)}/>}
    {card && <CardDialog news={[{ ...news, assunto: subject, texto: news.texto_materia }]} onClose={() => setCard(false)} onDone={() => { if (approved) void edit({ enviado: { ...news.enviado, arte: "Baixada" } }, true).catch(() => {}); }}/>}
  </div>;
}
