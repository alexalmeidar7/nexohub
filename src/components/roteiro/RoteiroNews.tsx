import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { Palette, ArrowDown, ArrowUp, CheckCircle2, Image, ImagePlus, Loader2, Megaphone, RefreshCw, Search, Trash2 } from "lucide-react";
import { localMediaReference, localStation } from "@/lib/localSupabase";
import { fitHeadline } from "@/lib/newsText";
import { normalizeHeadlineSettings, type RoteiroHeadlineSettings } from "@/lib/roteiroImportSettings";
import type { NewsItem } from "../ProgramaExpressInline";
import { NewsAutoArt, NewsImagePicker, NewsTextHelp } from "./NewsHelp";

const plainCase = (element: HTMLElement | null) => element?.style.setProperty("text-transform", "none", "important");
export const pill = "inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-semibold transition-colors disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0055ff] ";
const field = "block w-full rounded-[10px] border border-[#cdd7e6] bg-white px-3.5 text-[#0a2540] outline-none placeholder:text-[#64748b] focus:border-[#0055ff] focus:ring-2 focus:ring-[#0055ff]/20 ";
const newsText = (n: NewsItem) => n.texto_materia || n.resumo || "";
export const imageAddress = (url = "") => localMediaReference(url) || (/^(https?:|data:image|blob:)/i.test(url.trim()) ? url.trim() : "");

/** True when the news has a headline and no image that opens. */
function useImageProblem(news: NewsItem, failed: boolean, busy: boolean) {
  // Local mode opens no address of the internet: the picture shows as soon as the program brings it.
  const [broken, setBroken] = useState(""), url = news.imagemUrl?.trim() || "", waiting = localStation() && /^https?:/i.test(url) && !localMediaReference(url), address = waiting ? "" : imageAddress(url);
  useEffect(() => {
    if (!address) return;
    let live = true; const img = new window.Image();
    img.onload = () => { if (live) setBroken(old => old === address ? "" : old); };
    img.onerror = () => { if (live) setBroken(address); };
    img.src = address;
    return () => { live = false; img.onload = null; img.onerror = null; };
  }, [address]);
  return { address: broken === address ? "" : address, problem: !!news.titulo?.trim() && !busy && (!url || failed || !!address && broken === address) };
}

/** One news item of the list: picture on the left, headline and subtitle beside it. */
export function NewsRow({ news, index, selected, busy, imageFailed, showSubtitle, canMoveUp, canMoveDown, draggable, inOpening, onSelect, onMove, onRemove, onAutoArt, onDragStart, onDropHere }: {
  news: NewsItem; index: number; selected: boolean; busy: boolean; imageFailed: boolean; showSubtitle: boolean; canMoveUp: boolean; canMoveDown: boolean; draggable: boolean; inOpening: boolean;
  onSelect: () => void; onMove: (step: -1 | 1) => void; onRemove: () => void; onAutoArt: (url: string) => void; onDragStart: () => void; onDropHere: () => void;
}) {
  const { address, problem } = useImageProblem(news, imageFailed, busy), [over, setOver] = useState(false), row = useRef<HTMLDivElement>(null);
  useEffect(() => { if (selected) row.current?.scrollIntoView?.({ block: "nearest" }); }, [selected]);
  const keys = (event: KeyboardEvent) => {
    const mod = event.altKey || event.ctrlKey || event.metaKey;
    if (mod && event.key === "ArrowUp") { event.preventDefault(); if (canMoveUp) onMove(-1); }
    else if (mod && event.key === "ArrowDown") { event.preventDefault(); if (canMoveDown) onMove(1); }
    else if (event.key === "Delete") { event.preventDefault(); onRemove(); }
  };
  const small = "grid h-7 w-7 place-items-center rounded-lg text-[#4a5b73] hover:bg-[#eaf0fa] disabled:opacity-30";
  return <div ref={row} onKeyDown={keys} draggable={draggable} onDragStart={(event: DragEvent) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", news.titulo || ""); onDragStart(); }}
    onDragOver={event => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={event => { event.preventDefault(); event.stopPropagation(); setOver(false); onDropHere(); }}
    className={"group relative rounded-[14px] " + (selected ? "bg-white ring-2 ring-[#0055ff] " : "hover:bg-white/70 ") + (over ? "outline-dashed outline-2 outline-[#0055ff]" : "")}>
    {localStation() && <NewsAutoArt title={news.titulo || ""} text={newsText(news)} url={news.imagemUrl || ""} isArt={Boolean(news.imagemArte)} busy={busy} failed={imageFailed} onImage={onAutoArt}/>}
    <button type="button" ref={plainCase} aria-current={selected || undefined} aria-label={`Notícia ${index + 1}: ${news.titulo || "sem título"}`} title="Alt+↑/↓ muda a ordem. Delete remove." onClick={onSelect} className="flex w-full items-center gap-3.5 rounded-[14px] p-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0055ff]">
      <span className="relative grid h-[70px] w-[124px] shrink-0 place-items-center overflow-hidden rounded-lg bg-[#dbe4f1] text-[#4a5b73]">
        {address ? <img src={address} alt="" draggable={false} className="h-full w-full object-cover"/> : !busy && <Image size={20}/>}
        {busy && <span className="absolute inset-0 grid place-items-center bg-white/70 text-[#0055ff]"><Loader2 size={20} className="animate-spin"/></span>}
        {problem && <span role="img" aria-label="Notícia sem imagem válida para vMix" title="Notícia sem imagem válida para vMix" className="absolute left-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-[#b42318] text-white"><Image size={13} color="#fff"/></span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className={"line-clamp-2 text-[15px] leading-tight " + (news.titulo ? "font-bold text-[#0a2540]" : "font-semibold text-[#4a5b73]")}>{news.titulo || (busy ? "Lendo a matéria…" : "Nova notícia")}</span>
        {showSubtitle && news.subtitulo && <span className="mt-1 line-clamp-2 text-[13px] leading-snug text-[#34465e]">{news.subtitulo}</span>}
        {inOpening && <span className="mt-1 flex items-center gap-1 text-[12px] font-semibold text-[#0055ff]"><Megaphone size={12}/>Na escalada</span>}
      </span>
    </button>
    <div className="invisible absolute bottom-1.5 right-1.5 flex rounded-lg bg-white shadow-[0_2px_10px_rgba(10,37,64,.16)] group-focus-within:visible group-hover:visible">
      <button type="button" className={small} disabled={!canMoveUp} onClick={() => onMove(-1)} aria-label="Mover para cima" title="Mover para cima (Alt+↑)"><ArrowUp size={14}/></button>
      <button type="button" className={small} disabled={!canMoveDown} onClick={() => onMove(1)} aria-label="Mover para baixo" title="Mover para baixo (Alt+↓)"><ArrowDown size={14}/></button>
      <button type="button" className={small + " !text-[#b42318]"} onClick={onRemove} aria-label="Remover" title="Remover (Delete)"><Trash2 size={14}/></button>
    </div>
  </div>;
}

/** The chosen news, with the preview of the lower third and every field. */
export function NewsEditor({ news, settings, onSettings, busy, imagePending, imageFailed, edited, inOpening, refreshing, onUpdate, onFetchLink, onRemove, onRegenerate, onCard }: {
  onCard?: () => void; news: NewsItem; settings: RoteiroHeadlineSettings; onSettings: (next: RoteiroHeadlineSettings) => void; busy: boolean; imagePending: boolean; imageFailed: boolean; edited: (name: keyof NewsItem) => boolean; inOpening: boolean; refreshing: boolean;
  onUpdate: (name: keyof NewsItem, value: string | boolean) => void; onFetchLink: (url: string, again?: boolean) => void; onRemove: () => void; onRegenerate: () => void;
}) {
  const local = localStation(), automatic = news.titulo === "Tempo" || news.titulo === "Mercado Financeiro";
  // A new item starts by the link; one already filled keeps it at the end. Decided once, so nothing moves while typing.
  const [linkFirst] = useState(!news.titulo && !automatic), [link, setLink] = useState(news.link || ""), [changing, setChanging] = useState(false);
  const { address, problem } = useImageProblem(news, imageFailed, busy), asked = useRef(news.link || ""), timer = useRef(0);
  useEffect(() => { setLink(news.link || ""); asked.current = news.link || ""; }, [news.link]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const ask = (raw: string, force = false) => { const url = raw.trim(); if (!/^https?:\/\/\S+\.\S+/i.test(url) || !force && url === asked.current) return; asked.current = url; onFetchLink(url); };
  const name = (text: string, key: keyof NewsItem, id?: string, extra?: ReactNode) => <div className="mb-1.5 flex min-h-5 items-center gap-2"><label htmlFor={id} ref={plainCase} className="text-[13px] font-semibold text-[#4a5b73]">{text}</label>{edited(key) && <CheckCircle2 size={13} className="text-[#0b7a4b]" aria-label="Alterado"/>}<span className="ml-auto flex items-center gap-2 text-[12px] text-[#4a5b73]">{extra}</span></div>;
  const limit = (key: "titleLimit" | "subtitleLimit", label: string, length: number) => <><span className="tabular-nums">{length} de</span><input aria-label={label} title="Limite de letras" type="number" min={10} max={500} key={settings[key]} defaultValue={settings[key]} onBlur={event => onSettings(normalizeHeadlineSettings({ ...settings, [key]: Number(event.target.value) }))} className="h-7 w-16 rounded-lg border border-[#cdd7e6] bg-white px-2 text-[12px] tabular-nums text-[#0a2540] outline-none focus:border-[#0055ff]"/></>;
  const linkField = <div>{name("Link", "link", "roteiro-link")}<div className="flex gap-2">
    <input id="roteiro-link" value={link} autoFocus={linkFirst} placeholder="Cole o link da matéria" className={field + "h-11 min-w-0 flex-1 text-[14px]"} onChange={event => { const value = event.target.value; setLink(value); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => ask(value), 600); }}/>
    <button type="button" ref={plainCase} disabled={busy || !link.trim()} onClick={() => { window.clearTimeout(timer.current); ask(link, true); }} className={pill + "!h-11 bg-[#0055ff] text-white hover:bg-[#0047d4]"}>{busy ? <Loader2 size={15} className="animate-spin"/> : <Search size={15}/>}Buscar</button>
  </div></div>;
  const again = !busy && (automatic || news.link) && <button type="button" ref={plainCase} disabled={refreshing} onClick={() => automatic ? onRegenerate() : onFetchLink(news.link!, true)} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#0055ff] hover:underline disabled:opacity-50"><RefreshCw size={12}/>{news.titulo === "Tempo" ? "Atualizar previsão" : automatic ? "Atualizar mercado" : "Ler a matéria de novo"}</button>;
  return <div className="space-y-4">
    {linkFirst && linkField}
    <div className="relative mx-auto grid aspect-video w-full max-w-[520px] place-items-center overflow-hidden rounded-[14px] bg-[#e2e9f4] text-[13px] text-[#4a5b73]">
      {address ? <img src={address} alt="Imagem da notícia" className="h-full w-full object-cover"/> : busy ? <Loader2 size={24} className="animate-spin"/> : "Sem imagem"}
      {/* The art made here already carries the headline. */}
      {news.titulo && !(news.imagemArte && address) && <div aria-hidden="true" className="absolute bottom-[8%] left-0 max-w-[90%] rounded-r-[10px] bg-[#0055ff] py-2.5 pl-5 pr-6 text-white"><b className="line-clamp-2 text-[20px] font-extrabold leading-tight text-white">{news.titulo}</b>{settings.subtitleEnabled && news.subtitulo && <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-white">{news.subtitulo}</span>}</div>}
    </div>
    <div className="flex flex-wrap items-start justify-center gap-2.5">
      <button type="button" ref={plainCase} aria-expanded={changing} onClick={() => setChanging(open => !open)} className={pill + (changing ? "bg-[#d5e3ff] text-[#0047d4]" : "bg-[#eaf0fa] text-[#0a2540] hover:bg-[#dbe6f7]")}><ImagePlus size={15}/>Trocar imagem</button>
      {local && <NewsTextHelp toolbar title={news.titulo} subtitle={news.subtitulo || ""} text={newsText(news)} titleLimit={settings.titleLimit} subtitleLimit={settings.subtitleLimit}
        onChoose={next => { onUpdate("titulo", fitHeadline(next.title, settings.titleLimit)); if (settings.subtitleEnabled) onUpdate("subtitulo", fitHeadline(next.subtitle, settings.subtitleLimit)); }}/>}
      {onCard && <button type="button" ref={plainCase} disabled={!news.titulo?.trim()} onClick={onCard} className={pill + "bg-[#eaf0fa] text-[#0a2540] hover:bg-[#dbe6f7]"}><Palette size={15}/>Criar arte</button>}
      <button type="button" ref={plainCase} aria-pressed={inOpening} disabled={!news.titulo?.trim()} onClick={() => onUpdate("escalada", !inOpening)} className={pill + (inOpening ? "bg-[#0055ff] text-white hover:bg-[#0047d4]" : "bg-[#eaf0fa] text-[#0a2540] hover:bg-[#dbe6f7]")}><Megaphone size={15}/>{inOpening ? "Na escalada" : "Escalada"}</button>
      <button type="button" ref={plainCase} onClick={onRemove} className={pill + "text-[#b42318] hover:bg-[#fdeceb]"}><Trash2 size={15}/>Tirar</button>
    </div>
    {(problem || imagePending && news.imagemUrl?.trim()) && <p role="status" className={"text-center text-[13px] " + (problem ? "font-semibold text-[#b42318]" : "text-[#4a5b73]")}>{!problem ? "Preparando a imagem…" : imageFailed ? "Esta imagem não abriu. Troque a imagem ou confira a internet." : "Esta notícia está sem imagem."}</p>}
    <div className={changing || news.imagemArte ? "" : "hidden"}>
      {local && <NewsImagePicker bare options={changing} title={news.titulo || ""} text={newsText(news)} url={news.imagemUrl || ""} isArt={Boolean(news.imagemArte)} photo={news.manchetes?.photo} siteImage={news.imagemSite} busy={busy} onImage={(url, art) => { onUpdate("imagemUrl", url); onUpdate("imagemArte", art); }}/>}
      {changing && <div className="mt-3">{name("Endereço da imagem", "imagemUrl", "roteiro-imagem")}<input id="roteiro-imagem" value={local && localMediaReference(news.imagemUrl || "") ? "" : news.imagemUrl || ""} placeholder={local ? "Cole o endereço de uma imagem" : "https://..."} onChange={event => { onUpdate("imagemUrl", event.target.value); if (news.imagemArte) onUpdate("imagemArte", false); }} className={field + "h-11 text-[14px]"}/></div>}
    </div>
    <div>{name("Título", "titulo", "roteiro-titulo", limit("titleLimit", "Limite da manchete", news.titulo.length))}<input id="roteiro-titulo" value={news.titulo} maxLength={settings.titleLimit} onChange={event => onUpdate("titulo", event.target.value)} placeholder="Título da matéria" className={field + "h-11 text-[15px] font-semibold"}/></div>
    {settings.subtitleEnabled && <div>{name("Subtítulo", "subtitulo", "roteiro-complemento", limit("subtitleLimit", "Limite do subtítulo", (news.subtitulo || "").length))}<input id="roteiro-complemento" value={news.subtitulo || ""} maxLength={settings.subtitleLimit} onChange={event => onUpdate("subtitulo", event.target.value)} placeholder="Complemento da manchete" className={field + "h-11 text-[15px] font-semibold"}/></div>}
    <div>{name("Matéria completa (TP)", "texto_materia", "roteiro-materia", busy ? <span className="inline-flex items-center gap-1.5 font-semibold text-[#0055ff]"><Loader2 size={12} className="animate-spin"/>Lendo a matéria…</span> : again)}<textarea id="roteiro-materia" rows={8} value={news.texto_materia || ""} onChange={event => onUpdate("texto_materia", event.target.value)} placeholder={busy ? "Aguarde, lendo a matéria…" : "O texto da matéria aparece aqui depois de colar o link."} className={field + "resize-y py-3 text-[14px] leading-relaxed"}/></div>
    <div>{name("Resumo", "resumo", "roteiro-resumo")}<textarea id="roteiro-resumo" rows={3} value={news.resumo || ""} onChange={event => onUpdate("resumo", event.target.value)} placeholder="Resumo curto da notícia" className={field + "resize-y py-3 text-[14px] leading-relaxed"}/></div>
    {!linkFirst && linkField}
  </div>;
}
