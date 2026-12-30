import { swapPresenters } from "./presenter-swap.mjs";
import { createServer } from "node:http";
import { stationFolderNames } from "../../../desktop/local-xml-targets.cjs";
import { createTrackArtwork } from "../../../desktop/local-mode-media.cjs";
import { projectLocalCampaigns } from "./public-local-ads.mjs";
import { publicMusicProjection } from "./gateway-music.mjs";
import { localCommercialHash, channelImages } from "./commercial-data.mjs";

/**
 * What the TV app shows, read straight from the station's local database. It is a separate listener, only on
 * 127.0.0.1, so the tunnel never reaches the House Mix API: GET only, no session, no write, no database route.
 * Every record goes out through a list of public fields, and an image is served only while a public record uses it.
 */
const ZONE = "America/Sao_Paulo";
const DAYS = { Sun: "Domingo", Mon: "Segunda", Tue: "Terça", Wed: "Quarta", Thu: "Quinta", Fri: "Sexta", Sat: "Sábado" };
const EXTENSION = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif",
  "audio/mpeg": "mp3", "audio/aac": "aac", "audio/mp4": "m4a", "video/mp4": "mp4" };
const programFields = ["nome","horario_inicio","horario_fim","dias_semana","ativo","selo","estudio","variavel","data_variavel","tipo_programa",
  "capa","thumb","descricao","classificacao_etaria","apresentador_id","apresentadores_ids"];
const channelFields = ["name","url","type","active","numero_canal","catalog_name","is_hd","is_stereo","classificacao_etaria","horario_inicio",
  "horario_fim","descricao","estudio","sort_order",...channelImages];
const companyFields = ["nome","logo","background_url","instagram","facebook","youtube","site","telefone_participacao","timezone"];
const imageFields = new Set(["selo","capa","thumb","foto","logo","background_url","logo_url",...channelImages]);
const MAX_STREAMS = 400;

export function stationClock(now, zone = ZONE) {
  let parts;
  const read = timeZone => new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit",
    year: "numeric", month: "2-digit", day: "2-digit", hourCycle: "h23" }).formatToParts(now);
  try { parts = read(zone || ZONE); } catch { parts = read(ZONE); }
  const get = type => parts.find(part => part.type === type).value;
  return { day: DAYS[get("weekday")], date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}`, second: get("second") };
}
const DAY_ORDER = Object.values(DAYS);
/** The program on air, by the same rule as the original player (a dated program only on its date; it may cross midnight). */
export function programOnAir(programs, clock) {
  const before = DAY_ORDER[(DAY_ORDER.indexOf(clock.day) + 6) % 7], yesterday = new Date(Date.parse(clock.date) - 86_400_000).toISOString().slice(0, 10);
  return programs.find(program => {
    const from = String(program.horario_inicio ?? "").slice(0, 5), to = String(program.horario_fim ?? "").slice(0, 5);
    if (!from || !to) return false;
    const late = to <= from && clock.time < to;
    if (!late && (clock.time < from || (from < to && clock.time >= to))) return false;
    const date = late ? yesterday : clock.date, day = late ? before : clock.day;
    return program.variavel ? program.data_variavel === date : Array.isArray(program.dias_semana) && program.dias_semana.includes(day);
  }) ?? null;
}

export function createTvService(db, { now = Date.now, request = fetch } = {}) {
  const cache = new Map();
  // Same album art and artist photo search of the House Mix; one search per song, whatever the number of TVs.
  const artwork = createTrackArtwork({ cacheImage: async url => url, fetchImpl: request, now, onReady: () => cache.delete("music") });
  // One database read serves every TV: the number of listeners never multiplies the load on the station's computer.
  async function cached(key, ttl, load) {
    const hit = cache.get(key);
    if (hit && (hit.pending || now() - hit.at < ttl)) return hit.value;
    const entry = { at: now(), pending: true };
    entry.value = load().then(value => { entry.pending = false; entry.at = now(); return value; }, error => {
      if (cache.get(key) === entry) { if (hit) cache.set(key, hit); else cache.delete(key); }
      throw error;
    });
    cache.set(key, entry);
    return entry.value;
  }

  const station = () => cached("station", 10_000, async () => {
    const [row] = await db`SELECT t.id,t.slug,t.display_name AS name,i.source_owner_id AS owner,a.plan,a.epoch::text,a.frozen
      FROM tenants t JOIN housemix_station_imports i ON i.tenant_id=t.id LEFT JOIN housemix_local_authority a ON a.tenant_id=t.id
      WHERE t.status='active' ORDER BY t.id LIMIT 1`;
    if (!row || row.frozen) return null;
    const names = stationFolderNames(row.name);
    return { ...row, plan: row.plan ?? "A", epoch: row.epoch ?? "1", slugs: new Set([row.slug, names?.full, names?.candidate].filter(Boolean)) };
  });

  function publicRow(source, fields, reference) {
    return Object.fromEntries(fields.flatMap(field => {
      const value = source?.[field];
      if (value === undefined) return [];
      return [[field, imageFields.has(field) ? reference(value) : value]];
    }));
  }

  /** Everything public of the station, plus the images those records use. */
  const catalog = target => cached("catalog:" + target.slug, 10_000, () => db.begin("isolation level repeatable read read only", async tx => {
    const tenant = target.id;
    const programs = await swapPresenters(tx, tenant, await tx`SELECT id,data FROM housemix_local_programs WHERE tenant_id=${tenant} AND data->>'ativo'='true'
      AND data->>'deleted_at' IS NULL ORDER BY data->>'horario_inicio',id LIMIT 500`);
    const presenters = await tx`SELECT id,data FROM housemix_presenter_catalog WHERE tenant_id=${tenant}
      AND coalesce(data->>'ativo','true')<>'false' ORDER BY id LIMIT 2000`;
    const records = await tx`SELECT domain,id,data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND NOT inactive
      AND domain IN ('channels','station-profile','station-settings','clients') ORDER BY id LIMIT 6000`;
    const today = stationClock(now()).date;
    const campaigns = await tx`SELECT id,data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='campaigns' AND NOT inactive
      AND data->>'active'='true' AND data->>'deleted_at' IS NULL AND data->>'start_date'<=${today} AND data->>'end_date'>=${today} ORDER BY id LIMIT 100`;
    const types = new Map((await tx`SELECT sha256,mime FROM housemix_station_media WHERE tenant_id=${tenant}`).map(row => [row.sha256, row.mime]));
    const media = new Set();
    const base = `/housemix-gateway/v1/stations/${target.slug}`;
    const link = hash => { if (!types.has(hash)) return ""; media.add(hash); return `${hash}.${EXTENSION[types.get(hash)] ?? "bin"}`; };
    // An image is either in the local database or on another public site. The old cloud addresses no longer answer.
    const reference = value => {
      const hash = localCommercialHash(value);
      if (hash) { const file = link(hash); return file && `${base}/media/${file}`; }
      try { const url = new URL(value); return url.protocol === "https:" && !url.username && !/(^|\.)supabase\.co$/i.test(url.hostname) ? value : ""; } catch { return ""; }
    };
    const only = domain => records.filter(row => row.domain === domain);
    const profile = only("station-profile")[0]?.data ?? {};
    return {
      media, zone: profile.timezone || ZONE, settings: only("station-settings")[0]?.data ?? {},
      programs: programs.map(row => ({ ...publicRow(row.data, programFields, reference), id: row.id })),
      presenters: presenters.map(row => ({ ...publicRow(row.data, ["nome","foto","instagram"], reference), id: row.id })),
      channels: only("channels").filter(row => row.data.active !== false && /^https?:\/\//i.test(row.data.url ?? ""))
        .map(row => ({ ...publicRow(row.data, channelFields, reference), active: true, id: row.id, user_id: target.owner }))
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.numero_canal ?? "").localeCompare(String(b.numero_canal ?? ""), "pt-BR")),
      company: { nome: target.name, ...publicRow(profile, companyFields, reference) },
      sponsors: only("clients").filter(row => row.data.programa_id && row.data.ativo !== false && row.data.excluido !== true)
        .map(row => ({ id: row.id, nome: row.data.nome ?? "", logo_url: reference(row.data.logo_url), programa_id: row.data.programa_id }))
        .filter(row => row.logo_url),
      campaigns: projectLocalCampaigns(campaigns, hash => { const file = link(hash); return file && `${base}/campaigns/media/${file}`; }),
    };
  }));

  const music = target => cached("music", 500, async () => {
    const receivedAt = now();
    const [row] = await db`SELECT sequence::text AS cursor,data FROM housemix_local_music_state WHERE tenant_id=${target.id}`;
    let state = null;
    try { state = publicMusicProjection(row?.data); } catch { /* an incomplete track is not published */ }
    const art = state && state.artista !== "BREAK" ? artwork(state.musica, state.artista) : null;
    const musicData = state && { titulo: state.musica, artista: state.artista, capa: art?.cover ?? "", duracao: state.duration_seconds, horario: "" };
    return { slug: target.slug, userId: target.owner, epoch: target.epoch, plan: target.plan, cursor: row?.cursor ?? "0", available: true, musicData,
      musica: musicData?.titulo ?? "", artista: musicData?.artista ?? "", musicStartTime: state?.start_ms ?? null, syncTrackStartTime: state?.start_ms ?? null,
      capa: art?.cover ?? "", ...(art?.artist ? { musicDeezerArtistImg: art.artist } : {}),
      serverReceivedAt: receivedAt };
  });

  const history = target => cached("history", 10_000, async () => {
    const { programs, zone } = await catalog(target);
    const rows = await db`SELECT start_ms::text,artista,musica FROM (
        SELECT start_ms,artista,musica,id FROM housemix_local_music_plays WHERE tenant_id=${target.id}
        UNION ALL SELECT observed_ms,artista,musica,id FROM housemix_local_music_legacy_plays WHERE tenant_id=${target.id}
      ) plays ORDER BY plays.start_ms DESC,id DESC LIMIT 50`;
    return { ok: true, items: rows.map(row => {
      const clock = stationClock(Number(row.start_ms), zone);
      return { musica: row.musica, artista: row.artista, horario: `${clock.time}:${clock.second}`, dia: clock.date, programa: programOnAir(programs, clock)?.nome ?? "" };
    }) };
  });

  const weather = target => cached("weather", 600_000, async () => {
    const { settings } = await catalog(target);
    const json = async url => { const response = await request(url, { signal: AbortSignal.timeout(8000) }); if (!response.ok) throw Error("weather_unavailable"); return response.json(); };
    let lat = settings.weather_lat, lon = settings.weather_lon;
    if ((lat == null || lon == null) && typeof settings.weather_city === "string" && settings.weather_city.trim()) {
      const found = (await json("https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&format=json&name=" + encodeURIComponent(settings.weather_city.trim()))).results?.[0];
      lat = found?.latitude; lon = found?.longitude;
    }
    if (!Number.isFinite(Number(lat ?? NaN)) || !Number.isFinite(Number(lon ?? NaN))) return { ok: false, error: "Cidade da rádio não configurada." };
    const data = await json(`https://api.open-meteo.com/v1/forecast?latitude=${Number(lat)}&longitude=${Number(lon)}` +
      "&current=temperature_2m,relative_humidity_2m,weather_code,apparent_temperature,wind_speed_10m,is_day" +
      "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,weather_code,relative_humidity_2m_max,wind_speed_10m_max" +
      "&timezone=auto&forecast_days=8");
    return { ok: true, data };
  });

  const resources = {
    station: async target => {
      const data = await catalog(target);
      const current = programOnAir(data.programs, stationClock(now(), data.zone));
      const ids = current ? (current.apresentadores_ids?.length ? current.apresentadores_ids : [current.apresentador_id]) : [];
      const presenter = ids.map(id => data.presenters.find(row => row.id === id)).find(Boolean);
      const track = await music(target);
      return { slug: target.slug, userId: target.owner, channels: data.channels, programas: data.programs, apresentadores: data.presenters, prerolls: [],
        empresa: data.company, shopProducts: [], shopActive: false, musicData: track.musicData, musicStartTime: track.musicStartTime,
        syncTrackStartTime: track.syncTrackStartTime, musicDeezerArtistImg: track.musicDeezerArtistImg ?? null, playerColors: null, playerBgConfigs: null,
        currentProgram: current, currentPresenter: presenter ? { id: presenter.id, nome: presenter.nome, foto: presenter.foto } : null };
    },
    music: async target => ({ ...await music(target), serverSentAt: now() }),
    history,
    sponsors: async target => {
      const data = await catalog(target);
      const current = programOnAir(data.programs, stationClock(now(), data.zone));
      return { ok: true, currentProgram: current && { id: current.id, nome: current.nome, horario_inicio: current.horario_inicio, horario_fim: current.horario_fim },
        sponsorLogos: current ? data.sponsors.filter(row => row.programa_id === current.id).map(({ programa_id: _program, ...row }) => row) : [], enquetes: [] };
    },
    weather,
    campaigns: async target => ({ slug: target.slug, userId: target.owner, campaigns: (await catalog(target)).campaigns }),
  };

  const streams = new Map();
  let timer = null, last = "", sentAt = 0;
  async function beat() {
    try {
      const target = await station();
      if (target) {
        const track = await music(target), mark = [track.epoch, track.cursor].join(":");
        // The TV counts 35 s without news as a lost connection.
        if (mark !== last || now() - sentAt >= 15_000) {
          last = mark; sentAt = now();
          for (const [response, slug] of streams) if (response.writableLength > 262_144 || !response.writable) response.destroy();
            else response.write(`data: ${JSON.stringify({ ...track, slug, serverSentAt: now() })}\n\n`);
        }
      }
    } catch { /* the next beat tries again; the TV falls back to reading */ }
    timer = streams.size ? setTimeout(beat, 1000) : null;
  }

  async function serveMedia(target, file, headers, response) {
    const { media } = await catalog(target);
    const hash = /^([a-f0-9]{64})(?:\.[a-z0-9]{2,4})?$/.exec(file)?.[1];
    if (!hash || !media.has(hash)) return response.writeHead(404).end();
    const [row] = await db`SELECT mime,content FROM housemix_station_media WHERE tenant_id=${target.id} AND sha256=${hash}`;
    if (!row) return response.writeHead(404).end();
    const size = row.content.length, common = { "content-type": row.mime, "x-content-type-options": "nosniff", "accept-ranges": "bytes",
      "cache-control": "public, max-age=31536000, immutable" };
    const range = /^bytes=(\d*)-(\d*)$/.exec(headers.range ?? "");
    if (range && (range[1] || range[2])) {
      const from = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const to = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
      if (from > to || from >= size) return response.writeHead(416, { "content-range": `bytes */${size}` }).end();
      return response.writeHead(206, { ...common, "content-range": `bytes ${from}-${to}/${size}`, "content-length": to - from + 1 }).end(row.content.subarray(from, to + 1));
    }
    return response.writeHead(200, { ...common, "content-length": size }).end(row.content);
  }

  async function handle(req, res) {
    const send = (status, data) => res.headersSent ? res.destroy() : res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
      "x-content-type-options": "nosniff" }).end(JSON.stringify(data));
    try {
      if (req.method !== "GET") return send(405, { error: "method_not_allowed" });
      const route = /^\/housemix-gateway\/v1\/stations\/([a-z0-9][a-z0-9-]{1,62})\/([a-z]+)(?:\/(?:media\/)?([a-f0-9]{64}(?:\.[a-z0-9]{2,4})?))?$/.exec((req.url ?? "").split("?", 1)[0]);
      const known = route && await station();
      if (!known?.slugs.has(route[1])) return send(404, { error: "not_found" });
      const target = { ...known, slug: route[1] };
      const [, , resource, file] = route;
      if (file) return resource === "media" || resource === "campaigns" ? await serveMedia(target, file, req.headers, res) : send(404, { error: "not_found" });
      if (resource === "events") {
        if (streams.size >= MAX_STREAMS) return send(503, { error: "stream_limit" });
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" });
        res.on("close", () => streams.delete(res)).on("error", () => streams.delete(res));
        res.write(`data: ${JSON.stringify({ ...await music(target), slug: target.slug, serverSentAt: now() })}\n\n`);
        streams.set(res, target.slug);
        timer ??= setTimeout(beat, 1000);
        return;
      }
      if (!Object.hasOwn(resources, resource)) return send(404, { error: "not_found" });
      return send(200, { ...await resources[resource](target), ...(resource === "station" || resource === "music" || resource === "campaigns" ? { slug: target.slug } : {}) });
    } catch { return send(503, { error: "station_unavailable" }); }
  }
  return { handle, stop: () => { clearTimeout(timer); timer = null; for (const response of streams.keys()) response.destroy(); streams.clear(); } };
}

/** Never stops the House Mix: if the port is taken, only the TV app stays without the station's data. */
export function startTvPublic(db, { port = 8791, onError = () => {}, ...options } = {}) {
  const service = createTvService(db, options);
  const server = createServer({ requestTimeout: 15_000 }, service.handle);
  server.on("error", onError);
  server.listen(port, "127.0.0.1");
  return { server, stop: () => new Promise(resolve => { service.stop(); server.close(resolve); server.closeAllConnections(); }) };
}
