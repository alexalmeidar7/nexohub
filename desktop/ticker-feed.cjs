"use strict";
// Public ticker feeds (currency quotes, weather and the station's RSS) fetched by the main
// process, because Plan A blocks every network request in the renderer. Each feed
// is cached, deduplicated while in flight and backed off after a failure, so a
// ticker that re-renders or several open tabs never multiply the requests. The
// last good value is kept when the internet is down.

const QUOTES_URL = "https://economia.awesomeapi.com.br/last/USD-BRL,EUR-BRL";
const QUOTES_TTL = 60_000;
const WEATHER_TTL = 10 * 60_000;
const RSS_TTL = 4 * 60_000;
const FAILURE_BACKOFF = 5 * 60_000;
const MAX_BYTES = 1_000_000;
const PAGE_BYTES = 4_000_000;
const IMAGE_BYTES = 20_000_000;
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const MAX_TITLES = 30;
const MAX_FEEDS = 8;

function rssUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  let url;
  try { url = new URL(value.trim()); } catch { return null; }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host === "0.0.0.0" || host === "::" || host === "::1" ||
      /^127\./.test(host) || /^169\.254\./.test(host) || /^fe80:/i.test(host)) return null;
  return url.href;
}

// A page the operator pasted as a link: only public addresses, never a machine of the station's network.
function pageUrl(value) {
  const url = rssUrl(value);
  if (!url) return null;
  const host = new URL(url).hostname;
  return !host.includes(".") || /^(?:10|127)\.|^192\.168\.|^172\.(?:1[6-9]|2\d|3[01])\.|^\[/.test(host) ? null : url;
}

const entities = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
function plainText(value) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
      if (code[0] !== "#") return entities[code.toLowerCase()] ?? match;
      const point = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isInteger(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function rssTitles(xml) {
  const titles = [];
  for (const [, block] of xml.matchAll(/<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi)) {
    const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(block)?.[1];
    const text = title ? plainText(title).slice(0, 300) : "";
    if (text && !titles.includes(text)) titles.push(text);
    if (titles.length >= MAX_TITLES) break;
  }
  return titles;
}

function quote(value) {
  const bid = Number.parseFloat(value?.bid), pctChange = Number.parseFloat(value?.pctChange);
  return Number.isFinite(bid) && bid > 0 && Number.isFinite(pctChange) ? { bid, pctChange } : null;
}

const numbers = (value, length) => Array.isArray(value) && value.length >= length && value.slice(0, length).every(Number.isFinite);
function forecast(data) {
  const current = data?.current, daily = data?.daily;
  if (!Number.isFinite(current?.temperature_2m) || !Number.isInteger(current?.weather_code)) throw Error("weather_unavailable");
  const tomorrow = numbers(daily?.temperature_2m_min, 2) && numbers(daily?.temperature_2m_max, 2) && numbers(daily?.weather_code, 2);
  return { current: { temperature_2m: current.temperature_2m, weather_code: current.weather_code },
    daily: tomorrow ? { temperature_2m_min: daily.temperature_2m_min.slice(0, 2), temperature_2m_max: daily.temperature_2m_max.slice(0, 2),
      weather_code: daily.weather_code.slice(0, 2) } : null };
}

// Many public pages are still written in the old Brazilian encoding: read as they declare, never with lost accents.
function decodePage(bytes, type = "") {
  const declared = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(bytes.subarray(0, 4096).toString("latin1"))?.[1];
  try { const text = new TextDecoder(declared || "utf-8", { fatal: !declared || /^utf-?8$/i.test(declared) }).decode(bytes); return text; }
  catch { return new TextDecoder("windows-1252").decode(bytes); }
}
function imageKind(bytes) {
  if (bytes.subarray(0, 4).toString("hex") === "89504e47") return "image/png";
  if (bytes.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (/^GIF8/.test(bytes.subarray(0, 4).toString("latin1"))) return "image/gif";
  return bytes.subarray(4, 8).toString() === "ftyp" && /^avi[fs]/.test(bytes.subarray(8, 12).toString()) ? "image/avif" : null;
}

function createTickerFeed({ fetch = globalThis.fetch, now = Date.now, timeoutMs = 10_000 } = {}) {
  const entries = new Map();

  // Bytes of a public page or photo. A redirect to a machine of the station's network is refused.
  async function bytes(url, limit, accept, wait = timeoutMs) {
    let address = url;
    for (let hop = 0; hop < 6; hop++) {
      const response = await fetch(address, { signal: AbortSignal.timeout(wait), redirect: "manual", headers: { accept, "user-agent": BROWSER, "accept-language": "pt-BR,pt;q=0.9", referer: new URL(address).origin + "/" } });
      const next = response.status >= 300 && response.status < 400 && response.headers.get("location");
      if (next) { address = pageUrl(new URL(next, address).href); if (!address) throw Error("invalid_page_url"); continue; }
      return { content: await body(response, limit), type: response.headers.get("content-type") ?? "" };
    }
    throw Error("too_many_redirects");
  }
  async function download(url, limit = MAX_BYTES) {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "follow",
      headers: { accept: "application/rss+xml, application/atom+xml, application/json, text/xml;q=0.9, */*;q=0.5" } });
    return (await body(response, limit)).toString("utf8");
  }
  async function body(response, limit) {
    if (!response.ok) throw Error(`http_${response.status}`);
    const declared = Number(response.headers.get("content-length"));
    if (declared > limit) throw Error("feed_too_large");
    const reader = response.body?.getReader();
    if (!reader) return Buffer.alloc(0);
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel().catch(() => {}); throw Error("feed_too_large"); }
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  }

  function cached(key, ttl, load) {
    let entry = entries.get(key);
    if (!entry) {
      if (entries.size >= MAX_FEEDS + 1) entries.delete(entries.keys().next().value);
      entry = { value: null, at: 0, retryAt: 0, inflight: null };
      entries.set(key, entry);
    }
    const time = now();
    const fresh = entry.value && time - entry.at < ttl;
    if (fresh || entry.inflight || time < entry.retryAt) {
      return entry.inflight ?? Promise.resolve({ ...(entry.value ?? { ok: false }), stale: !fresh });
    }
    entry.inflight = load().then(value => {
      entry.value = { ...value, ok: true, fetchedAt: now() };
      entry.at = now();
      entry.retryAt = 0;
      return { ...entry.value, stale: false };
    }, error => {
      entry.retryAt = now() + FAILURE_BACKOFF;
      return { ...(entry.value ?? { ok: false }), stale: true, error: String(error?.message || error).slice(0, 120) };
    }).finally(() => { entry.inflight = null; });
    return entry.inflight;
  }

  return {
    quotes: () => cached("quotes", QUOTES_TTL, async () => {
      const data = JSON.parse(await download(QUOTES_URL));
      const usd = quote(data?.USDBRL), eur = quote(data?.EURBRL);
      if (!usd && !eur) throw Error("quotes_unavailable");
      return { usd, eur };
    }),
    weather: location => {
      const lat = Number(location?.lat), lon = Number(location?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) {
        return Promise.resolve({ ok: false, error: "invalid_weather_location" });
      }
      const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
      return cached(`weather:${key}`, WEATHER_TTL, async () => forecast(JSON.parse(await download(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
        "&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=auto&forecast_days=2"))));
    },
    async page(value) {
      const url = pageUrl(value);
      if (!url) return { ok: false, error: "invalid_page_url" };
      try { const page = await bytes(url, PAGE_BYTES, "text/html,application/xhtml+xml,*/*;q=0.8"); return { ok: true, content: decodePage(page.content, page.type) }; }
      catch (error) { return { ok: false, error: String(error?.message || error).slice(0, 120) }; }
    },
    // The photo of a news item, to be kept in the station's database.
    async image(value) {
      const url = pageUrl(value);
      if (!url) return { ok: false, error: "invalid_page_url" };
      try {
        const { content } = await bytes(url, IMAGE_BYTES, "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8", timeoutMs * 3), mime = imageKind(content);
        return mime ? { ok: true, mime, bytes: new Uint8Array(content) } : { ok: false, error: "not_an_image" };
      } catch (error) { return { ok: false, error: String(error?.message || error).slice(0, 120) }; }
    },
    // Free photos by subject (Wikimedia Commons, where Agência Brasil's are too): only licenses that ask for nothing but the credit.
    // A person is looked for by the whole name, in the title of the photo first; then the subject alone.
    async photos(value) {
      const words = typeof value === "string" ? value.replace(/[^\p{L}\p{N} -]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 120) : "";
      if (!words) return { ok: false, error: "invalid_search" };
      const strip = text => plainText(String(text ?? "")).slice(0, 90), found = new Map(), plain = text => String(text ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
      const parts = plain(words).split(" ").filter(part => part.length > 3), several = words.includes(" ");
      try {
        for (const search of several ? [`intitle:"${words}"`, `"${words}"`, words] : [`intitle:${words}`, `${words} Brasil`]) {
          const query = new URLSearchParams({ action: "query", format: "json", generator: "search", gsrsearch: "filetype:bitmap " + search, gsrnamespace: "6", gsrlimit: "30", prop: "imageinfo",
            iiprop: "url|size|mime|extmetadata", iiurlwidth: "1920", iiextmetadatafilter: "LicenseShortName|Artist|Restrictions|ImageDescription|DateTimeOriginal" });
          const data = JSON.parse((await bytes("https://commons.wikimedia.org/w/api.php?" + query, MAX_BYTES * 2, "application/json")).content.toString("utf8"));
          for (const page of Object.values(data?.query?.pages ?? {}).sort((a, b) => a.index - b.index)) {
            const info = page.imageinfo?.[0], license = strip(info?.extmetadata?.LicenseShortName?.value), shape = info?.width / info?.height;
            // "personality" only says that the person has rights over the own image: it is the case of every photo of a public person.
            const limits = strip(info?.extmetadata?.Restrictions?.value).replace(/personality/gi, "").trim();
            if (!info?.thumburl || found.has(info.thumburl) || !["image/jpeg", "image/png"].includes(info.mime) || info.width < 800 || !(shape >= .7 && shape <= 2.6) || !/^(?:cc by \d|cc0|public domain)/i.test(license) || limits) continue;
            if (/\b(?:logo|assinatura|signature|mapa|map|grafico|chart|estatua|statue|caricatur|cartaz|poster|selo|stamp)\b/.test(plain(page.title).replace(/[_.-]/g, " "))) continue;
            const text = plain(`${page.title} ${plainText(String(info.extmetadata?.ImageDescription?.value ?? "")).slice(0, 400)}`), hits = parts.filter(part => text.includes(part)).length;
            // A name found by loose words is another person: more than half of the name must be in the photo's own text.
            if (several && hits * 2 <= parts.length) continue;
            const author = strip(info.extmetadata?.Artist?.value) || "Wikimedia Commons", year = Number(/\b(?:19|20)\d{2}\b/.exec(strip(info.extmetadata?.DateTimeOriginal?.value))?.[0]) || 0;
            found.set(info.thumburl, { url: info.thumburl, credit: /^(?:cc0|public)/i.test(license) ? author : `${author} / ${license}`, rank: (parts.every(part => plain(page.title).includes(part)) ? 4 : 0) + (shape >= 1.2 ? 2 : 0) + (now() / 31_557_600_000 + 1970 - year < 6 ? 1 : 0) });
          }
          if (found.size >= 9) break;
        }
        return { ok: true, photos: [...found.values()].sort((a, b) => b.rank - a.rank).slice(0, 12).map(({ rank, ...photo }) => photo) };
      } catch (error) { return found.size ? { ok: true, photos: [...found.values()].map(({ rank, ...photo }) => photo).slice(0, 12) } : { ok: false, error: String(error?.message || error).slice(0, 120) }; }
    },
    rss: value => {
      const url = rssUrl(value);
      if (!url) return Promise.resolve({ ok: false, error: "invalid_rss_url" });
      return cached(`rss:${url}`, RSS_TTL, async () => {
        const titles = rssTitles(await download(url));
        if (!titles.length) throw Error("Nenhum título encontrado no feed.");
        return { titles };
      });
    },
  };
}

module.exports = { createTickerFeed, decodePage, pageUrl, rssTitles, rssUrl };
