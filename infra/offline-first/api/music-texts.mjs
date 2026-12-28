// One curiosity for every way of writing a song. The exact text of the station comes first; the shared texts
// (from the master table, or saved here) answer for the other spellings, and a live version uses the original's.
import { label, validTrack, wordMatcher } from "./music-state.mjs";
import { blockRules } from "./music-cleaning.mjs";
import { baseKey, matchKey } from "./music-match.mjs";

// The curiosity stays for the whole song: the next song replaces it.
export const CURIOSITY_MS = 12 * 60 * 60 * 1000;
export async function rememberText(tx, tenant, artist, title, curiosity, fromMaster = false) {
  const key = matchKey(artist, title);
  if (key) await tx`INSERT INTO housemix_local_music_texts (tenant_id,match_key,curiosity,from_master) VALUES (${tenant},${key},${curiosity},${fromMaster})
    ON CONFLICT (tenant_id,match_key) DO UPDATE SET curiosity=excluded.curiosity,from_master=excluded.from_master`;
}
export async function findCuriosity(tx, tenant, artist, title) {
  const a = label(artist), t = label(title);
  if (!a || !t) return "";
  const [exact] = await tx`SELECT curiosity FROM housemix_local_music_curiosities WHERE tenant_id=${tenant} AND artist_key=${a} AND title_key=${t}`;
  if (exact) return exact.curiosity;
  const key = matchKey(artist, title);
  if (!key) return "";
  const rows = await tx`SELECT match_key,curiosity FROM housemix_local_music_texts WHERE tenant_id=${tenant} AND match_key IN (${key},${baseKey(key)})`;
  return (rows.find(row => row.match_key === key) ?? rows[0])?.curiosity ?? "";
}
// Texts saved by earlier versions, once.
export async function fillTexts(db) {
  for (const { id: tenant } of await db`SELECT id FROM tenants t WHERE status='active' AND NOT EXISTS (SELECT 1 FROM housemix_local_music_texts x WHERE x.tenant_id=t.id)`) {
    const texts = new Map();
    for (const row of await db`SELECT artist_key,title_key,curiosity FROM housemix_local_music_curiosities WHERE tenant_id=${tenant} ORDER BY artist_key,title_key`) {
      const key = matchKey(row.artist_key, row.title_key);
      if (key && key.length <= 1100 && !texts.has(key)) texts.set(key, { tenant_id: tenant, match_key: key, curiosity: row.curiosity });
    }
    const rows = [...texts.values()];
    for (let n = 0; n < rows.length; n += 500) await db`INSERT INTO housemix_local_music_texts ${db(rows.slice(n, n + 500), "tenant_id", "match_key", "curiosity")} ON CONFLICT DO NOTHING`;
  }
}
export const textKeys = async (db, tenant) => new Set((await db`SELECT match_key FROM housemix_local_music_texts WHERE tenant_id=${tenant}`).map(row => row.match_key));
/** Publishes a change of the song on air (same song, new text or new blocked images) to every computer. */
export async function publishMusicState(tx, tenant, device, request, state) {
  const [current] = await tx`SELECT sequence::text FROM housemix_local_music_state WHERE tenant_id=${tenant} FOR UPDATE`;
  const sequence = (BigInt(current.sequence) + 1n).toString();
  await tx`INSERT INTO housemix_local_music_events (tenant_id,sequence,device_id,operation_id,request,data)
    VALUES (${tenant},${sequence},${device},gen_random_uuid(),${tx.json(request)},${tx.json({ state, play: null })})`;
  await tx`UPDATE housemix_local_music_state SET sequence=${sequence},data=${tx.json(state)} WHERE tenant_id=${tenant}`;
}
/** The song on air was blocked by the cleaning robot or in its window: its name leaves the screens now. */
export async function hideBlockedOnAir(db, tenant, device) {
  return db.begin(async tx => {
    const [current] = await tx`SELECT data FROM housemix_local_music_state WHERE tenant_id=${tenant} FOR UPDATE`;
    if (!current?.data?.playable || validTrack(current.data.artista, current.data.musica, await blockRules(tx, tenant))) return false;
    const [primary] = device ? [{ id: device }] : await tx`SELECT id FROM local_devices WHERE tenant_id=${tenant} AND status='active' AND device_role='primary_server' ORDER BY created_at,id LIMIT 1`;
    if (!primary) return false;
    const images = await blockedImages(tx, tenant, current.data.artista, current.data.musica);
    await publishMusicState(tx, tenant, primary.id, { blocked_cleaning: true }, { ...current.data, playable: false, artista: "", musica: "", cover: "", duration_seconds: 0, curiosity: "", curiosity_expires_ms: null,
      ...(images && (images.cover || images.artist) ? { blocked_images: { cover: images.cover, artist: images.artist } } : {}) });
    return true;
  });
}
/** Images of a blocked song: its own first, otherwise the station's default, cover and artist independently. */
export async function blockedImages(tx, tenant, artist, title) {
  const a = label(artist), t = label(title);
  const rule = (await tx`SELECT term,cover_url,artist_url FROM housemix_local_music_blocked WHERE tenant_id=${tenant} AND active ORDER BY length(term) DESC,term`)
    .find(row => { const match = wordMatcher(row.term); return match(a) || match(t); }) ??
    (await tx`SELECT NULL AS term,cover_url,artist_url FROM housemix_music_cleaning WHERE tenant_id=${tenant} AND artist_key=${a} AND title_key=${t} AND verdict='bloqueada'`)[0] ?? null;
  if (!rule) return null;
  const [defaults] = await tx`SELECT default_cover,default_artist FROM housemix_local_music_master WHERE tenant_id=${tenant}`;
  return { term: rule.term, cover: rule.cover_url || defaults?.default_cover || "", artist: rule.artist_url || defaults?.default_artist || "" };
}
/** Lines from the master table: kept here, and given to every spelling this station plays. */
export async function applyMasterTexts(tx, tenant, lines) {
  const changed = new Map();
  for (const line of lines) {
    const key = typeof line?.chave === "string" && line.chave.includes("|") && line.chave.length <= 1100 ? line.chave : "";
    const text = typeof line?.texto === "string" ? line.texto.trim().slice(0, 16000) : "";
    if (!key) continue;
    changed.set(key, text);
    if (text) await tx`INSERT INTO housemix_local_music_texts (tenant_id,match_key,curiosity,from_master) VALUES (${tenant},${key},${text},true)
      ON CONFLICT (tenant_id,match_key) DO UPDATE SET curiosity=excluded.curiosity,from_master=true`;
    else await tx`DELETE FROM housemix_local_music_texts WHERE tenant_id=${tenant} AND match_key=${key}`;
  }
  if (!changed.size) return 0;
  const seen = new Set(), terms = await blockRules(tx, tenant);
  let songs = 0;
  for (const row of await tx`SELECT artista,musica FROM housemix_local_music_plays WHERE tenant_id=${tenant}
      UNION SELECT artista,musica FROM housemix_local_music_legacy_plays WHERE tenant_id=${tenant}
      UNION SELECT artist_key,title_key FROM housemix_local_music_curiosities WHERE tenant_id=${tenant}`) {
    const a = label(row.artista), t = label(row.musica), id = a + "\n" + t;
    if (seen.has(id) || a.length > 500 || t.length > 500) continue;
    seen.add(id);
    const key = matchKey(row.artista, row.musica);
    if (!changed.has(key) || !validTrack(row.artista, row.musica, terms)) continue;
    const text = changed.get(key);
    if (text) await tx`INSERT INTO housemix_local_music_curiosities (tenant_id,artist_key,title_key,curiosity,version) VALUES (${tenant},${a},${t},${text},1)
      ON CONFLICT (tenant_id,artist_key,title_key) DO UPDATE SET curiosity=excluded.curiosity,version=housemix_local_music_curiosities.version+1
      WHERE housemix_local_music_curiosities.curiosity<>excluded.curiosity`;
    else await tx`DELETE FROM housemix_local_music_curiosities WHERE tenant_id=${tenant} AND artist_key=${a} AND title_key=${t}`;
    songs++;
  }
  return songs;
}
