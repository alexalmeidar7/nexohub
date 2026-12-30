// The station and the master table on Nexo's site: new songs go once, new texts come back, the public Link Bio page is
// published. Every 10 minutes, in one small batch. The song on air never waits for it, and a day offline loses nothing.
import { swapPresenters } from "./presenter-swap.mjs";
import {stationZone} from "./station-zone.mjs";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { validTrack } from "./music-state.mjs";
import { blockRules } from "./music-cleaning.mjs";
import { matchKey } from "./music-match.mjs";
import { isBroken } from "./name-repair.mjs";
import { applyMasterTexts, CURIOSITY_MS, findCuriosity, publishMusicState } from "./music-texts.mjs";
import { channelImages, commercialUuid, prepareChannel, stationSettingsId } from "./commercial-data.mjs";
import { appendCommercialRevision, storeCommercialMedia } from "./commercial-routes.mjs";

export const MASTER_URL = "https://housemix.nexobrasil.net/nexo-master/index.php";
const MEDIA = /^(?:housemix:\/\/desktop)?\/__housemix_program_media\/([a-f0-9]{64})(?:\?.*)?$/;
const sha = value => createHash("sha256").update(value).digest("hex");

export function createMasterSync(db, { url = MASTER_URL, request = fetch, wake = () => {}, onError = () => {} } = {}) {
  async function call(station, route, { body, raw, query = "" } = {}) {
    const response = await request(`${url}?r=${route}${query}`, { method: body || raw ? "POST" : "GET", redirect: "error",
      headers: { "X-Estacao": station.owner, "X-Chave": station.secret, ...(raw ? { "Content-Type": "application/octet-stream" } : body ? { "Content-Type": "application/json" } : {}) },
      body: raw ?? (body ? JSON.stringify(body) : undefined), signal: AbortSignal.timeout(30_000) });
    const value = await response.json().catch(() => null);
    if (!response.ok || !value) throw Object.assign(new Error(`master_${response.status}_${/^[a-z_]{1,40}$/.test(value?.erro ?? "") ? value.erro : "sem_resposta"}`), { status: response.status });
    return value;
  }
  async function pull(station) {
    for (let page = 0; page < 100; page++) {
      const answer = await call(station, "novas", { query: `&desde=${station.cursor}` });
      if (!Array.isArray(answer.linhas) || !Number.isSafeInteger(answer.ate)) throw new Error("master_invalid_answer");
      const live = await db.begin(async tx => {
        await tx`SELECT id FROM tenants WHERE id=${station.id} FOR UPDATE`;
        await applyMasterTexts(tx, station.id, answer.linhas);
        await tx`UPDATE housemix_local_music_master SET cursor=${answer.ate} WHERE tenant_id=${station.id}`;
        const [current] = await tx`SELECT data FROM housemix_local_music_state WHERE tenant_id=${station.id}`;
        const song = current?.data;
        if (!song?.playable) return false;
        const text = await findCuriosity(tx, station.id, song.artista, song.musica);
        if (text === (song.curiosity ?? "")) return false;
        const [device] = await tx`SELECT id FROM local_devices WHERE tenant_id=${station.id} AND status='active' AND device_role='primary_server' ORDER BY created_at,id LIMIT 1`;
        if (!device) return false;
        await publishMusicState(tx, station.id, device.id, { master_text: answer.ate }, { ...song, curiosity: text, curiosity_expires_ms: text ? Date.now() + CURIOSITY_MS : null });
        return true;
      });
      station.cursor = answer.ate;
      if (live) wake(station.id);
      if (!answer.mais) return;
    }
  }
  const songs = tenant => db`SELECT artista,musica,sum(n)::int AS vezes FROM (
      SELECT artista,musica,count(*) AS n FROM housemix_local_music_plays WHERE tenant_id=${tenant} GROUP BY 1,2
      UNION ALL SELECT artista,musica,count(*) FROM housemix_local_music_legacy_plays WHERE tenant_id=${tenant} GROUP BY 1,2) p GROUP BY 1,2`;
  async function push(station, played) {
    const terms = await blockRules(db, station.id);
    const sent = new Map((await db`SELECT match_key,with_text FROM housemix_local_music_sent WHERE tenant_id=${station.id}`).map(row => [row.match_key, row.with_text]));
    const texts = new Map((await db`SELECT match_key,curiosity,from_master FROM housemix_local_music_texts WHERE tenant_id=${station.id}`).map(row => [row.match_key, row]));
    const pending = new Map();
    const add = (artista, musica) => {
      // A name still without its accent never goes to the other stations.
      if (isBroken(artista) || isBroken(musica) || !validTrack(artista, musica, terms)) return;
      const key = matchKey(artista, musica), text = texts.get(key);
      if (!key || key.length > 1100 || pending.has(key)) return;
      const own = text && !text.from_master ? text.curiosity : "";
      if (!sent.has(key) || (own && !sent.get(key))) pending.set(key, { artista, musica, texto: own });
    };
    for (const row of played) add(row.artista, row.musica);
    for (const row of await db`SELECT artist_key,title_key FROM housemix_local_music_curiosities WHERE tenant_id=${station.id}`) add(row.artist_key, row.title_key);
    const rows = [...pending];
    for (let n = 0; n < rows.length; n += 200) {
      const batch = rows.slice(n, n + 200);
      await call(station, "musicas", { body: { linhas: batch.map(([, row]) => row) } });
      await db`INSERT INTO housemix_local_music_sent ${db(batch.map(([key, row]) => ({ tenant_id: station.id, match_key: key, with_text: !!row.texto })), "tenant_id", "match_key", "with_text")}
        ON CONFLICT (tenant_id,match_key) DO UPDATE SET with_text=excluded.with_text OR housemix_local_music_sent.with_text`;
    }
    return rows.length;
  }
  async function counts(station, played) {
    const today = new Date().toISOString().slice(0, 10);
    if (station.counted === today) return;
    const terms = await blockRules(db, station.id), total = new Map();
    for (const row of played) {
      const key = matchKey(row.artista, row.musica);
      if (!key || !validTrack(row.artista, row.musica, terms)) continue;
      const before = total.get(key);
      total.set(key, { artista: row.artista, musica: row.musica, vezes: (before?.vezes ?? 0) + row.vezes });
    }
    const rows = [...total.values()];
    for (let n = 0; n < rows.length; n += 2000) await call(station, "tocadas", { body: { linhas: rows.slice(n, n + 2000) } });
    await db`UPDATE housemix_local_music_master SET counted_on=${today} WHERE tenant_id=${station.id}`;
  }
  // Player channels of the old cloud: each one comes in once. What the station already has, or once deleted, stays as it is.
  const channelsDone = new Set();
  async function channels(station) {
    if (channelsDone.has(station.id)) return;
    const { canais } = await call(station, "meus-canais");
    if (!Array.isArray(canais)) throw new Error("master_invalid_answer");
    if (!canais.length) return;
    const known = await db`SELECT r.id,r.inactive,r.data,EXISTS(SELECT 1 FROM housemix_commercial_revisions v WHERE v.tenant_id=r.tenant_id AND v.domain='channels' AND v.id=r.id
      AND v.request->>'kind'='channels_restore') AS restored FROM housemix_commercial_records r WHERE r.tenant_id=${station.id} AND r.domain='channels'`;
    // A channel the station has without any image (the ones that came with 1.0.123) receives the images, once.
    const missing = canais.filter(row => row && commercialUuid(row.id)).map(row => ({ ...row, have: known.find(have => have.id === row.id) }))
      .filter(row => row.have ? !row.have.inactive && !row.have.restored && channelImages.every(field => !row.have.data[field]) && channelImages.some(field => row[field])
        : !known.some(have => !have.inactive && have.data.url === row.url));
    const site = new URL(url).origin;
    for (const { id, have, ...row } of missing) {
      const files = [];
      for (const field of channelImages) {
        if (!row[field]) { row[field] = ""; continue; }
        if (new URL(row[field]).origin !== site) continue;
        const response = await request(row[field], { redirect: "error", signal: AbortSignal.timeout(30_000) });
        const mime = (response.headers.get("content-type") ?? "").split(";")[0], content = Buffer.from(await response.arrayBuffer());
        if (!response.ok || !/^image\/(png|jpeg|webp)$/.test(mime) || !content.length || content.length > 12_582_912) throw new Error("master_channel_image");
        files.push([sha(content), mime, content]);
        row[field] = "/__housemix_program_media/" + sha(content);
      }
      const data = prepareChannel(have ? { ...have.data, ...Object.fromEntries(channelImages.map(field => [field, row[field]])) } : row);
      if (!data) continue;
      await db.begin(async tx => {
        await tx`SELECT id FROM tenants WHERE id=${station.id} FOR UPDATE`;
        const [device] = await tx`SELECT id FROM local_devices WHERE tenant_id=${station.id} AND status='active' AND device_role='primary_server' ORDER BY created_at,id LIMIT 1`;
        const [now] = await tx`SELECT version FROM housemix_commercial_records WHERE tenant_id=${station.id} AND domain='channels' AND id=${id}`;
        if (!device || (now?.version ?? 0) !== (have ? now?.version : 0)) return;
        for (const file of files) await storeCommercialMedia(tx, station.id, ...file);
        await appendCommercialRevision(tx, { tenant: station.id, domain: "channels", id, version: (now?.version ?? 0) + 1, device: device.id, subject: station.owner,
          operationId: randomUUID(), inactive: false, data, request: { kind: "channels_restore" } });
      });
    }
    channelsDone.add(station.id);
  }
  const clean = station => db`UPDATE housemix_local_music_master SET page_problem=NULL,page_at=coalesce(page_at,now()) WHERE tenant_id=${station.id}`;
  async function pageContent(station, linkBio) {
    if (typeof linkBio?.slug !== "string" || !linkBio.slug) return null;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: await stationZone(db, station.id) });
    const programs = (await swapPresenters(db, station.id, await db`SELECT id,data FROM housemix_local_programs WHERE tenant_id=${station.id} AND data->>'ativo'='true' AND data->>'deleted_at' IS NULL ORDER BY id`))
      .map(({ id, data }) => ({ id, ...Object.fromEntries(["nome", "horario_inicio", "horario_fim", "dias_semana", "variavel", "data_variavel", "ativo", "apresentador_id", "apresentadores_ids", "selo"].map(field => [field, data[field] ?? null])) }));
    const used = new Set(programs.flatMap(row => [...(Array.isArray(row.apresentadores_ids) ? row.apresentadores_ids : []), row.apresentador_id]).filter(Boolean).map(String));
    const people = (await db`SELECT id,data FROM housemix_presenter_catalog WHERE tenant_id=${station.id} ORDER BY id`).filter(row => used.has(String(row.id)))
      .map(({ id, data }) => ({ id, nome: data.nome ?? "", foto: data.foto ?? "" }));
    const sponsors = (await db`SELECT id,data FROM housemix_commercial_records WHERE tenant_id=${station.id} AND domain='clients' AND NOT inactive ORDER BY id`)
      .filter(({ data }) => data.programa_id && data.ativo !== false && data.excluido !== true && data.logo_url && (!data.data_final || String(data.data_final).slice(0, 10) >= today))
      .map(({ id, data }) => ({ id, nome: data.nome ?? "", logo_url: data.logo_url, programa_id: data.programa_id, data_final: data.data_final ?? null }));
    const [company] = await db`SELECT data FROM housemix_commercial_records WHERE tenant_id=${station.id} AND domain='station-profile' AND NOT inactive LIMIT 1`;
    return { slug: linkBio.slug, config: { ...linkBio, user_id: station.owner }, dados: { programas: programs, apresentadores: people, patrocinadores: sponsors,
      empresa: { timezone: company?.data?.timezone ?? null, telefone_participacao: company?.data?.telefone_participacao ?? null } } };
  }
  async function page(station) {
    const [settings] = await db`SELECT version,data FROM housemix_commercial_records WHERE tenant_id=${station.id} AND domain='station-settings' AND id=${stationSettingsId} AND NOT inactive`;
    if (!settings?.data?.link_bio) {
      // The page the station had online: it comes back to the Link Bio screen of this House Mix.
      const { config } = await call(station, "meu-linkbio");
      if (!config || typeof config !== "object") return;
      await db.begin(async tx => {
        await tx`SELECT id FROM tenants WHERE id=${station.id} FOR UPDATE`;
        const [now] = await tx`SELECT version,data FROM housemix_commercial_records WHERE tenant_id=${station.id} AND domain='station-settings' AND id=${stationSettingsId}`;
        const [device] = await tx`SELECT id FROM local_devices WHERE tenant_id=${station.id} AND status='active' AND device_role='primary_server' ORDER BY created_at,id LIMIT 1`;
        if (now?.data?.link_bio || !device) return;
        const { user_id: _owner, id: _id, ...own } = config;
        await appendCommercialRevision(tx, { tenant: station.id, domain: "station-settings", id: stationSettingsId, version: (now?.version ?? 0) + 1, device: device.id,
          subject: "link-bio", operationId: randomUUID(), inactive: false, data: { ...now?.data, link_bio: own }, request: { kind: "link_bio_restore" } });
      });
      return;
    }
    const content = await pageContent(station, settings.data.link_bio);
    if (!content) return;
    const hash = sha(JSON.stringify(content));
    if (hash === station.page) return clean(station);
    // Images of the local database become addresses of the site; each one goes once.
    const images = { ...station.images };
    const walk = async value => {
      if (typeof value === "string") {
        const id = MEDIA.exec(value)?.[1];
        if (!id) return value;
        if (images[id] === undefined) {
          const [file] = await db`SELECT content FROM housemix_station_media WHERE tenant_id=${station.id} AND sha256=${id}`;
          if (!file || file.content.length > 12_582_912) return "";
          try { images[id] = (await call(station, "imagem", { raw: file.content })).url; }
          catch (error) { if (error.status !== 400) throw error; images[id] = ""; }
          await db`UPDATE housemix_local_music_master SET images=${db.json(images)} WHERE tenant_id=${station.id}`;
        }
        return images[id];
      }
      if (Array.isArray(value)) { const list = []; for (const item of value) list.push(await walk(item)); return list; }
      if (value && typeof value === "object") { const next = {}; for (const [key, item] of Object.entries(value)) next[key] = await walk(item); return next; }
      return value;
    };
    await call(station, "linkbio", { body: await walk(content) });
    await db`UPDATE housemix_local_music_master SET page_hash=${hash},page_at=now(),page_problem=NULL WHERE tenant_id=${station.id}`;
  }
  const problem = error => /^master_409_endereco/.test(error?.message) ? "address" : /^master_(?:401|403)/.test(error?.message) ? "station" : /^master_/.test(error?.message ?? "") ? "site" : "offline";
  let running = null;
  async function run() {
    const stations = await db`SELECT t.id,i.source_owner_id AS owner,coalesce(p.data->>'nome',t.display_name) AS name FROM tenants t
      JOIN housemix_music_imports i ON i.tenant_id=t.id
      LEFT JOIN housemix_commercial_records p ON p.tenant_id=t.id AND p.domain='station-profile' AND NOT p.inactive WHERE t.status='active' LIMIT 5`;
    const result = {};
    for (const row of stations) {
      await db`INSERT INTO housemix_local_music_master (tenant_id,secret) VALUES (${row.id},${randomBytes(32).toString("base64url")}) ON CONFLICT DO NOTHING`;
      const [saved] = await db`SELECT secret,cursor::text,counted_on::text AS counted,page_hash AS page,images FROM housemix_local_music_master WHERE tenant_id=${row.id}`;
      const station = { ...row, ...saved, owner: String(row.owner).toLowerCase(), cursor: Number(saved.cursor) };
      let status;
      try {
        status = (await call(station, "estacao", { body: { nome: row.name } })).situacao;
        if (status === "autorizada") {
          const played = await songs(station.id);
          await pull(station);
          await push(station, played);
          await counts(station, played);
          await channels(station);
          await page(station).catch(async error => { await db`UPDATE housemix_local_music_master SET page_problem=${problem(error)} WHERE tenant_id=${station.id}`; throw error; });
        }
      } catch (error) { status = "erro"; onError(error); }
      await db`UPDATE housemix_local_music_master SET status=${String(status).slice(0, 40)},checked_at=now() WHERE tenant_id=${row.id}`;
      result[row.id] = status;
    }
    return result;
  }
  async function open(tenant) {
    const [row] = await db`SELECT t.id,i.source_owner_id AS owner,m.secret,m.page_hash AS page,m.images,m.status,m.page_at,m.page_problem FROM tenants t JOIN housemix_music_imports i ON i.tenant_id=t.id
      JOIN housemix_local_music_master m ON m.tenant_id=t.id WHERE t.id=${tenant}`;
    return row ? { ...row, owner: String(row.owner).toLowerCase() } : null;
  }
  // The Link Bio goes to the site right after it is saved; the round of every 10 minutes stays as the second chance.
  const publishing = new Map();
  async function publish(tenant) {
    if (running) await running.catch(() => {});
    const station = await open(tenant);
    if (station?.status !== "autorizada") { await start(); return state(tenant); }
    try { await page(station); }
    catch (error) { await db`UPDATE housemix_local_music_master SET page_problem=${problem(error)} WHERE tenant_id=${tenant}`; onError(error); }
    return state(tenant);
  }
  async function state(tenant) {
    const station = await open(tenant);
    if (!station) return { state: "waiting", at: null };
    const [settings] = await db`SELECT data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='station-settings' AND id=${stationSettingsId} AND NOT inactive`;
    const content = await pageContent(station, settings?.data?.link_bio);
    if (!content) return { state: "empty", at: station.page_at };
    if (station.status && !["autorizada", "erro"].includes(station.status)) return { state: "problem", reason: "station", at: station.page_at };
    if (sha(JSON.stringify(content)) === station.page) return { state: content.config.published === false ? "draft" : "published", at: station.page_at };
    return { state: station.page_problem ? "problem" : "waiting", reason: station.page_problem ?? undefined, at: station.page_at };
  }
  const start = () => running ??= run().finally(() => { running = null; });
  return { run: start, state, publish: tenant => { if (!publishing.has(tenant)) publishing.set(tenant, publish(tenant).finally(() => publishing.delete(tenant))); return publishing.get(tenant); } };
}
/** One question to Nexo's site in the name of this station (the texts of the news). Null when the station is not there yet. */
export async function askMaster(db, tenant, route, body, { url = MASTER_URL, request = fetch, timeoutMs = 45_000 } = {}) {
  const [row] = await db`SELECT m.secret,i.source_owner_id::text AS owner FROM tenants t JOIN housemix_local_music_master m ON m.tenant_id=t.id
    JOIN housemix_music_imports i ON i.tenant_id=t.id WHERE t.id=${tenant}`;
  if (!row) return null;
  const response = await request(`${url}?r=${route}`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
    headers: { "Content-Type": "application/json", "X-Estacao": row.owner.toLowerCase(), "X-Chave": row.secret }, body: JSON.stringify(body) });
  return { status: response.status, value: await response.json().catch(() => null) };
}
export function startMasterSync(db, options = {}, { first = 45_000, every = 600_000 } = {}) {
  const sync = createMasterSync(db, options), tick = () => { void sync.run().catch(options.onError ?? (() => {})); };
  const start = setTimeout(tick, first), timer = setInterval(tick, every);
  start.unref?.(); timer.unref?.();
  // Something of the station was saved: a few seconds later the page is compared and, only when it changed, sent.
  const later = new Map();
  const touch = (tenant, ms = 2500) => { clearTimeout(later.get(tenant)); const wait = setTimeout(() => { later.delete(tenant); void sync.publish(tenant).catch(options.onError ?? (() => {})); }, ms); wait.unref?.(); later.set(tenant, wait); };
  return { run: sync.run, state: sync.state, publish: sync.publish, touch, stop: () => { clearTimeout(start); clearInterval(timer); for (const wait of later.values()) clearTimeout(wait); later.clear(); } };
}

/** The screen of the Link Bio: is what is saved already in the public page? */
export function registerLinkBioState(app, authenticateDevice, resolveSession, sync) {
  const route = (method, path, work) => app[method](path, authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (!await resolveSession(req)) return res.status(401).json({ error: "invalid_local_session" });
      const master = sync();
      return res.json(master ? await work(master, req.device.tenant_id) : { state: "waiting", at: null });
    } catch { if (!res.headersSent) return res.status(503).json({ error: "link_bio_unavailable" }); }
  });
  route("get", "/v1/programs/linkbio-state", (master, tenant) => master.state(tenant));
  route("post", "/v1/programs/linkbio-publish", (master, tenant) => master.publish(tenant));
}
