import { useEffect, useRef, useState } from "react";
import { ClipboardPaste, ImagePlus, Loader2, Sparkles, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { localMediaReference, localStationRequest } from "@/lib/localSupabase";
import { missingFacts } from "@/lib/newsText";
import { photoSubject } from "@/lib/newsPeople";
import { changeShelf, downloadImage, framedPhoto, freePhotos, newsArt, readShelf, type FreePhoto, type PhotoShelf } from "@/lib/newsImages";
import { NEWS_THEMES, newsTheme, type NewsTheme } from "@/lib/newsThemes";

const soft = "inline-flex items-center justify-center gap-1.5 rounded-full bg-[#eaf0fa] px-4 py-2 text-[12px] font-semibold text-[#0a2540] hover:bg-[#dbe6f7] disabled:opacity-50";
const plainCase = (element: HTMLElement | null) => element?.style.setProperty("text-transform", "none", "important");
type Option = { title: string; subtitle: string };

/** "Melhorar texto": three suggestions of headline and subtitle, each one checked against the news. */
export function NewsTextHelp({ toolbar = false, title, subtitle, text, titleLimit, subtitleLimit, onChoose }: { toolbar?: boolean; title: string; subtitle: string; text: string; titleLimit: number; subtitleLimit: number; onChoose: (next: Option) => void }) {
  const [busy, setBusy] = useState(false), [options, setOptions] = useState<Option[]>([]), [note, setNote] = useState("");
  const original = useRef<Option | null>(null);
  const ask = async () => {
    setBusy(true); setNote("");
    original.current ??= { title, subtitle };
    try {
      const answer = await localStationRequest()?.("news-text", { title, text, titleLimit: Math.min(300, Math.max(20, titleLimit)), subtitleLimit: Math.min(300, Math.max(20, subtitleLimit)) }) as { options: Option[]; reason?: string } | undefined;
      setOptions(answer?.options ?? []);
      if (!answer?.options?.length) setNote({ limit: "Limite de hoje atingido. Amanhã volta a funcionar.", off: "A inteligência artificial ainda não foi ligada no site da Nexo.", station: "Esta rádio ainda não foi autorizada na Gestão das curiosidades.", offline: "Sem internet agora. O texto atual continua valendo." }[answer?.reason ?? ""] ?? "O serviço não respondeu agora. Tente de novo em alguns minutos.");
    } catch { setNote("Não foi possível pedir as sugestões agora."); } finally { setBusy(false); }
  };
  const source = `${original.current?.title ?? title} ${text}`;
  // In the toolbar the button stays in line with the others and the answers go below all of them.
  return <div ref={plainCase} className={toolbar ? "contents" : "mt-2"}>
    <button type="button" ref={plainCase} onClick={() => void ask()} disabled={busy || (title + text).trim().length < 20} className={soft + (toolbar ? " h-9 !text-[13px]" : "")}>{busy ? <Loader2 size={13} className="animate-spin"/> : <Sparkles size={13}/>}{busy ? "Escrevendo…" : options.length ? "Outras sugestões" : "Melhorar texto"}</button>
    {note && <p role="status" className={"text-[12px] font-medium text-[#7c4a00] " + (toolbar ? "order-last basis-full text-center" : "mt-2")}>{note}</p>}
    {options.length > 0 && <div className={"space-y-2 " + (toolbar ? "order-last basis-full" : "mt-2")}>
      {options.map((option, index) => { const missing = missingFacts(`${option.title}\n${option.subtitle}`, source), chosen = option.title === title && option.subtitle === subtitle, long = option.title.length > titleLimit || option.subtitle.length > subtitleLimit;
        return <button key={index} type="button" ref={plainCase} aria-pressed={chosen} onClick={() => onChoose(option)} className={"block w-full rounded-xl border-2 px-4 py-3 text-left " + (chosen ? "border-[#0055ff] bg-[#e5eeff]" : "border-[#dbe3ef] bg-white hover:border-[#8fb4ff]")}>
          <b className="block text-[13px] font-bold leading-snug text-[#0a2540]">{option.title}</b>{option.subtitle && <span className="mt-1 block text-[12px] leading-snug text-slate-600">{option.subtitle}</span>}
          {missing.length > 0 && <span className="mt-1.5 block text-[12px] font-semibold text-[#b42318]">Confira: {missing.join(", ")} não {missing.length === 1 ? "aparece" : "aparecem"} na matéria.</span>}
          {long && <span className="mt-1 block text-[12px] text-[#7c4a00]">Passa do limite de letras. Será encurtado.</span>}
        </button>; })}
      {original.current && (original.current.title !== title || original.current.subtitle !== subtitle) && <button type="button" ref={plainCase} onClick={() => onChoose(original.current!)} className="text-[12px] font-semibold text-[#0055ff] underline">Voltar ao texto original</button>}
    </div>}
  </div>;
}

/** Without image, or with one that did not open while there is internet: the art enters alone and follows the headline. */
export function NewsAutoArt({ title, text, url, isArt, busy, failed, onImage }: { title: string; text: string; url: string; isArt: boolean; busy: boolean; failed: boolean; onImage: (url: string) => void }) {
  const made = useRef(isArt && url ? title.trim() : ""), send = useRef(onImage); send.current = onImage;
  const missing = !url.trim() || failed && navigator.onLine;
  useEffect(() => {
    const name = title.trim();
    if (busy || name.length < 3 || !(missing || isArt && made.current && made.current !== name)) return;
    let live = true;
    const timer = window.setTimeout(() => { void newsArt(name, newsTheme(name, text)).then(image => { if (live) { made.current = name; send.current(image); } }).catch(error => console.warn("[Roteiro] arte da notícia", error)); }, missing ? 700 : 1500);
    return () => { live = false; window.clearTimeout(timer); };
  }, [title, busy, missing, isArt]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

type Source = "arte" | "banco" | "livre";
/** The image of a news item: the site's own, or one of ours when it has none. A news item never stays without image. */
export function NewsImagePicker({ bare = false, options = true, title, text, url, isArt, busy, photo = "", siteImage = "", onImage }: { bare?: boolean; options?: boolean; title: string; text: string; url: string; isArt: boolean; busy: boolean; photo?: string; siteImage?: string; onImage: (url: string, art: boolean) => void }) {
  const theme = newsTheme(title, text), [shelfTheme, setShelfTheme] = useState<NewsTheme>(theme), [open, setOpen] = useState<Source | null>(null), [working, setWorking] = useState(""), [shelf, setShelf] = useState<PhotoShelf>({}), [found, setFound] = useState<(FreePhoto & { preview: string })[] | null>(null), [subject, setSubject] = useState("");
  const searched = useRef("");
  const live = useRef(true), file = useRef<HTMLInputElement>(null), shelfFile = useRef<HTMLInputElement>(null);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const work = async (name: string, run: () => Promise<void>, problem: string) => { setWorking(name); try { await run(); } catch (error) { console.warn("[Roteiro] imagem", error); toast.error(problem); } finally { if (live.current) setWorking(""); } };
  const make = () => work("arte", async () => { const image = await newsArt(title.trim() || "Notícia", theme); if (live.current) onImage(image, true); }, "Não foi possível fazer a arte agora.");
  const useFile = (blob?: Blob | null) => { if (blob) void work("envio", async () => { const image = await framedPhoto(blob); if (live.current) onImage(image, false); }, "Esta imagem não abriu. Tente outra."); };
  const paste = () => work("colar", async () => { const items = await navigator.clipboard.read(); for (const item of items) { const type = item.types.find(value => value.startsWith("image/")); if (type) { const image = await framedPhoto(await item.getType(type)); if (live.current) onImage(image, false); return; } } toast.info("Não há imagem copiada."); }, "Não foi possível colar. Use “Enviar do computador”.");
  const openShelf = () => { setOpen(open === "banco" ? null : "banco"); setShelfTheme(theme); void readShelf().then(value => { if (live.current) setShelf(value); }).catch(() => {}); };
  const search = (words: string) => work("busca", async () => {
    setFound(null);
    const photos = await freePhotos(words), ready = await Promise.all(photos.slice(0, 6).map(async photo => { try { return { ...photo, preview: URL.createObjectURL(await downloadImage(photo.url)) }; } catch { return null; } }));
    if (live.current) setFound(ready.filter(photo => photo !== null));
  }, "Não foi possível procurar agora. Confira a internet.");
  const openFree = () => { setOpen(open === "livre" ? null : "livre"); if (open !== "livre" && (!found || searched.current !== title)) { searched.current = title; const words = photoSubject(title, text, photo) || (theme === "geral" ? title.split(/\s+/).filter(word => word.length > 4).slice(0, 2).join(" ") : NEWS_THEMES[theme].name); setSubject(words); void search(words); } };
  const choice = (key: Source, name: string, help: string, act: () => void) => <button type="button" ref={plainCase} onClick={act} disabled={Boolean(working)} className={"block w-full rounded-xl px-3.5 py-2.5 text-left disabled:opacity-60 " + ((key === "arte" ? isArt : open === key) ? "bg-[#e5eeff] outline outline-2 outline-[#0055ff]" : "bg-[#f3f6fb] hover:bg-[#eaf0fa]")}><b className="block text-[13px] font-semibold text-[#0a2540]">{name}{working === (key === "arte" ? "arte" : key === "livre" ? "busca" : "-") && <Loader2 size={13} className="ml-2 inline animate-spin"/>}</b><span className="block text-[12px] leading-snug text-slate-600">{help}</span></button>;
  const shown = localMediaReference(url);
  return <div ref={plainCase} className={bare ? "" : "mt-2"} onPaste={event => { const image = [...event.clipboardData.files].find(item => item.type.startsWith("image/")); if (image) { event.preventDefault(); useFile(image); } }}>
    {isArt && !busy && <p role="status" className="mb-2 rounded-lg bg-[#fff4dc] px-3 py-2 text-[12px] font-medium text-[#7c4a00]">{siteImage ? "Não consegui trazer a foto do site. Coloquei uma arte no lugar." : "Este site não tem imagem. Já coloquei uma, e você pode trocar."}{siteImage && <button type="button" ref={plainCase} disabled={Boolean(working)} className="ml-2 font-bold text-[#0055ff] underline" onClick={() => void work("site", async () => { const image = await framedPhoto(await downloadImage(siteImage)); if (live.current) onImage(image, false); }, "O site não liberou a foto. Use uma das opções abaixo.")}>{working === "site" ? "Buscando…" : "Tentar a foto do site"}</button>}</p>}
    {options && <div className={bare ? "" : "grid gap-3 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]"}>
      {!bare && <div className="grid aspect-video w-full place-items-center overflow-hidden rounded-xl bg-[#e2e9f4] text-[12px] text-slate-600">{shown ? <img src={shown} alt="Imagem da notícia" className="h-full w-full object-cover"/> : working || busy ? <Loader2 size={20} className="animate-spin"/> : "Sem imagem"}</div>}
      <div className={bare ? "grid gap-2 sm:grid-cols-3" : "space-y-2"}>
        {choice("arte", "Arte da notícia", "Feita na hora, com a cor e a logo da rádio.", () => void make())}
        {choice("banco", "Banco da rádio", "Suas fotos, separadas por tema.", openShelf)}
        {choice("livre", "Foto livre com crédito", "Procura quem está no título e mostra o crédito na foto.", openFree)}
        <div className={"flex flex-wrap gap-2 " + (bare ? "sm:col-span-3" : "")}>
          <button type="button" ref={plainCase} className={soft} disabled={Boolean(working)} onClick={() => file.current?.click()}><Upload size={13}/>Enviar do computador</button>
          <button type="button" ref={plainCase} className={soft} disabled={Boolean(working)} onClick={() => void paste()}><ClipboardPaste size={13}/>Colar imagem</button>
        </div>
        <input ref={file} type="file" accept="image/*" className="hidden" aria-label="Imagem da notícia" onChange={event => { useFile(event.target.files?.[0]); event.target.value = ""; }}/>
      </div>
    </div>}
    {options && open === "banco" && <div className="mt-3 rounded-xl bg-[#f3f6fb] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Tema das fotos" value={shelfTheme} onChange={event => setShelfTheme(event.target.value as NewsTheme)} className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-[12px] font-semibold text-[#0a2540]">{(Object.keys(NEWS_THEMES) as NewsTheme[]).map(key => <option key={key} value={key}>{key === "geral" ? "Geral" : NEWS_THEMES[key].name} ({shelf[key]?.length ?? 0})</option>)}</select>
        <button type="button" ref={plainCase} className={soft + " !bg-white"} disabled={Boolean(working)} onClick={() => shelfFile.current?.click()}>{working === "guardar" ? <Loader2 size={13} className="animate-spin"/> : <ImagePlus size={13}/>}Guardar fotos neste tema</button>
        <input ref={shelfFile} type="file" accept="image/*" multiple className="hidden" aria-label="Fotos do banco da rádio" onChange={event => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) void work("guardar", async () => { const ready: string[] = []; for (const item of files.slice(0, 20)) ready.push(await framedPhoto(item)); setShelf(await changeShelf(shelfTheme, list => [...ready, ...list])); toast.success(ready.length === 1 ? "Foto guardada." : `${ready.length} fotos guardadas.`); }, "Não foi possível guardar as fotos."); }}/>
      </div>
      {shelf[shelfTheme]?.length ? <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{shelf[shelfTheme]!.map(photo => <div key={photo} className="relative"><button type="button" aria-label="Usar esta foto" onClick={() => onImage(photo, false)} className={"block aspect-video w-full overflow-hidden rounded-lg " + (photo === url ? "outline outline-2 outline-[#0055ff]" : "")}><img src={photo} alt="" loading="lazy" className="h-full w-full object-cover"/></button>
        <button type="button" aria-label="Tirar do banco" title="Tirar do banco" onClick={() => void work("tirar", async () => setShelf(await changeShelf(shelfTheme, list => list.filter(item => item !== photo))), "Não foi possível tirar a foto.")} className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/65 text-white"><Trash2 size={12} color="#fff"/></button></div>)}</div> : <p className="mt-3 text-[12px] text-slate-600">Nenhuma foto neste tema. Guarde algumas e elas ficam prontas para as próximas notícias.</p>}
    </div>}
    {options && open === "livre" && <div className="mt-3 rounded-xl bg-[#f3f6fb] p-3">
      <form className="flex gap-2" onSubmit={event => { event.preventDefault(); if (subject.trim()) void search(subject); }}><input aria-label="Quem ou o que procurar" value={subject} onChange={event => setSubject(event.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-[12px] text-[#0a2540] outline-none focus:border-[#0055ff]"/><button type="submit" ref={plainCase} disabled={Boolean(working)} className={soft + " !bg-white"}>Procurar</button></form>
      {working === "busca" ? <p role="status" className="mt-3 text-[12px] text-slate-600">Procurando…</p> : found && (found.length ? <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">{found.map(photo => <button key={photo.url} type="button" ref={plainCase} disabled={Boolean(working)} onClick={() => void work("livre", async () => { const image = await framedPhoto(await (await fetch(photo.preview)).blob(), photo.credit); if (live.current) onImage(image, false); }, "Esta foto não abriu. Escolha outra.")} className="overflow-hidden rounded-lg bg-white text-left"><img src={photo.preview} alt="" className="aspect-video w-full object-cover"/><span className="block truncate px-2 py-1.5 text-[11px] text-slate-600" title={photo.credit}>{photo.credit}</span></button>)}</div> : <p className="mt-3 text-[12px] text-slate-600">Nada encontrado. Tente uma palavra mais simples.</p>)}
    </div>}
  </div>;
}
