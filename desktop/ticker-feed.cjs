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

function createTickerFeed({ fetch = globalThis.fetch, now = Date.now, timeoutMs = 10_000 } = {}) {
  const entries = new Map();

  async function download(url, limit = MAX_BYTES) {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "follow",
      headers: { accept: "application/rss+xml, application/atom+xml, application/json, text/xml;q=0.9, */*;q=0.5" } });
    if (!response.ok) throw Error(`http_${response.status}`);
    const declared = Number(response.headers.get("content-length"));
    if (declared > limit) throw Error("feed_too_large");
    const reader = response.body?.getReader();
    if (!reader) return "";
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel().catch(() => {}); throw Error("feed_too_large"); }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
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
      try { return { ok: true, content: await download(url, PAGE_BYTES) }; }
      catch (error) { return { ok: false, error: String(error?.message || error).slice(0, 120) }; }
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

module.exports = { createTickerFeed, rssTitles, rssUrl };
