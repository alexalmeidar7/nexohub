import { localStation } from "./localSupabase";

/** Reading of the sources of news (RSS, Atom or a plain page), used by "Notícias de fontes" and by the Auto Pauta. */
const PROXY = "https://api.allorigins.win/raw?url=";
export type FeedItem = { title: string; link: string; thumbnail: string; pubDate: string; summary?: string };
type NewsItem = FeedItem;

export function sanitizeTitle(t: string): string {
  return (t || "").replace(/\uFFFD/g, "").replace(/\s+/g, " ").trim();
}

function decodeHtmlEntities(text: string): string {
  if (!text) return "";
  const el = document.createElement("textarea");
  el.innerHTML = text;
  return el.value;
}

function pickTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = block.match(re);
  if (!m) return "";
  let v = m[1].trim();
  const cd = v.match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
  if (cd) v = cd[1].trim();
  return v;
}

function parseRssRegex(xml: string): NewsItem[] {
  const results: NewsItem[] = [];
  const blocks = xml.match(/<(item|entry)[\s>][\s\S]*?<\/(item|entry)>/gi) || [];
  for (const block of blocks) {
    const rawTitle = decodeHtmlEntities(pickTag(block, "title"));
    let title = rawTitle.includes("|") ? rawTitle.split("|")[0].trim() : rawTitle;
    if (title.includes(" - ")) title = title.split(" - ")[0].trim();
    if (!title) continue;

    // Link: <link>URL</link> or <link href="URL"/>
    let link = pickTag(block, "link");
    if (!link) {
      const h = block.match(/<link[^>]*href=["']([^"']+)["']/i);
      if (h) link = h[1];
    }
    link = link.trim();

    const pubDate =
      pickTag(block, "pubDate") ||
      pickTag(block, "published") ||
      pickTag(block, "updated") ||
      pickTag(block, "dc:date") ||
      pickTag(block, "date") ||
      "";

    let thumbnail = "";
    const media = block.match(/<(?:media:content|media:thumbnail|thumbnail|content)[^>]*url=["']([^"']+)["']/i);
    if (media) thumbnail = media[1];
    if (!thumbnail) {
      const enc = block.match(/<enclosure[^>]*url=["']([^"']+)["'][^>]*type=["']image[^"']*["']/i)
        || block.match(/<enclosure[^>]*type=["']image[^"']*["'][^>]*url=["']([^"']+)["']/i);
      if (enc) thumbnail = enc[1];
    }
    if (!thumbnail) {
      const desc = pickTag(block, "description") || pickTag(block, "content:encoded") || pickTag(block, "summary");
      const im = desc.match(/<img[^>]+src=["']([^"']+)["']/i);
      if (im) thumbnail = im[1];
    }

    const about = decodeHtmlEntities(pickTag(block, "description") || pickTag(block, "summary")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
    results.push({ title, link, thumbnail, pubDate, summary: about });
  }
  return results;
}

function parseRss(xml: string): NewsItem[] {
  const results: NewsItem[] = [];
  try {
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    // Detect XML parse error (Chrome/Firefox both surface a parsererror element)
    const hasParseError = !!doc.querySelector("parsererror");
    if (hasParseError) return parseRssRegex(xml);

    const items = doc.querySelectorAll("item, entry");
    items.forEach((item) => {
      const rawTitle = decodeHtmlEntities(item.querySelector("title")?.textContent?.trim() || "");
      let title = rawTitle.includes("|") ? rawTitle.split("|")[0].trim() : rawTitle;
      if (title.includes(" - ")) title = title.split(" - ")[0].trim();
      const linkEl = item.querySelector("link");
      const link = (linkEl?.textContent?.trim() || linkEl?.getAttribute("href") || "").trim();
      const pubDate =
        item.querySelector("pubDate")?.textContent?.trim() ||
        item.querySelector("published")?.textContent?.trim() ||
        item.querySelector("updated")?.textContent?.trim() ||
        item.querySelector("date")?.textContent?.trim() ||
        "";
      let thumbnail = "";
      const mediaContent = item.querySelector("content[url], thumbnail[url]");
      if (mediaContent) thumbnail = mediaContent.getAttribute("url") || "";
      if (!thumbnail) {
        const enc = item.querySelector("enclosure[url]");
        if (enc && (enc.getAttribute("type") || "").startsWith("image")) thumbnail = enc.getAttribute("url") || "";
      }
      if (!thumbnail) {
        const desc = item.querySelector("description")?.textContent || "";
        const m = desc.match(/<img[^>]+src=["']([^"']+)["']/i);
        if (m) thumbnail = m[1];
      }
      if (title) results.push({ title, link, thumbnail, pubDate });
    });
  } catch {}
  // If DOM parsing produced nothing but the payload clearly has <item>, retry with regex
  if (results.length === 0 && /<(item|entry)[\s>]/i.test(xml)) {
    return parseRssRegex(xml);
  }
  return results;
}

export function formatPubDate(pubDate: string): string {
  if (!pubDate) return "";
  const d = new Date(pubDate);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function parseHtmlNews(html: string, baseUrl: string): NewsItem[] {
  const results: NewsItem[] = [];
  const seen = new Set<string>();
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    let base: URL | null = null;
    try { base = new URL(baseUrl); } catch {}

    // Prefer <article> blocks, then generic anchors with headings inside
    const articles = Array.from(doc.querySelectorAll("article, .post, .noticia, .card, .news-item, li.post"));
    const scan = (root: Element | Document) => {
      const anchors = Array.from(root.querySelectorAll("a[href]"));
      for (const a of anchors) {
        const href = a.getAttribute("href") || "";
        if (!href || href.startsWith("#") || href.startsWith("javascript:")) continue;
        let link = href;
        try { link = new URL(href, base || undefined).toString(); } catch { continue; }
        if (base && !link.startsWith(base.origin)) continue;
        // Skip navigation-ish links (category pages, home)
        try {
          const u = new URL(link);
          if (u.pathname === "/" || u.pathname.length < 8) continue;
        } catch {}

        // Find a title: heading inside, aria-label, title, or text
        const heading = a.querySelector("h1,h2,h3,h4,h5") as HTMLElement | null;
        let title = (heading?.textContent || a.getAttribute("aria-label") || a.getAttribute("title") || a.textContent || "").trim();
        title = decodeHtmlEntities(title).replace(/\s+/g, " ").trim();
        if (!title || title.length < 20 || title.length > 220) continue;
        if (title.includes("|")) title = title.split("|")[0].trim();

        if (seen.has(link)) continue;
        seen.add(link);

        // Try to find an image nearby
        let thumbnail = "";
        const img = a.querySelector("img") as HTMLImageElement | null;
        if (img) {
          thumbnail = img.getAttribute("src") || img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || "";
          const srcset = img.getAttribute("srcset") || "";
          if (!thumbnail && srcset) thumbnail = srcset.split(",")[0].trim().split(" ")[0];
          if (thumbnail) { try { thumbnail = new URL(thumbnail, base || undefined).toString(); } catch {} }
        }
        results.push({ title, link, thumbnail, pubDate: "" });
        if (results.length >= 30) return;
      }
    };
    if (articles.length) articles.forEach((el) => scan(el));
    if (results.length < 8) scan(doc);
  } catch {}
  return results.slice(0, 15);
}

/** Station's own database: this computer reads the source by itself, without any server of ours. */
async function readHere(url: string): Promise<string> {
  const read = window.houseMixDesktop?.tickerFeed as unknown as ((kind: string, value: string) => Promise<{ ok: boolean; content?: string }>) | undefined;
  const answer = await read?.("page", url).catch(() => null);
  return answer?.ok ? answer.content ?? "" : "";
}

async function callFetchRss(url: string, timeoutMs = 20000): Promise<string> {
  if (localStation()) return readHere(url);
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabaseKey) return "";
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/fetch-rss`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}`, apikey: supabaseKey },
      body: JSON.stringify({ url }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      console.warn("[NoticiasFontes] fetch-rss HTTP", res.status, url);
      return "";
    }
    const data = await res.json();
    if (data?.error) console.warn("[NoticiasFontes] fetch-rss error:", data.error, "url:", url);
    return typeof data?.content === "string" ? data.content : "";
  } catch (e: any) {
    console.warn("[NoticiasFontes] fetch-rss failed:", e?.message || e, "url:", url);
    return "";
  } finally {
    clearTimeout(t);
  }
}

export async function fetchNews(rssUrl: string): Promise<NewsItem[]> {
  // Bust cache with timestamp so we always get fresh
  const cacheBust = localStation() ? rssUrl : `${rssUrl}${rssUrl.includes("?") ? "&" : "?"}_ts=${Date.now()}`;
  let rawContent = await callFetchRss(cacheBust);

  if (rawContent) {
    const r = parseRss(rawContent);
    if (r.length) {
      console.log("[NoticiasFontes] RSS OK:", r.length, "items ←", rssUrl);
      return r.slice(0, 15);
    }
  }

  if (!rawContent && !localStation()) {
    try {
      const res = await fetch(`${PROXY}${encodeURIComponent(cacheBust)}`, { cache: "no-store", signal: AbortSignal.timeout(12000) });
      rawContent = await res.text();
      const r = parseRss(rawContent);
      if (r.length) return r.slice(0, 15);
    } catch {}
  }

  // Fallback: not a valid RSS/Atom feed → treat as HTML page and scrape
  if (rawContent) {
    const html = parseHtmlNews(rawContent, rssUrl);
    if (html.length) {
      console.log("[NoticiasFontes] HTML scrape:", html.length, "items ←", rssUrl);
      return html;
    }
  }

  // Last resort: try common feed paths
  try {
    const base = new URL(rssUrl);
    const candidates = ["/feed", "/rss", "/feed/", "/rss.xml", "/index.xml", "/dynamo/rss2.xml"];
    for (const path of candidates) {
      if (base.pathname.replace(/\/$/, "") === path.replace(/\/$/, "")) continue;
      const tryUrl = `${base.origin}${path}?_ts=${Date.now()}`;
      const content = await callFetchRss(tryUrl, 12000);
      if (content) {
        const r = parseRss(content);
        if (r.length) {
          console.log("[NoticiasFontes] Auto-discovery feed:", tryUrl);
          return r.slice(0, 15);
        }
      }
    }
  } catch {}

  console.warn("[Fontes] Nenhuma notícia extraída para:", rssUrl);
  return [];
}
