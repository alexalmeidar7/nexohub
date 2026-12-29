/** Short headline + subtitle, or one longer headline: the two formats of a news item, made in one request and kept with it. */
import { cleanArticle, fitHeadline, missingFacts, newsSubtitle } from "./newsText";
export type Headlines = { base: string; short: string; subtitle: string; long: string; photo?: string };
export type HeadlineNews = { titulo: string; subtitulo?: string; link?: string; resumo?: string; texto_materia?: string; manchetes?: Headlines; tituloBase?: string; tituloAuto?: string; subtituloAuto?: string };
type Limits = { subtitleEnabled: boolean; titleLimit: number; subtitleLimit: number };
export const SHORT_WORDS = 5, SHORT_LIMIT = 45, LONG_LIMIT = 90;
const words = (value: string) => value.trim().split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
const tidy = (value: unknown) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().replace(/\.$/, "") : "";
/** A headline typed by the person is never touched: the program only changes the one it wrote, or the one that came from the link. */
export const ownTitle = (news: HeadlineNews) => news.tituloAuto === undefined ? !news.link : news.titulo !== news.tituloAuto;
const ownSubtitle = (news: HeadlineNews) => Boolean(news.subtitulo) && news.subtituloAuto !== undefined && news.subtitulo !== news.subtituloAuto;
const fixed = (news: HeadlineNews) => ["Tempo", "Mercado Financeiro"].includes(news.titulo);
export const canAdjust = (news: HeadlineNews) => Boolean(news.titulo.trim()) && !fixed(news) && !(ownTitle(news) && ownSubtitle(news)) && Boolean(news.link || news.texto_materia || news.resumo);
export const baseTitle = (news: HeadlineNews) => news.manchetes?.base || news.tituloBase || news.titulo;
export const newsBody = (news: HeadlineNews) => cleanArticle(news.texto_materia || "") || news.resumo || "";
/** Only what fits the rules and is written in the news is used. */
export function checkHeadlines(news: HeadlineNews, answer: { short?: unknown; subtitle?: unknown; long?: unknown; photo?: unknown } | undefined): Headlines | null {
  const short = tidy(answer?.short), subtitle = tidy(answer?.subtitle), long = tidy(answer?.long), base = baseTitle(news);
  if (!short || !subtitle || !long || words(short) > SHORT_WORDS || words(short) < 2 || long.length > LONG_LIMIT + 15) return null;
  return missingFacts(`${short}\n${subtitle}\n${long}`, `${base} ${news.resumo ?? ""} ${newsBody(news)}`).length ? null : { base, short, subtitle, long, photo: tidy(answer?.photo) };
}
/** The news item in the format chosen for the script. Without an answer of the AI the headline of the site stays, whole when it fits. */
export function applyHeadlines<T extends HeadlineNews>(news: T, settings: Limits): T {
  if (!canAdjust(news)) return news;
  const ready = news.manchetes, next = { ...news, tituloBase: baseTitle(news) }, on = settings.subtitleEnabled;
  if (!ownTitle(news)) next.titulo = next.tituloAuto = fitHeadline(ready ? on ? ready.short : ready.long : baseTitle(news), Math.max(on ? 0 : LONG_LIMIT, settings.titleLimit));
  if (on && !ownSubtitle(news)) { const text = ready?.subtitle || news.subtitulo || newsSubtitle(baseTitle(news), news.resumo ?? "", newsBody(news), settings.subtitleLimit); next.subtitulo = next.subtituloAuto = fitHeadline(text, settings.subtitleLimit); }
  return next;
}
