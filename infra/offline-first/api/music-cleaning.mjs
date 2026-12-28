// Cleaning robot. It reads what the station played (name, duration, how often, names of the programmes) and blocks the
// exact song only when it is certain. Everything else waits in "Dúvidas". No internet and no outside service.
import { matchKey } from "./music-match.mjs";
import { repairStation } from "./name-repair.mjs";
import { label, validTrack, wordMatcher } from "./music-state.mjs";

const plain = value => label(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const has = (text, words) => words.find(word => new RegExp(`(?:^|[^a-z])${word}(?:[^a-z]|$)`).test(text));
const SURE = [["vh", "VH"], ["vht", "VHT"], ["vinhetas?", "vinheta"], ["spots?", "spot"], ["prefixo", "prefixo"], ["hora certa", "hora certa"], ["jingles?", "jingle"], ["comercial", "comercial"], ["comerciais", "comerciais"],
  ["testemunhal", "testemunhal"], ["testemunhais", "testemunhais"], ["patrocinio", "patrocínio"], ["institucional", "institucional"], ["chamadas?", "chamada"], ["plastica", "plástica"], ["id radio", "ID"], ["bloco \\d+", "bloco"]];
const MAYBE = [["abertura", "abertura"], ["encerramento", "encerramento"], ["intro", "intro"], ["tema", "tema"], ["trilha", "trilha"], ["bg", "BG"], ["passagem", "passagem"], ["locucao", "locução"], ["programa", "programa"], ["mix", "mix"], ["megamix", "megamix"], ["set", "set"]];
const time = seconds => seconds < 90 ? `${seconds} segundos` : `${Math.round(seconds / 60)} minutos`;

/** song: {artista,musica,seconds,plays,perDay,known}; station: {name,programs[]}. Null = it is a song. */
export function judge(song, station) {
  // A reading of one or two seconds is a fault of the automation, not a duration.
  const title = plain(song.musica), artist = plain(song.artista), both = `${artist} ${title}`, s = song.seconds < 3 ? 0 : song.seconds;
  const short = s > 0 && s <= 75, music = s > 75 && s <= 720, long = s > 720, unknown = !s;
  const name = plain(station.name), own = name.length > 3 && (artist === name || artist.includes(name) || name.includes(artist) && artist.length > 5);
  const program = station.programs.map(value => [value, plain(value)]).find(([, key]) => key.length > 3 && (title === key || artist === key || key.length > 7 && ` ${both} `.includes(` ${key} `)));
  // A song with a text already confirmed by the station is a song.
  if (song.known && !short) return null;
  // Nothing this short is a song: openings, jingles and voice inserts.
  if (s > 0 && s < 20 && !song.known) return { verdict: "bloqueada", reason: `Dura só ${time(s)}` };
  const sure = SURE.find(([word]) => has(both, [word]));
  if (sure) {
    const reason = sure[0].startsWith("bloco") ? "Bloco de programa gravado" : `Tem "${sure[1]}" no nome`;
    if (sure[0].startsWith("bloco")) return { verdict: long || program || own ? "bloqueada" : "duvida", reason: long ? `Programa gravado, com ${time(s)}` : reason };
    const surely = short || own || program || unknown && ["vh", "vht", "vinhetas?", "testemunhal", "testemunhais", "patrocinio"].includes(sure[0]);
    return surely ? { verdict: "bloqueada", reason } : { verdict: "duvida", reason: music ? `${reason}, mas dura como música` : long ? `${reason} e dura ${time(s)}` : reason };
  }
  const maybe = MAYBE.find(([word]) => has(title, [word]));
  if (program) {
    if (long) return { verdict: "bloqueada", reason: `Programa gravado, com ${time(s)}` };
    if (short || maybe || own) return { verdict: "bloqueada", reason: "Nome de um programa da rádio" };
    return { verdict: "duvida", reason: unknown ? "Tem o nome de um programa da rádio" : "Tem o nome de um programa, mas dura como música" };
  }
  if (own) return { verdict: short || long ? "bloqueada" : "duvida", reason: long ? `Programa gravado, com ${time(s)}` : "O artista é a própria rádio" };
  if (s > 0 && s <= 45 && song.perDay >= 8) return { verdict: "bloqueada", reason: `Toca toda hora e dura ${time(s)}` };
  if (short && maybe && ["abertura", "encerramento", "passagem", "locucao"].includes(maybe[0])) return { verdict: "bloqueada", reason: `Tem "${maybe[1]}" no nome e dura ${time(s)}` };
  if (s >= 1500) return { verdict: "duvida", reason: `Dura ${time(s)}` };
  if (long) return { verdict: "duvida", reason: `Dura ${time(s)}` };
  if (maybe && ["abertura", "encerramento", "locucao", "passagem"].includes(maybe[0])) return { verdict: "duvida", reason: `Tem "${maybe[1]}"${music ? ", mas dura como música" : " no nome"}` };
  if (title === "intro" || title === "bg" || title === "trilha" || title === "tema") return { verdict: "duvida", reason: "Nome comum de vinheta" };
  if (s > 0 && s <= 30 && song.plays >= 3) return { verdict: "duvida", reason: `Dura só ${time(s)}` };
  return null;
}
const id = (a, t) => a + "\n" + t;
/** Words of the station plus the exact songs blocked: the same object goes to validTrack everywhere. */
export async function blockRules(db, tenant) {
  const words = (await db`SELECT term FROM housemix_local_music_blocked WHERE tenant_id=${tenant} AND active ORDER BY length(term) DESC,term`).map(row => row.term);
  const songs = new Set((await db`SELECT artist_key,title_key FROM housemix_music_cleaning WHERE tenant_id=${tenant} AND verdict='bloqueada'`).map(row => id(row.artist_key, row.title_key)));
  return { words, songs };
}
async function played(db, tenant) {
  const rows = await db`SELECT artista,musica,duration_seconds AS seconds,start_ms::float8 AS at FROM housemix_local_music_plays WHERE tenant_id=${tenant} AND start_ms>${Date.now() - 120 * 86400000}
    UNION ALL SELECT artista,musica,0,observed_ms::float8 FROM housemix_local_music_legacy_plays WHERE tenant_id=${tenant}`;
  const songs = new Map();
  for (const row of rows) {
    const a = label(row.artista), t = label(row.musica);
    if (!a || !t || a.length > 500 || t.length > 500 || !validTrack(a, t)) continue;
    const song = songs.get(id(a, t)) ?? { a, t, artista: row.artista.trim(), musica: row.musica.trim(), durations: [], days: new Set(), recent: 0, plays: 0 };
    song.plays++; if (row.seconds > 0) { song.durations.push(row.seconds); song.days.add(Math.floor(row.at / 86400000)); song.recent++; }
    songs.set(id(a, t), song);
  }
  return [...songs.values()].map(({ durations, days, recent, ...song }) => ({ ...song, seconds: durations.sort((x, y) => x - y)[Math.floor(durations.length / 2)] ?? 0, perDay: days.size ? recent / days.size : 0 }));
}
/** One pass. The person's decisions stay; the robot's own rows follow what it sees now. */
export async function cleanStation(db, tenant) {
  const [settings] = await db`SELECT enabled FROM housemix_music_cleaning_settings WHERE tenant_id=${tenant}`;
  if (settings?.enabled === false) return { enabled: false, changed: 0 };
  const [station] = await db`SELECT display_name,slug FROM tenants WHERE id=${tenant}`;
  const programs = (await db`SELECT data->>'nome' AS nome FROM housemix_local_programs WHERE tenant_id=${tenant}`).map(row => row.nome ?? "");
  const known = new Set((await db`SELECT artist_key,title_key FROM housemix_local_music_curiosities WHERE tenant_id=${tenant} AND btrim(curiosity)<>''`).map(row => id(row.artist_key, row.title_key)));
  const before = new Map((await db`SELECT artist_key,title_key,verdict,reason,decided FROM housemix_music_cleaning WHERE tenant_id=${tenant}`).map(row => [id(row.artist_key, row.title_key), row]));
  let changed = 0;
  for (const song of await played(db, tenant)) {
    const key = id(song.a, song.t), old = before.get(key);
    if (old?.decided) continue;
    const verdict = judge({ ...song, known: known.has(key) }, { name: station.display_name || station.slug, programs });
    if (!verdict) { if (old) { await db`DELETE FROM housemix_music_cleaning WHERE tenant_id=${tenant} AND artist_key=${song.a} AND title_key=${song.t} AND NOT decided`; changed++; } continue; }
    if (old?.verdict === verdict.verdict && old.reason === verdict.reason) continue;
    await db`INSERT INTO housemix_music_cleaning(tenant_id,artist_key,title_key,artista,musica,verdict,reason) VALUES(${tenant},${song.a},${song.t},${song.artista},${song.musica},${verdict.verdict},${verdict.reason})
      ON CONFLICT(tenant_id,artist_key,title_key) DO UPDATE SET verdict=excluded.verdict,reason=excluded.reason,updated_at=now() WHERE NOT housemix_music_cleaning.decided`;
    changed++;
  }
  await db`INSERT INTO housemix_music_cleaning_settings(tenant_id,scanned_at) VALUES(${tenant},now()) ON CONFLICT(tenant_id) DO UPDATE SET scanned_at=now()`;
  return { enabled: true, changed };
}
export function registerMusicCleaning(route, db, resolveSession, { afterChange = async () => {} } = {}) {
  route("get", "/v1/music/cleaning", async (_req, res, tenant) => {
    const [settings] = await db`SELECT enabled,scanned_at FROM housemix_music_cleaning_settings WHERE tenant_id=${tenant}`;
    const rows = await db`SELECT artist_key,title_key,artista,musica,verdict,reason,cover_url,artist_url FROM housemix_music_cleaning WHERE tenant_id=${tenant} AND verdict<>'liberada' ORDER BY updated_at DESC,artist_key,title_key LIMIT 5000`;
    const terms = await db`SELECT term,version FROM housemix_local_music_blocked WHERE tenant_id=${tenant} AND active ORDER BY term`, songs = terms.length ? await played(db, tenant) : [];
    const words = terms.map(({ term, version }) => { const match = wordMatcher(term), hits = songs.filter(song => match(song.a) || match(song.t)).sort((x, y) => y.plays - x.plays); return { term, version, total: hits.length, songs: hits.slice(0, 6).map(song => ({ artista: song.artista, musica: song.musica })) }; });
    res.json({ enabled: settings?.enabled !== false, scannedAt: settings?.scanned_at ?? null, rows, words });
  });
  route("post", "/v1/music/cleaning", async (req, res, tenant) => {
    const { op, enabled, artist_key: a, title_key: t, songs } = req.body ?? {};
    const account = await resolveSession(req);
    if (!account || !["owner", "admin", "operator"].includes(account.role)) return res.status(403).json({ error: "music_primary_required" });
    if (op === "enabled" && typeof enabled === "boolean") await db`INSERT INTO housemix_music_cleaning_settings(tenant_id,enabled) VALUES(${tenant},${enabled}) ON CONFLICT(tenant_id) DO UPDATE SET enabled=excluded.enabled`;
    else if (["block", "release"].includes(op) && typeof a === "string" && typeof t === "string" && a && t && a.length <= 500 && t.length <= 500) {
      const verdict = op === "block" ? "bloqueada" : "liberada";
      await db`INSERT INTO housemix_music_cleaning(tenant_id,artist_key,title_key,artista,musica,verdict,reason,decided) VALUES(${tenant},${label(a)},${label(t)},${a},${t},${verdict},${op === "block" ? "Bloqueada por você" : ""},true)
        ON CONFLICT(tenant_id,artist_key,title_key) DO UPDATE SET verdict=excluded.verdict,reason=CASE WHEN excluded.verdict='bloqueada' THEN excluded.reason ELSE housemix_music_cleaning.reason END,decided=true,updated_at=now()`;
    } else if (["block", "release"].includes(op) && Array.isArray(songs) && songs.length > 0 && songs.length <= 5000 && songs.every(song => typeof song?.artist_key === "string" && typeof song?.title_key === "string" && song.artist_key && song.title_key && song.artist_key.length <= 500 && song.title_key.length <= 500)) {
      // Several songs at once: all of them or none. Only songs already in this window.
      const verdict = op === "block" ? "bloqueada" : "liberada";
      await db.begin(async tx => { for (const song of songs) await tx`UPDATE housemix_music_cleaning SET verdict=${verdict},decided=true,updated_at=now(),reason=CASE WHEN ${op === "block"} THEN 'Bloqueada por você' ELSE reason END WHERE tenant_id=${tenant} AND artist_key=${label(song.artist_key)} AND title_key=${label(song.title_key)}`; });
    } else if (op !== "scan") return res.status(400).json({ error: "invalid_cleaning_request" });
    if (op === "scan" || op === "enabled" && enabled) await cleanStation(db, tenant);
    await afterChange(tenant, req.device.id);
    return res.json({ ok: true });
  });
}
/** Looks at what was played a little after opening and then every hour. */
export function startMusicCleaning(db, afterChange = async () => {}) {
  let stopped = false, timer, running;
  const pass = async () => {
    for (const { id: tenant } of await db`SELECT id FROM tenants WHERE status='active'`) if (!stopped) {
      // Names that came with the accent already lost are repaired first: the robot and the curiosities read them right.
      const names = await repairStation(db, tenant, { matchKey }).catch(error => { console.warn("House Mix names: " + (error?.code ?? "error")); return { fixed: 0 }; });
      if (names.fixed) console.log(`House Mix names repaired: ${names.fixed}, waiting: ${names.left}`);
      if ((await cleanStation(db, tenant)).changed) await afterChange(tenant, null);
    }
  };
  const loop = delay => { timer = setTimeout(() => { running = pass().catch(error => console.warn("House Mix cleaning: " + (error?.code ?? "error"))).finally(() => { if (!stopped) loop(3_600_000); }); }, delay); timer.unref?.(); };
  loop(60_000);
  return { async stop() { stopped = true; clearTimeout(timer); await running; } };
}
