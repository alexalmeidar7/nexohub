import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { applyHeadlines, baseTitle, checkHeadlines, LONG_LIMIT, newsBody, type HeadlineNews } from "./newsHeadlines";
import { newsArt } from "./newsImages";
import { newsTheme } from "./newsThemes";
import { cleanArticle, fitHeadline, newsSubtitle } from "./newsText";
import { prepareRoteiroImage } from "./roteiroPng";
import { normalizeHeadlineSettings, type RoteiroHeadlineSettings } from "./roteiroImportSettings";
import { localStation, localStationRequest } from "./localSupabase";
import { publishDesktopRoteiro, isFmRoteiroStudio } from "./desktopRoteiroPublish";
import { scriptNewsHtml, scriptPeopleHtml, scriptTicker, scriptTitleHtml, scriptXml } from "./scriptNews";

/**
 * "Salvar" closes the script at once. What was still being made for its news (subtitle, headline of the AI, photo) used to
 * be lost, and the vMix received the field empty. It is finished here, after the save, and the file is written again.
 */
export type FinishNews = HeadlineNews & { imagemUrl?: string; imagemOriginalUrl?: string; imagemPngPendente?: boolean; imagemArte?: boolean; escalada?: boolean };
const special = (n: FinishNews) => ["Tempo", "Mercado Financeiro"].includes(n.titulo);
/** Without a subtitle. One erased by the person stays erased. */
export const missingSubtitle = (n: FinishNews) => Boolean(n.titulo?.trim()) && !special(n) && !n.subtitulo?.trim() && !n.subtituloAuto?.trim();
const ownText = (n: FinishNews) => !n.manchetes && Boolean(n.tituloAuto) && n.titulo === n.tituloAuto;
const draftSubtitle = (n: FinishNews) => !n.manchetes && Boolean(n.subtituloAuto) && n.subtitulo === n.subtituloAuto;
const missingPhoto = (n: FinishNews) => Boolean(n.titulo?.trim()) && !n.imagemUrl?.trim();
export const unfinished = (n: FinishNews, settings: RoteiroHeadlineSettings) => !special(n) && (Boolean(n.link) && !n.titulo?.trim() || ownText(n) || settings.subtitleEnabled && (missingSubtitle(n) || draftSubtitle(n)) || missingPhoto(n));

/** The subtitle written here, from the text of the news, before the file is saved. */
export function withLocalSubtitle<T extends FinishNews>(n: T, settings: RoteiroHeadlineSettings): T {
  if (!settings.subtitleEnabled || !missingSubtitle(n)) return n;
  const text = newsSubtitle(baseTitle(n), n.resumo ?? "", newsBody(n), settings.subtitleLimit);
  return text ? { ...n, subtitulo: text, subtituloAuto: text } : n;
}
/** Puts what was finished over the news as they are now: what the person changed meanwhile is kept. */
export function mergeFinished<T extends FinishNews>(now: T, before: FinishNews, done: Partial<FinishNews>): T {
  const next = { ...now } as Record<string, unknown>, old = before as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(done)) if (value !== undefined && (next[key] ?? "") === (old[key] ?? "")) next[key] = value;
  return next as T;
}
const keyOf = (n: FinishNews) => n.link || "titulo:" + n.titulo;
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
const table = (name: string) => (supabase as unknown as { from: (table: string) => any }).from(name);
const parse = (value: unknown): Record<string, unknown> => { let next = value; for (let turn = 0; turn < 2 && typeof next === "string"; turn++) next = JSON.parse(next); return next && typeof next === "object" && !Array.isArray(next) ? next as Record<string, unknown> : {}; };
type Block = { noticias: FinishNews[] };

async function finishOne(n: FinishNews, settings: RoteiroHeadlineSettings): Promise<FinishNews> {
  let next = { ...n };
  if (next.link && (!newsBody(next) || !next.titulo?.trim())) {
    const { data } = await supabase.functions.invoke("fetch-rss", { body: { url: next.link } }).catch(() => ({ data: null })) as { data: { ok?: boolean; title?: string; summary?: string; description?: string; journalisticText?: string; image?: string } | null };
    if (data?.ok && data.title && !next.titulo?.trim()) { const title = fitHeadline(data.title, LONG_LIMIT); next = { ...next, titulo: title, tituloAuto: title, tituloBase: data.title }; }
    if (data?.ok) next = { ...next, resumo: next.resumo || data.summary || data.description || "", texto_materia: next.texto_materia || cleanArticle(data.journalisticText || ""), imagemOriginalUrl: next.imagemOriginalUrl || (next.imagemUrl ? undefined : data.image) };
  }
  return withLocalSubtitle(next, settings);
}
async function finishPhoto(n: FinishNews, owner: string, slug: string): Promise<FinishNews> {
  if (!missingPhoto(n)) return n;
  if (n.imagemOriginalUrl) try { return { ...n, imagemUrl: await prepareRoteiroImage(n.imagemOriginalUrl, owner, slug), imagemPngPendente: false }; } catch { /* the site did not give it: the art takes its place */ }
  try { return { ...n, imagemUrl: await newsArt(n.titulo, newsTheme(n.titulo, newsBody(n))), imagemArte: true, imagemPngPendente: false }; } catch { return n; }
}
const running = new Map<string, number>();
export async function finishScript(id: string): Promise<{ changed: number; without: number } | null> {
  const station = localStation(), ask = localStationRequest(); if (!station || !id) return null;
  const turn = (running.get(id) ?? 0) + 1; running.set(id, turn);
  const read = async () => { const { data, error } = await table("roteiros").select("*").eq("id", id).maybeSingle(); if (error) throw new Error(error.message); return data as (Record<string, unknown> & { id: string }) | null; };
  const row = await read(); if (!row) return null;
  const first = parse(row.participantes), settings = normalizeHeadlineSettings(first.headlineSettings), blocksOf = (data: Record<string, unknown>) => (Array.isArray(data.blocos) ? data.blocos : []) as Block[];
  const before = blocksOf(first).flatMap(b => b?.noticias ?? []).filter(n => n && unfinished(n, settings)); if (!before.length) return { changed: 0, without: 0 };
  const list: { before: FinishNews; now: FinishNews }[] = [];
  for (const n of before) list.push({ before: n, now: await finishOne(n, settings) });
  for (let at = 0; ask && at < list.length; at += 10) {
    const group = list.slice(at, at + 10).filter(({ now }) => !now.manchetes && newsBody(now) && (ownText(now) || settings.subtitleEnabled && (missingSubtitle(now) || draftSubtitle(now)))); if (!group.length) continue;
    const answer = await ask("news-text", { items: group.map(({ now }) => ({ title: baseTitle(now), text: newsBody(now).slice(0, 2500) })), subtitleLimit: Math.min(160, settings.subtitleLimit) }).catch(() => null) as { items?: Record<string, unknown>[] } | null;
    if (!answer?.items?.length) break;
    group.forEach((item, index) => {
      const ready = checkHeadlines(item.now, answer.items![index]); if (!ready) return;
      // A headline typed, or that came ready from the file of the script, is not touched: it only receives the subtitle.
      if (ownText(item.now)) item.now = applyHeadlines({ ...item.now, manchetes: ready }, settings);
      else { const text = fitHeadline(ready.subtitle, settings.subtitleLimit); item.now = { ...item.now, subtitulo: text, subtituloAuto: text }; }
    });
  }
  for (const item of list) item.now = await finishPhoto(item.now, station.owner, station.slug);
  // A newer save of the same script takes over from here.
  if (running.get(id) !== turn) return null;
  const last = await read(); if (!last) return null;
  const data = parse(last.participantes), ready = new Map(list.map(item => [keyOf(item.before), item])), renamed = new Map<string, FinishNews>(); let changed = 0;
  const blocks = blocksOf(data).map(b => ({ ...b, noticias: (b?.noticias ?? []).map(n => {
    const item = n && ready.get(keyOf(n)); if (!item) return n;
    const next = mergeFinished(n, item.before, item.now); if (JSON.stringify(next) === JSON.stringify(n)) return n;
    changed++; renamed.set(n.titulo, next); return next;
  }) }));
  const without = settings.subtitleEnabled ? blocks.flatMap(b => b.noticias).filter(n => n && missingSubtitle(n)).length : 0;
  if (!changed) return { changed, without };
  const people = (Array.isArray(data.participantes) ? data.participantes : []) as { nome: string }[], opening = ((Array.isArray(data.escaladaList) ? data.escaladaList : []) as { titulo: string; imagemUrl?: string }[]).map(e => { const n = renamed.get(e.titulo); return n ? { ...e, titulo: n.titulo, imagemUrl: e.imagemUrl || n.imagemUrl || "" } : e; });
  const name = String(last.programa_nome ?? ""), studio = String(last.estudio ?? ""), at = new Date().toISOString();
  const patch = { participantes: JSON.stringify({ ...data, blocos: blocks, escaladaList: opening }), conteudo_html: scriptTitleHtml(name) + scriptPeopleHtml(people) + scriptNewsHtml(opening, blocks), tickertitulos: scriptTicker(blocks), updated_at: at };
  const { error } = await table("roteiros").update(patch).eq("id", id); if (error) throw new Error(error.message);
  window.dispatchEvent(new CustomEvent("nexohub:roteiros-updated", { detail: { roteiro: { ...last, ...patch } } }));
  const desktop = window.houseMixDesktop, file = !last.agendado_para_envio && isFmRoteiroStudio(studio) ? await Promise.resolve(desktop?.readXml?.(station.slug, "roteiro.xml")).catch(() => "") : "";
  const shown = typeof file === "string" && file ? new DOMParser().parseFromString(file, "application/xml").querySelector("programaExpress > programa")?.textContent?.trim() : "";
  if (shown && shown === name.trim()) {
    const { data: programs } = await table("programas").select("*").eq("nome", name), program = ((programs ?? []) as { estudio?: string; horario_inicio?: string; horario_fim?: string }[]).find(p => p.estudio === studio) ?? programs?.[0];
    await publishDesktopRoteiro(station.slug, studio, scriptXml({ program: name, studio, start: program?.horario_inicio ?? String(last.horario ?? ""), end: program?.horario_fim, people, opening, blocks, fixed: String(data.campoFixo ?? ""), subtitle: settings.subtitleEnabled }), at, patch.conteudo_html, String(last.horario ?? ""), station.owner);
  }
  return { changed, without };
}
/** Called by "Salvar": never holds the screen. */
export function finishScriptAfterSave(id: string, news: FinishNews[], settings: RoteiroHeadlineSettings) {
  if (!localStation() || !news.some(n => unfinished(n, settings))) return;
  void finishScript(id).then(result => {
    if (!result) return;
    if (result.without) toast.warning(result.without === 1 ? "1 notícia ficou sem subtítulo, porque está sem texto e sem link." : `${result.without} notícias ficaram sem subtítulo, porque estão sem texto e sem link.`, { duration: 9000 });
    else if (result.changed) toast.success("Subtítulos e fotos completados no XML do roteiro.");
  }).catch(error => { console.warn("[Roteiro] complemento depois de salvar:", error); toast.warning("O roteiro foi salvo, mas alguns subtítulos não ficaram prontos. Abra e salve de novo.", { duration: 9000 }); });
}
