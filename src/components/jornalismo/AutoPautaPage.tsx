import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Image, Loader2, RefreshCw } from "lucide-react";
import { askPauta, changePauta, listPauta, nextMeeting, readConfig, topicName, type PautaConfig, type PautaItem } from "@/lib/autoPauta";
import type { NewsTheme } from "@/lib/newsThemes";
import PautaDetail from "./PautaDetail";
import PautaSettings from "./PautaSettings";
import { pill, soft, strong } from "./ui";

type Tab = "reuniao" | "aprovadas" | "ajustes";
const TABS: [Tab, string][] = [["reuniao", "Reunião de pauta"], ["aprovadas", "Aprovadas"], ["ajustes", "Fontes e horários"]];
const clock = (value: string | Date) => new Date(value).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const when = (date: Date) => { const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000); return `${days === 0 ? "hoje" : days === 1 ? "amanhã" : date.toLocaleDateString("pt-BR", { weekday: "long" })} às ${clock(date)}`; };
const age = (item: PautaItem) => { const date = new Date(item.published_at ?? item.brought_at), same = date.toDateString() === new Date().toDateString(); return same ? clock(date) : date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " + clock(date); };

/** Auto Pauta: what the sources brought, ready to approve, correct or refuse. */
export default function AutoPautaPage({ visible, onCount }: { visible: boolean; onCount: (waiting: number) => void }) {
  const [tab, setTab] = useState<Tab>("reuniao"), [config, setConfig] = useState<PautaConfig | null>(null), [items, setItems] = useState<PautaItem[] | null>(null), [open, setOpen] = useState(""), [detail, setDetail] = useState(false), [topic, setTopic] = useState<NewsTheme | "">(""), [refused, setRefused] = useState<PautaItem | null>(null), [asked, setAsked] = useState(0), [problem, setProblem] = useState("");
  const editing = useRef(new Map<string, number>()), reading = useRef(false);
  const load = useCallback(async () => {
    if (reading.current) return; reading.current = true;
    try {
      const [next, list] = await Promise.all([readConfig(), listPauta()]); setConfig(next); setProblem("");
      // What is being typed here is newer than what was read.
      setItems(old => list.map(item => Date.now() - (editing.current.get(item.id) ?? 0) < 4000 ? old?.find(mine => mine.id === item.id) ?? item : item));
    } catch (error) { console.warn("[Auto Pauta]", error); setProblem("Não foi possível ler as notícias do banco da rádio."); } finally { reading.current = false; }
  }, []);
  const busy = config?.run?.state === "running", waiting = asked > 0 && !busy && Date.now() - asked < 60_000 && !(config?.request_at && config.request_at === config.request_done);
  useEffect(() => { void load(); const read = () => void load(); window.addEventListener("housemix:auto-pauta", read); return () => window.removeEventListener("housemix:auto-pauta", read); }, [load]);
  useEffect(() => { if (!visible) return; void load(); const timer = window.setInterval(() => void load(), busy || waiting ? 5000 : 20_000); return () => window.clearInterval(timer); }, [visible, busy, waiting, load]);
  useEffect(() => { if (busy) setAsked(0); }, [busy]);
  const news = useMemo(() => (items ?? []).filter(item => item.status === "nova"), [items]), approved = useMemo(() => (items ?? []).filter(item => item.status === "aprovada"), [items]);
  useEffect(() => onCount(news.length), [news.length, onCount]);
  const list = tab === "aprovadas" ? approved : topic ? news.filter(item => item.assunto === topic) : news, current = list.find(item => item.id === open) ?? list[0];
  const topics = [...new Set(news.map(item => item.assunto))].map(key => ({ key, total: news.filter(item => item.assunto === key).length })).sort((a, b) => b.total - a.total);
  const next = config && nextMeeting(config), run = config?.run;
  const status = busy ? `Buscando nas fontes: ${run!.done} de até ${run!.total} prontas.` : waiting ? "Pedido enviado. O computador principal já vai começar." : next ? `Próxima reunião ${when(next.at)}.` + (run ? ` Última busca às ${clock(run.at)}.` : "") : "Nenhum horário ligado. Ligue um em Fontes e horários, ou use Buscar agora.";
  const search = async () => { setAsked(Date.now()); try { await askPauta(); void load(); window.dispatchEvent(new Event("housemix:auto-pauta-now")); } catch { setAsked(0); setProblem("Não foi possível pedir a busca agora."); } };
  const change = (item: PautaItem) => { editing.current.set(item.id, Date.now()); setItems(old => old?.map(mine => mine.id === item.id ? item : mine) ?? null); };
  return <div className="flex h-full min-h-0 flex-col text-[#0a2540]">
    <header className="shrink-0 border-b border-[#e6ebf3] bg-white px-4 pt-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-3"><div className="min-w-[200px] flex-1"><h2 className="text-[22px] font-extrabold !normal-case !tracking-tight !text-[#0a2540]">Auto Pauta</h2><p role="status" className="mt-0.5 flex items-center gap-2 text-[13.5px] text-[#4a5b73]">{(busy || waiting) && <Loader2 size={14} className="animate-spin text-[#0055ff]"/>}{status}</p></div>
        <button type="button" disabled={busy || waiting || !config} onClick={() => void search()} className={pill + "!h-11 " + soft}><RefreshCw size={16}/>Buscar agora</button></div>
      <div role="tablist" aria-label="Auto Pauta" className="mt-2 flex gap-6 overflow-x-auto">{TABS.map(([key, name]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setDetail(false); }} className={"!rounded-none whitespace-nowrap border-b-[3px] !px-0 pb-2.5 pt-2 text-[14.5px] font-semibold " + (tab === key ? "border-[#0055ff] text-[#0055ff]" : "border-transparent text-[#4a5b73] hover:text-[#0a2540]")}>{name}{key === "aprovadas" && approved.length ? ` (${approved.length})` : ""}</button>)}</div>
    </header>
    {(problem || run?.note && !busy && !waiting && tab === "reuniao") && <p role="status" className="shrink-0 bg-[#fff4dc] px-4 py-2.5 text-[13px] font-medium text-[#7c4a00] sm:px-6">{problem || run!.note}</p>}
    {refused && <p role="status" className="flex shrink-0 items-center gap-3 bg-[#0a2540] px-4 py-2.5 text-[13px] text-white sm:px-6"><span className="min-w-0 flex-1 truncate">Recusada: {refused.titulo}</span><button type="button" onClick={() => { const item = refused; setRefused(null); change({ ...item, status: "nova" }); void changePauta(item.id, { status: "nova" }); }} className="font-bold underline" style={{ color: "#fff" }}>Desfazer</button></p>}
    <div className="min-h-0 flex-1">{tab === "ajustes" ? config && <PautaSettings config={config} onConfig={patch => setConfig(old => old && { ...old, ...patch })}/> : !items ? !problem && <Loader2 size={26} className="mx-auto mt-24 animate-spin text-[#0055ff]"/> : !(tab === "aprovadas" ? approved : news).length ? <div className="mx-auto max-w-md px-6 py-20 text-center"><p className="text-[17px] font-bold">{tab === "aprovadas" ? "Nenhuma notícia aprovada" : busy ? "As primeiras notícias já vão chegar" : "Nenhuma notícia esperando"}</p><p className="mt-2 text-[14px] leading-relaxed text-[#4a5b73]">{tab === "aprovadas" ? "As notícias aprovadas ficam aqui por 45 dias, com o destino de cada uma." : busy ? "Cada uma aparece aqui assim que fica pronta." : "O Auto Pauta traz as notícias antes de cada reunião. Você também pode buscar agora."}</p>{tab === "reuniao" && !busy && !waiting && <button type="button" onClick={() => void search()} className={pill + "mt-5 !h-11 !px-6 " + strong}>Buscar agora</button>}</div>
      : <div className="flex h-full min-h-0">
        <div className={"roteiro-scroll h-full w-full shrink-0 overflow-y-auto bg-[#f3f6fb] p-3 sm:p-4 lg:block lg:w-[40%] lg:max-w-[500px] " + (detail ? "hidden" : "")}>
          {tab === "reuniao" && topics.length > 1 && <div className="mb-3 flex flex-wrap gap-1.5"><button type="button" aria-pressed={!topic} onClick={() => setTopic("")} className={pill + "!h-8 !px-3.5 " + (!topic ? "bg-[#0a2540] text-white" : "bg-white")}>Todas {news.length}</button>{topics.map(({ key, total }) => <button key={key} type="button" aria-pressed={topic === key} onClick={() => setTopic(topic === key ? "" : key)} className={pill + "!h-8 !px-3.5 " + (topic === key ? "bg-[#0a2540] text-white" : "bg-white hover:bg-[#e5eeff]")}>{topicName(key)} {total}</button>)}</div>}
          <div className="space-y-1.5">{list.map(item => <button key={item.id} type="button" aria-current={item.id === current?.id || undefined} onClick={() => { setOpen(item.id); setDetail(true); }} className={"flex w-full items-center gap-3.5 !rounded-[14px] !p-2.5 text-left " + (item.id === current?.id ? "bg-white ring-2 ring-[#0055ff]" : "hover:bg-white/70")}>
            <span className="grid h-[68px] w-[120px] shrink-0 place-items-center overflow-hidden rounded-lg bg-[#dbe4f1] text-[#4a5b73]">{item.imagemUrl ? <img src={item.imagemUrl} alt="" loading="lazy" className="h-full w-full object-cover"/> : <Image size={20}/>}</span>
            <span className="min-w-0 flex-1"><span className="line-clamp-2 text-[15px] font-bold leading-tight">{item.titulo}</span><span className="mt-1 block truncate text-[12.5px] text-[#4a5b73]">{item.fonte}, {age(item)}</span>
              {item.original && <span className="mt-1 block text-[12.5px] font-semibold text-[#7c4a00]">Falta reescrever</span>}
              {item.status === "aprovada" && <span className="mt-1 flex items-center gap-1 text-[12.5px] font-semibold text-[#0b7a4b]"><Check size={13} className="shrink-0"/><span className="truncate">{[item.enviado?.roteiro, item.enviado?.arte && "Arte"].filter(Boolean).join(" e ") || "Aprovada, sem destino"}</span></span>}</span>
          </button>)}</div>
        </div>
        <div className={"h-full min-w-0 flex-1 flex-col border-l border-[#e6ebf3] lg:flex " + (detail ? "flex" : "hidden")}><button type="button" onClick={() => setDetail(false)} className={pill + "m-3 self-start lg:hidden " + soft}><ArrowLeft size={15}/>Voltar à lista</button>{current && <div className="min-h-0 flex-1"><PautaDetail key={current.id} item={current} onChanged={change} onRefused={item => { setRefused(item); setDetail(false); setOpen(""); }}/></div>}</div>
      </div>}</div>
  </div>;
}
