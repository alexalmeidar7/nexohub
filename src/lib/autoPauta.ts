import { supabase } from "@/integrations/supabase/client";
import { localStation, localStationRequest } from "./localSupabase";
import { fetchNews, type FeedItem } from "./newsFeeds";
import { downloadImage, framedPhoto, newsArt } from "./newsImages";
import { applyHeadlines, checkHeadlines, LONG_LIMIT, SHORT_LIMIT, type Headlines } from "./newsHeadlines";
import { badHeadline, cleanArticle, cleanHeadline, headlineFrom, missingFacts } from "./newsText";
import { NEWS_THEMES, newsTheme, type NewsTheme } from "./newsThemes";
import type { CardBrand } from "./newsCards";

/**
 * Auto Pauta: before each meeting the principal computer reads the station's sources, writes each news for the radio and
 * leaves everything ready for the team to approve. Nothing goes on air, to the site or to the networks by itself.
 */
export type NewsSource = { id: string; name: string; rss_url: string; parent_id?: string | null; category?: string | null; position?: number; enabled?: boolean; builtin?: string; read_at?: string; read_ok?: boolean; created_at?: string };
export type Meeting = { id: string; time: string; name: string; days: number[]; on: boolean };
export type PautaStatus = "nova" | "aprovada" | "recusada";
export type PautaItem = {
  id: string; status: PautaStatus; brought_at: string; meeting?: string; link: string; fonte: string; assunto: NewsTheme; published_at?: string;
  titulo: string; subtitulo: string; resumo: string; texto_materia: string; legenda: string; imagemUrl: string; imagemArte?: boolean; imagemSite?: string; foto?: string;
  /** Both formats of the headline and what the program wrote: the script uses the one it is set to. */
  manchetes?: Headlines; tituloBase?: string; tituloAuto?: string; subtituloAuto?: string;
  /** Without the AI the text is still the one of the source: it must be rewritten by a person. */
  original?: boolean; conferir?: string[]; enviado?: { roteiro?: string; arte?: string; site?: string };
};
export type PautaRun = { state: "running" | "done" | "error"; at: string; done: number; total: number; note?: string };
export type PautaConfig = { meetings: Meeting[]; amount: number; topics: NewsTheme[]; seeded: string[]; seen: string[]; runs: Record<string, string>; request_at?: string; request_done?: string; run?: PautaRun; brand?: Partial<CardBrand> };

export const AMOUNTS = [6, 12, 18, 24];
export const TOPICS = Object.keys(NEWS_THEMES) as NewsTheme[];
export const topicName = (key: NewsTheme) => key === "geral" ? "Geral" : NEWS_THEMES[key].name;
/** The search starts this long before the meeting. */
export const LEAD_MINUTES = 40;
const DEFAULTS: PautaConfig = { meetings: [{ id: "manha", time: "08:00", name: "Manhã", days: [1, 2, 3, 4, 5], on: false }], amount: 12, topics: [], seeded: [], seen: [], runs: {} };

/** National sources that come ready. The second address is used when the first one does not answer. */
export const NATIONAL: { key: string; name: string; category: string; urls: string[] }[] = [
  { key: "agencia-brasil", name: "Agência Brasil", category: "Geral", urls: ["https://agenciabrasil.ebc.com.br/feed/ultimasnoticias/feed.xml", "https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml", "https://agenciabrasil.ebc.com.br/ultimas"] },
  { key: "agencia-brasil-economia", name: "Agência Brasil Economia", category: "Economia", urls: ["https://agenciabrasil.ebc.com.br/rss/economia/feed.xml", "https://agenciabrasil.ebc.com.br/economia"] },
  { key: "agencia-brasil-esportes", name: "Agência Brasil Esportes", category: "Esporte", urls: ["https://agenciabrasil.ebc.com.br/rss/esportes/feed.xml", "https://agenciabrasil.ebc.com.br/esportes"] },
  { key: "agencia-camara", name: "Agência Câmara", category: "Política", urls: ["https://www.camara.leg.br/noticias/rss/ultimas-noticias", "https://www.camara.leg.br/noticias/ultimas"] },
  { key: "agencia-senado", name: "Agência Senado", category: "Política", urls: ["https://www12.senado.leg.br/noticias/feed/todasnoticias/RSS", "https://www12.senado.leg.br/noticias/ultimas"] },
  { key: "g1", name: "G1", category: "Geral", urls: ["https://g1.globo.com/rss/g1/", "https://g1.globo.com/"] },
  { key: "poder360", name: "Poder360", category: "Política", urls: ["https://www.poder360.com.br/feed/", "https://www.poder360.com.br/"] },
];

/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
const table = (name: string) => (supabase as unknown as { from: (table: string) => any }).from(name);
async function answer<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}
const changed = () => window.dispatchEvent(new Event("housemix:auto-pauta"));

export async function readConfig(): Promise<PautaConfig> {
  const row = await answer<Partial<PautaConfig> | null>(table("auto_pauta_config").select("*").maybeSingle());
  return { ...DEFAULTS, ...(row ?? {}) };
}
/** Only the fields sent change; a change made at the same time in another computer is read again and kept. */
export async function saveConfig(patch: Partial<PautaConfig>): Promise<void> {
  for (let turn = 0; ; turn++) {
    try { await answer(table("auto_pauta_config").upsert(patch)); break; }
    catch (error) { if (turn >= 3) throw error; await new Promise(done => setTimeout(done, 250 * (turn + 1))); }
  }
  changed();
}

const sameAddress = (a: string, b: string) => a.replace(/^https?:\/\/(?:www\.)?|\/+$/gi, "").toLowerCase() === b.replace(/^https?:\/\/(?:www\.)?|\/+$/gi, "").toLowerCase();
let preparing: Promise<void> | null = null;
/** The sources typed in this computer before go to the station's database, and the national ones enter only once: a deleted one never comes back. */
export function prepareSources(): Promise<void> {
  return preparing ??= (async () => {
    const owner = localStation()?.owner, key = `housemix:local-table:${owner}:custom_news_sites`;
    let old: NewsSource[] = [];
    try { const rows = JSON.parse(localStorage.getItem(key) || "[]"); if (Array.isArray(rows)) old = rows; } catch { /* unreadable: nothing to bring */ }
    const config = await readConfig(), missing = NATIONAL.filter(source => !config.seeded.includes(source.key));
    if (!old.length && !missing.length) return;
    const known = await listSources();
    let position = known.reduce((most, row) => Math.max(most, row.position ?? 0), 0);
    for (const row of old) if (row?.id && row.rss_url && !known.some(item => item.id === row.id || sameAddress(item.rss_url, row.rss_url))) {
      const { user_id: _owner, ...data } = row as NewsSource & { user_id?: string };
      await answer(table("custom_news_sites").insert({ ...data, enabled: true, position: ++position })); known.push(row);
    }
    for (const source of missing) if (!known.some(item => source.urls.some(url => sameAddress(item.rss_url, url))))
      await answer(table("custom_news_sites").insert({ name: source.name, rss_url: source.urls[0], category: source.category, builtin: source.key, enabled: true, position: ++position }));
    if (missing.length) await saveConfig({ seeded: [...config.seeded, ...missing.map(source => source.key)] });
    if (old.length) localStorage.removeItem(key);
  })().finally(() => { preparing = null; });
}
export const listSources = async () => (await answer<NewsSource[]>(table("custom_news_sites").select("*").order("position", { ascending: true }).order("created_at", { ascending: true }))) ?? [];
export async function addSource(address: string, name = "") {
  const typed = address.trim(), url = /^https?:\/\//i.test(typed) ? typed : "https://" + typed;
  if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url)) throw new Error("Confira o endereço do site.");
  const all = await listSources();
  if (all.some(source => sameAddress(source.rss_url, url))) throw new Error("Esta fonte já está na lista.");
  const label = name.trim() || new URL(url).hostname.replace(/^www\./, "");
  await answer(table("custom_news_sites").insert({ name: label, rss_url: url, parent_id: null, category: null, enabled: true, position: all.reduce((most, row) => Math.max(most, row.position ?? 0), 0) + 1 }));
}
export const changeSource = (id: string, patch: Partial<NewsSource>) => answer(table("custom_news_sites").update(patch).eq("id", id));
export async function removeSource(id: string) {
  // The ones under it become sources of their own.
  await answer(table("custom_news_sites").update({ parent_id: null }).eq("parent_id", id));
  await answer(table("custom_news_sites").delete().eq("id", id));
}
export async function orderSources(ids: string[]) { for (const [index, id] of ids.entries()) await changeSource(id, { position: index + 1 }); }
export async function readSource(source: NewsSource): Promise<FeedItem[]> {
  const ready = NATIONAL.find(item => item.key === source.builtin), urls = ready && ready.urls.includes(source.rss_url) ? ready.urls : [source.rss_url];
  let items: FeedItem[] = [];
  for (const url of urls) { items = await fetchNews(url).catch(() => []); if (items.length) break; }
  const ok = items.length > 0;
  if (source.read_ok !== ok || Date.now() - Date.parse(source.read_at ?? "") > 3_600_000 || !source.read_at) await changeSource(source.id, { read_ok: ok, read_at: new Date().toISOString() }).catch(() => {});
  return items;
}

export const listPauta = async (): Promise<PautaItem[]> => ((await answer<PautaItem[]>(table("auto_pauta").select("*"))) ?? []).sort((a, b) => b.brought_at.localeCompare(a.brought_at));
export async function changePauta(id: string, patch: Partial<PautaItem>) { await answer(table("auto_pauta").update(patch).eq("id", id)); changed(); }

const plain = (value: string) => value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "");
const wordsOf = (title: string) => new Set(plain(title).split(/[^a-z0-9]+/).filter(word => word.length > 3));
/** The same subject told by two sources. */
export function sameSubject(a: string, b: string): boolean {
  const x = wordsOf(a), y = wordsOf(b); if (!x.size || !y.size) return false;
  const both = [...x].filter(word => y.has(word)).length;
  return both >= 3 && both / Math.min(x.size, y.size) >= .55;
}
export type Candidate = FeedItem & { source: string; order: number; topic: NewsTheme; time: number };
/** The chosen subjects first; then one of each source by turns, in the station's order, the newest first and never the same news twice. */
export function choosePauta(found: Candidate[], { amount, topics, seen, known, now = Date.now() }: { amount: number; topics: NewsTheme[]; seen: string[]; known: string[]; now?: number }): Candidate[] {
  const fresh = found.filter(item => /^https?:\/\//i.test(item.link) && !seen.includes(item.link) && !badHeadline(item.title) && (!item.time || now - item.time < 36 * 3_600_000 && item.time - now < 3_600_000));
  const chosen: Candidate[] = [];
  const take = (pool: Candidate[]) => {
    const lines = new Map<number, Candidate[]>();
    for (const item of [...pool].sort((a, b) => b.time - a.time)) lines.set(item.order, [...(lines.get(item.order) ?? []), item]);
    const order = [...lines.keys()].sort((a, b) => a - b);
    for (let left = true; left && chosen.length < amount;) {
      left = false;
      for (const key of order) {
        const line = lines.get(key)!; let next: Candidate | undefined;
        while ((next = line.shift())) if (!chosen.some(item => item.link === next!.link || sameSubject(item.title, next!.title)) && !known.some(title => sameSubject(title, next!.title))) break;
        if (next && chosen.length < amount) { chosen.push(next); left = true; }
      }
    }
  };
  if (topics.length) take(fresh.filter(item => topics.includes(item.topic)));
  take(fresh.filter(item => !chosen.includes(item)));
  return chosen;
}

/** Which meeting must be prepared now: from 40 minutes before it until two hours after, once a day. */
export function dueMeeting(config: Pick<PautaConfig, "meetings" | "runs">, now = new Date()): Meeting | null {
  const minutes = now.getHours() * 60 + now.getMinutes();
  return config.meetings.find(meeting => {
    if (!meeting.on || !/^\d{2}:\d{2}$/.test(meeting.time) || config.runs[meeting.id] === runKey(meeting, now)) return false;
    const [hour, minute] = meeting.time.split(":").map(Number), at = hour * 60 + minute, start = at - LEAD_MINUTES;
    // A meeting just after midnight is prepared on the evening before.
    if (start < 0 && minutes >= 1440 + start) return meeting.days.includes((now.getDay() + 1) % 7);
    return meeting.days.includes(now.getDay()) && minutes >= start && minutes < at + 120;
  }) ?? null;
}
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export const runKey = (meeting: Meeting, now = new Date()) => {
  const [hour, minute] = meeting.time.split(":").map(Number), early = hour * 60 + minute < LEAD_MINUTES && now.getHours() >= 23;
  return `${dayKey(early ? new Date(now.getTime() + 3_600_000) : now)} ${meeting.time}`;
};
export function nextMeeting(config: Pick<PautaConfig, "meetings">, now = new Date()): { meeting: Meeting; at: Date } | null {
  let best: { meeting: Meeting; at: Date } | null = null;
  for (const meeting of config.meetings) if (meeting.on) for (let ahead = 0; ahead < 8; ahead++) {
    const at = new Date(now); at.setDate(at.getDate() + ahead); const [hour, minute] = meeting.time.split(":").map(Number); at.setHours(hour, minute, 0, 0);
    if (at > now && meeting.days.includes(at.getDay())) { if (!best || at < best.at) best = { meeting, at }; break; }
  }
  return best;
}

type Article = { short: string; subtitle: string; long: string; photo: string; summary: string; body: string; caption: string };
export const REASONS: Record<string, string> = { limit: "O limite de hoje da inteligência artificial acabou.", off: "A inteligência artificial ainda não foi ligada no site da Nexo.", station: "Esta rádio ainda não foi autorizada na Gestão das curiosidades.", offline: "Sem internet agora.", unavailable: "A inteligência artificial não respondeu agora." };
export async function writeArticles(news: { title: string; text: string; source: string }[]): Promise<{ articles: Article[]; reason?: string }> {
  const ask = localStationRequest(); if (!ask) return { articles: [], reason: "offline" };
  try { return await ask("news-text", { articles: news.map(item => ({ ...item, text: item.text.slice(0, 7000) })), subtitleLimit: 120 }) as { articles: Article[]; reason?: string }; }
  catch { return { articles: [], reason: "offline" }; }
}
/** The caption of the post always says where the information came from. */
export const captionFor = (news: { titulo: string; subtitulo?: string; resumo?: string; legenda?: string; fonte?: string }) => {
  const body = (news.legenda || [news.titulo, news.resumo || news.subtitulo].filter(Boolean).join("\n\n")).trim();
  if (!news.fonte || plain(body).includes("com informacoes")) return body;
  const lines = body.split("\n"), tags = lines.length > 1 && /^\s*#/.test(lines[lines.length - 1]) ? lines.pop() : "";
  return [lines.join("\n").trim(), `Com informações de ${news.fonte}.`, tags].filter(Boolean).join("\n\n");
};
/** Puts what the AI wrote in the news, or leaves the original marked for a person to rewrite. */
export function withArticle(item: PautaItem, made: Article | undefined, base: string, text: string): PautaItem {
  const news = { titulo: base, link: item.link, tituloAuto: base, tituloBase: base, texto_materia: text, resumo: item.resumo };
  const headlines = made ? checkHeadlines(news, made) : null;
  const ready = applyHeadlines({ ...news, subtitulo: "", subtituloAuto: "", manchetes: headlines ?? undefined }, { titleLimit: headlines ? SHORT_LIMIT : LONG_LIMIT, subtitleLimit: 120, subtitleEnabled: true });
  const written = made && made.body.length > 120 ? made.body : "";
  return { ...item, titulo: ready.titulo, subtitulo: ready.subtitulo ?? "", manchetes: headlines ?? undefined, tituloBase: base, tituloAuto: ready.titulo, subtituloAuto: ready.subtitulo ?? "", foto: headlines?.photo || undefined, resumo: made?.summary || item.resumo, texto_materia: written || text, legenda: made?.caption ?? "", original: !written,
    conferir: written ? missingFacts(`${ready.titulo}\n${ready.subtitulo}\n${made!.summary}\n${written}`, `${base} ${text} ${item.fonte}`).slice(0, 8) : [] };
}

type Page = { ok: boolean; title?: string; site?: string; description?: string; text?: string; images?: string[] };
async function readPage(url: string): Promise<Page | null> {
  const read = window.houseMixDesktop?.tickerFeed as unknown as ((kind: string, value: string) => Promise<Page>) | undefined;
  return await read?.("article", url).catch(() => null) ?? null;
}
let running: Promise<PautaRun> | null = null;
export const pautaRunning = () => Boolean(running);
/** One search. Each news is kept as soon as it is ready. */
export function bringPauta(meeting?: Meeting): Promise<PautaRun> {
  return running ??= (async (): Promise<PautaRun> => {
    const started = new Date();
    let run: PautaRun = { state: "running", at: started.toISOString(), done: 0, total: 0 };
    const tell = async (next: Partial<PautaRun>, more: Partial<PautaConfig> = {}) => { run = { ...run, ...next }; await saveConfig({ run, ...more }).catch(error => console.warn("[Auto Pauta]", error)); };
    try {
      await prepareSources();
      const config = await readConfig(), sources = (await listSources()).filter(source => source.enabled !== false);
      await tell({ total: config.amount });
      if (!sources.length) { await tell({ state: "error", note: "Nenhuma fonte ligada. Ligue ou adicione uma em Fontes e horários." }); return run; }
      const names = new Map(sources.map(source => [source.id, source]));
      const found: Candidate[] = [];
      // Three sources at a time.
      const line = sources.map((source, order) => ({ source, order }));
      await Promise.all([0, 1, 2].map(async () => { for (let next = line.shift(); next; next = line.shift()) {
        const { source, order } = next, items = await readSource(source), parent = source.parent_id ? names.get(source.parent_id)?.name : "";
        for (const item of items) { const time = Date.parse(item.pubDate); found.push({ ...item, link: item.link.replace(/&amp;/g, "&").trim(), source: parent ? `${parent}` : source.name, order, topic: newsTheme(item.title, `${source.category ?? ""} ${item.summary ?? ""}`), time: Number.isFinite(time) ? time : 0 }); }
      } }));
      if (!found.length) { await tell({ state: "error", note: "Nenhuma fonte respondeu. Confira a internet do computador principal." }); return run; }
      const old = await listPauta(), chosen = choosePauta(found, { amount: config.amount + 6, topics: config.topics, seen: [...config.seen, ...old.map(item => item.link)], known: old.filter(item => Date.now() - Date.parse(item.brought_at) < 3 * 86_400_000).map(item => item.titulo) });
      const seen: string[] = []; let reason = "", ready: { item: PautaItem; base: string; text: string }[] = [];
      const finish = async () => {
        const batch = ready; ready = []; if (!batch.length) return;
        const made = reason === "limit" || reason === "off" || reason === "station" ? { articles: [], reason } : await writeArticles(batch.map(({ item, base, text }) => ({ title: base, text, source: item.fonte })));
        reason = made.reason ?? "";
        for (const [index, { item, base, text }] of batch.entries()) {
          const news = withArticle(item, made.articles[index], base, text);
          news.assunto = newsTheme(news.titulo, news.texto_materia) === "geral" ? item.assunto : newsTheme(news.titulo, news.texto_materia);
          let image = "";
          if (item.imagemSite) image = await downloadImage(item.imagemSite).then(photo => framedPhoto(photo)).catch(() => "");
          if (!image) { image = await newsArt(news.titulo, news.assunto).catch(() => ""); news.imagemArte = Boolean(image); }
          news.imagemUrl = image;
          await answer(table("auto_pauta").insert(news)); seen.push(news.link);
          await tell({ done: run.done + 1 });
        }
      };
      for (const item of chosen) {
        if (run.done + ready.length >= config.amount) break;
        const page = await readPage(item.link), text = cleanArticle(page?.text ?? "");
        // A page without the news itself (video, gallery, subscribers only) gives its place to the next one.
        if (text.length < 160) { seen.push(item.link); continue; }
        const base = headlineFrom(cleanHeadline(page?.title || item.title, page?.site, item.link), text) || item.title;
        ready.push({ base, text, item: { id: crypto.randomUUID(), status: "nova", brought_at: new Date().toISOString(), meeting: meeting ? `${meeting.name} ${meeting.time}`.trim() : undefined, link: item.link, fonte: item.source, assunto: item.topic,
          published_at: item.time ? new Date(item.time).toISOString() : undefined, titulo: base, subtitulo: "", resumo: page?.description || item.summary || "", texto_materia: text, legenda: "", imagemUrl: "", imagemSite: page?.images?.[0] || item.thumbnail || undefined } });
        if (ready.length === 2) await finish();
      }
      await finish();
      await clean(old);
      const latest = await readConfig();
      await tell({ state: "done", total: run.done, note: reason ? `${REASONS[reason] ?? REASONS.unavailable} Algumas notícias ficaram com o texto da fonte: reescreva antes de usar.` : run.done ? undefined : "Nada de novo nas fontes desde a última busca." },
        { seen: [...latest.seen, ...seen].slice(-600), ...(meeting ? { runs: { ...latest.runs, [meeting.id]: runKey(meeting, started) } } : {}) });
    } catch (error) { console.warn("[Auto Pauta]", error); await tell({ state: "error", note: "A busca parou no meio. As notícias que já chegaram estão guardadas." }); }
    return run;
  })().finally(() => { running = null; changed(); });
}
/** Refused after 2 days, not looked at after 7 and approved after 45: they leave the list. */
async function clean(items: PautaItem[]) {
  const limit = { recusada: 2, nova: 7, aprovada: 45 };
  for (const item of items) if (Date.now() - Date.parse(item.brought_at) > (limit[item.status] ?? 7) * 86_400_000) await answer(table("auto_pauta").delete().eq("id", item.id)).catch(() => {});
}
/** "Buscar agora", from any computer of the station: the principal does the reading. */
export const askPauta = () => saveConfig({ request_at: new Date().toISOString() });

/** Runs only in the principal computer. */
export function startAutoPauta(): () => void {
  let live = true, retry = 0, busy = false, served = "";
  const tick = async () => {
    if (!live || busy || running) return;
    busy = true;
    try {
      const config = await readConfig(), asked = config.request_at ?? "";
      // A search interrupted by a closed program is not left "searching" forever.
      if (config.run?.state === "running" && Date.now() - Date.parse(config.run.at) > 60_000 * 2 && !served) await saveConfig({ run: { ...config.run, state: "done" } });
      const meeting = dueMeeting(config), request = asked && asked !== served && asked !== config.request_done && Math.abs(Date.now() - Date.parse(asked)) < 30 * 60_000;
      if (request) { served = asked; try { await bringPauta(); } finally { await saveConfig({ request_done: asked }); } }
      else if (meeting && Date.now() >= retry) { const run = await bringPauta(meeting); if (run.state === "error") retry = Date.now() + 5 * 60_000; }
      served ||= "-";
    } catch (error) { console.warn("[Auto Pauta]", error); } finally { busy = false; }
  };
  const timer = window.setInterval(() => void tick(), 20_000), first = window.setTimeout(() => void tick(), 8000), now = () => void tick();
  window.addEventListener("housemix:auto-pauta-now", now);
  return () => { live = false; window.clearInterval(timer); window.clearTimeout(first); window.removeEventListener("housemix:auto-pauta-now", now); };
}
