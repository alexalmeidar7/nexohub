// Audience of the station: how many people are listening (audio) and watching (video) right now, read straight from the
// streaming servers by the principal computer every 15 minutes, without the paused cloud. Only a number published by the
// server itself counts: nothing is estimated, and a source that does not answer is said to be without an answer.
const ZONE = "America/Sao_Paulo", MAX = 262_144;
export const QUARTER = 900_000;
// Statistics addresses each station already had in the old settings (src/data/supabase_database_dump.json).
const KNOWN = Object.freeze({
  "d17e65af-e407-466f-9b60-b55c43399513": { audio: [["https://radio.saopaulo01.com.br:10895/status-json.xsl", "icestats.source.listeners"]],
    video: [["https://video.logicahost.com.br/api/WTIxR2EyRlhPWGRpTTA1d1pFZHNNbGxYV25RPSsz", "info/espectadores_conectados"]] },
  "b2f70324-d086-4a5d-a407-cbc4acf98dce": { audio: [["http://suaradio1.dyndns.ws:13551/", ""], ["http://radio.saopaulo01.com.br:8346/", ""]],
    video: [["https://video.logicahost.com.br/api/WVZjMU1GcFlTbWhrUjJ3eVdWZGFkRTFFUlQwPSsz", ""]] },
  "66337743-4e4f-4950-b58f-750b0c76861e": { audio: [["https://8014.brasilstream.com.br/stream", ""]], video: [["https://cult973fm.brasilstream.com.br/hls/cult973fm/index.m3u8", ""]] },
});
const count = value => {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\s*\d+\s*$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000 ? n : null;
};
const address = raw => { try { const url = new URL(String(raw ?? "").trim()); return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url : null; } catch { return null; } };
const mountOf = path => path.replace(/;.*$/, "").replace(/\/+$/, "");
const WORDS = { audio: ["currentlisteners", "listeners", "ouvintes", "connected"], video: ["espectadores_conectados", "viewers", "watching", "espectadores", "connected"] };

/** The number inside an answer of a streaming server: Icecast, Shoutcast 1 and 2, Logicahost and similar, HLS with viewers. */
export function readCount(body, kind, { path = "", mount = null } = {}) {
  const text = String(body ?? "").replace(/^\uFEFF/, "").trim();
  if (text.startsWith("#EXTM3U")) { const found = [...text.matchAll(/^#EXT-X-VIEWERS:\s*(\d+)\s*$/gm)]; return kind === "video" && found.length === 1 ? count(found[0][1]) : null; }
  if (/^[{[]/.test(text)) {
    let data; try { data = JSON.parse(text); } catch { return null; }
    const source = data?.icestats?.source;
    if (data?.icestats) {
      const list = (Array.isArray(source) ? source : source ? [source] : []).filter(item => count(item?.listeners) !== null);
      const same = mount ? list.filter(item => { const url = address(item.listenurl); return url && mountOf(url.pathname) === mount; }) : [];
      return same.length ? count(same[0].listeners) : list.length === 1 ? count(list[0].listeners) : null;
    }
    const steps = path.split(/[./]+/).filter(Boolean), chosen = steps.length ? count(steps.reduce((item, key) => item?.[key], data)) : null;
    if (chosen !== null) return chosen;
    const found = new Map();
    const scan = (item, depth) => { if (item && typeof item === "object" && depth < 8 && found.size < 200) for (const [key, value] of Object.entries(item)) {
      const name = key.toLowerCase(); if (value && typeof value === "object") scan(value, depth + 1); else if (!found.has(name) && count(value) !== null) found.set(name, count(value)); } };
    scan(data, 0);
    for (const word of WORDS[kind]) if (found.has(word)) return found.get(word);
    return null;
  }
  // Shoutcast 1: "listeners,on air,peak,maximum,unique,bitrate,song".
  const line = /^(\d+),([01]),\d+,\d+,\d+,\d+,/.exec(text.replace(/<[^>]*>/g, "").trim());
  if (line) return kind === "audio" && line[2] === "1" ? count(line[1]) : null;
  const last = path.split(/[./]+/).filter(Boolean).at(-1);
  for (const word of [...(last && /^[a-z_][\w-]{0,60}$/i.test(last) ? [last] : []), ...WORDS[kind]]) {
    const found = new RegExp(`<${word}(?:\\s[^>]*)?>\\s*(?:<!\\[CDATA\\[)?\\s*(\\d+)\\s*(?:\\]\\]>)?\\s*</${word}\\s*>`, "i").exec(text);
    if (found) return count(found[1]);
  }
  return null;
}
async function open(url, request) {
  // A stream address answers with the sound itself, without an end: only text is read, and never more than 256 KB.
  const stop = new AbortController(), late = setTimeout(() => stop.abort(), 8000);
  try {
    const answer = await request(url, { signal: stop.signal, headers: { Accept: "application/json, text/xml, text/html, application/vnd.apple.mpegurl", "User-Agent": "Mozilla/5.0 (House Mix)" } });
    const type = (answer.headers.get("content-type") ?? "").toLowerCase();
    if (!answer.ok || /^(?:audio|video)\/(?!.*mpegurl)/.test(type) || type.includes("octet-stream")) { stop.abort(); return null; }
    const chunks = []; let size = 0;
    for await (const chunk of answer.body) { size += chunk.length; if (size > MAX) { stop.abort(); return null; } chunks.push(chunk); }
    return Buffer.concat(chunks.map(chunk => Buffer.from(chunk))).toString("utf8");
  } catch { return null; } finally { clearTimeout(late); }
}
/** One source: the address itself and, for a stream, the statistics pages of its server. null = it did not say. */
export async function countSource({ url: raw, path = "" }, kind, request = fetch) {
  const url = address(raw); if (!url) return null;
  const mount = mountOf(url.pathname), sid = /\/stream\/(\d+)/.exec(url.pathname)?.[1] ?? "1", video = /\.m3u8$/i.test(url.pathname);
  const pages = video ? [url.href] : kind === "video" ? [url.href]
    : [.../status-json\.xsl$|\/stats$|7\.html$/i.test(url.pathname) ? [url.href] : [], ...["/status-json.xsl", `/stats?sid=${sid}&json=1`, `/stats?sid=${sid}`, ...(sid === "1" ? ["/7.html"] : [])].map(page => new URL(page, url).href)];
  for (const page of new Set(pages)) {
    const body = await open(page, request); if (body === null) continue;
    const value = readCount(body, kind, { path, mount: /status-json\.xsl$/i.test(url.pathname) ? null : mount });
    if (value !== null) return value;
  }
  return null;
}
/** The addresses of a station: its channels of the "Módulo player", the one typed in Configurações and the old ones. One per server. */
export function stationSources({ profile = {}, channels = [], owner = "" }) {
  const known = KNOWN[String(owner).toLowerCase()] ?? { audio: [], video: [] }, live = kind => channels.filter(row => row?.active !== false && [kind, kind + "_live"].includes(row?.type)).map(row => ({ url: row.url }));
  const old = kind => known[kind].map(([url, path]) => ({ url, path }));
  // The statistics address comes first: in the same server, it is the one that says the number.
  const only = list => { const seen = new Set(); return list.filter(item => { const url = address(item.url); if (!url || seen.has(url.host)) return false; seen.add(url.host); return true; }).slice(0, 6); };
  const typed = address(profile.video_stream_api_url) ? [{ url: profile.video_stream_api_url, path: "info/espectadores_conectados" }] : old("video");
  return { audio: only([...live("audio"), ...old("audio")]), video: only(typed), playlists: only(live("video")) };
}
const DAYS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
const plain = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** The FM programme on air at that moment, a one-day edition before the weekly one. */
export function programAt(programs, date, zone = ZONE) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date).map(part => [part.type, part.value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`, now = `${parts.hour}:${parts.minute}`, weekday = new Date(today + "T12:00:00Z").getUTCDay();
  const on = (row, day, late) => {
    const start = String(row.horario_inicio ?? "").slice(0, 5), end = String(row.horario_fim ?? "").slice(0, 5), days = (Array.isArray(row.dias_semana) ? row.dias_semana : []).map(item => plain(item).slice(0, 3));
    if (row.ativo === false || row.deleted_at || !start || !end || row.variavel === true && row.data_variavel !== day.date || !days.includes(DAYS[day.weekday].slice(0, 3)) && row.variavel !== true) return false;
    // The minute of the end already belongs to the next programme; an end at 00:00 is midnight.
    return end > start ? !late && now >= start && now < end : late ? now < end : now >= start;
  };
  const before = { date: new Date(Date.parse(today + "T12:00:00Z") - 86_400_000).toISOString().slice(0, 10), weekday: (weekday + 6) % 7 };
  const found = programs.filter(row => on(row, { date: today, weekday }, false) || on(row, before, true));
  const rank = row => (row.variavel === true ? 0 : 2) + (plain(row.estudio).includes("fm") ? 0 : 1);
  return found.sort((a, b) => rank(a) - rank(b))[0]?.nome?.trim() || "Programação musical";
}

export function createAudience(db, { request = fetch, now = Date.now, freshMs = 20_000 } = {}) {
  const last = new Map(), reading = new Map();
  async function read(tenant) {
    const [station] = await db`SELECT source_owner_id AS owner FROM housemix_station_imports WHERE tenant_id=${tenant}`;
    const records = await db`SELECT domain,data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain IN ('channels','station-profile') AND NOT inactive`;
    const programs = await db`SELECT data FROM housemix_local_programs WHERE tenant_id=${tenant}`;
    const profile = records.find(row => row.domain === "station-profile")?.data ?? {}, sources = stationSources({ profile, owner: station?.owner, channels: records.filter(row => row.domain === "channels").map(row => row.data) });
    const total = async kind => {
      const values = await Promise.all(sources[kind].map(source => countSource(source, kind, request))), ok = values.filter(value => value !== null);
      return { value: ok.length ? ok.reduce((sum, value) => sum + value, 0) : null, sources: values.length, answered: ok.length };
    };
    const [audio, counter] = await Promise.all([total("audio"), total("video")]), at = now();
    // The playlist of the channel is only asked when the counter did not say: it is the same public.
    let video = counter;
    if (video.value === null && sources.playlists.length) { sources.video = sources.playlists; const other = await total("video"); video = { ...other, sources: counter.sources + other.sources }; }
    let zone = ZONE; try { new Intl.DateTimeFormat("en", { timeZone: profile.timezone || ZONE }); zone = profile.timezone || ZONE; } catch { /* the zone of Goiânia */ }
    const value = { at: new Date(at).toISOString(), program: programAt(programs.map(row => row.data), new Date(at), zone), audio: audio.value, video: video.value, sources: { audio: { found: audio.sources, answered: audio.answered }, video: { found: video.sources, answered: video.answered } } };
    last.set(tenant, { at, value }); return value;
  }
  const live = tenant => {
    const known = last.get(tenant); if (known && now() - known.at < freshMs) return Promise.resolve(known.value);
    if (!reading.has(tenant)) reading.set(tenant, read(tenant).finally(() => reading.delete(tenant)));
    return reading.get(tenant);
  };
  /** One sample for each quarter of hour, even when the program is opened again in the middle of it. */
  async function collect(tenant) {
    const slot = new Date(Math.floor(now() / QUARTER) * QUARTER);
    if ((await db`SELECT 1 FROM housemix_audience_samples WHERE tenant_id=${tenant} AND slot=${slot}`).length) return null;
    const value = await live(tenant); if (value.audio === null && value.video === null) return null;
    await db`INSERT INTO housemix_audience_samples(tenant_id,slot,collected_at,program,audio,video) VALUES(${tenant},${slot},${value.at},${value.program},${value.audio},${value.video}) ON CONFLICT DO NOTHING`;
    return value;
  }
  function start(onError = () => {}) {
    let stopped = false, timer, running;
    const pass = async () => { for (const { id } of await db`SELECT id FROM tenants WHERE status='active'`) if (!stopped) await collect(id); };
    const loop = delay => { timer = setTimeout(() => { running = pass().catch(onError).finally(() => { if (!stopped) loop(60_000); }); }, delay); timer.unref?.(); };
    loop(45_000);
    return { async stop() { stopped = true; clearTimeout(timer); await running; } };
  }
  return { live, collect, start };
}
export function registerAudience(app, db, authenticateDevice, resolveSession, audience) {
  const route = (path, handler) => app.get(path, authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try { return await resolveSession(req) ? await handler(req, res, req.device.tenant_id) : res.status(401).json({ error: "invalid_local_session" }); }
    catch { return res.status(503).json({ error: "audience_unavailable" }); }
  });
  route("/v1/programs/audience/live", async (_req, res, tenant) => res.json(await audience.live(tenant)));
  route("/v1/programs/audience", async (req, res, tenant) => {
    const from = Date.parse(req.query.from), to = Date.parse(req.query.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || to - from > 400 * 86_400_000) return res.status(400).json({ error: "invalid_audience_period" });
    // Long periods get the peak of each programme of each day; up to a month, every sample too.
    const samples = to - from > 32 * 86_400_000 ? [] : await db`SELECT collected_at AS coletado_em,program AS programa,audio,video FROM housemix_audience_samples WHERE tenant_id=${tenant} AND collected_at BETWEEN ${new Date(from)} AND ${new Date(to)} ORDER BY collected_at DESC`;
    const peaks = await db`SELECT min(collected_at) AS created_at,program AS programa,max(audio) AS audio,max(video) AS video FROM housemix_audience_samples WHERE tenant_id=${tenant} AND collected_at BETWEEN ${new Date(from)} AND ${new Date(to)}
      GROUP BY program,(collected_at AT TIME ZONE ${ZONE})::date ORDER BY 1 DESC LIMIT 12000`;
    return res.json({ samples, peaks });
  });
}
