import { stationZone } from "@/lib/stationZone";
import type { LocalRecord, LocalTables } from "./localTableClient";

/**
 * Info Music in local mode: the screen keeps its own code; the lists it reads (songs without a text, saved
 * curiosities, blocked songs, last played) are answered by the station's local database.
 */
type Row = Record<string, unknown>;
type Known = { artista: string; musica: string; curiosidade: string; version: number; salva?: string | null };
type Missing = { artista: string; musica: string; ultima?: string | null };
type Blocked = { term: string; active: boolean; version: number; cover: string | null; artist: string | null };
export type LocalMusicCall = (operation: string, value?: unknown) => Promise<unknown>;

export const localMusicCall: LocalMusicCall = (operation, value) => {
  const bridge = window.houseMixDesktop?.localMusic as LocalMusicCall | undefined;
  return bridge ? bridge(operation, value) : Promise.reject(new Error("local_music_disabled"));
};
const label = (value: unknown) => String(value ?? "").normalize("NFC").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
const songId = (artist: unknown, title: unknown) => "song:" + JSON.stringify([label(artist), label(title)]);
const upper = (value: string) => value.toLocaleUpperCase("pt-BR");

export function localMusicTables(call: LocalMusicCall = localMusicCall): LocalTables {
  // The screen asks for the same list several times while it opens: one reading answers all of them.
  const cache = new Map<string, { at: number; value: Promise<unknown[]> }>();
  const debug = (e: unknown) => { console.warn("[InfoMusic] lista local", e instanceof Error ? e.message : e); };
  const all = <T,>(kind: "known" | "missing" | "blocked") => {
    const kept = cache.get(kind);
    if (kept && Date.now() - kept.at < 3000) return kept.value as Promise<T[]>;
    const value = (async () => {
      const rows: T[] = [];
      for (;;) {
        const page = await call("catalog", { kind, offset: rows.length, limit: 100 }) as { rows: T[]; total: number };
        if (!Array.isArray(page?.rows)) throw new Error("invalid_music_page");
        rows.push(...page.rows);
        if (!page.rows.length || rows.length >= page.total) return rows;
      }
    })();
    cache.set(kind, { at: Date.now(), value });
    value.catch(problem => { debug(problem); cache.delete(kind); });
    return value;
  };
  const known = async (): Promise<(Row & { id: string })[]> => (await all<Known>("known")).map(row => ({ id: songId(row.artista, row.musica), artista: upper(row.artista), musica: upper(row.musica),
    curiosidade: row.curiosidade, created_at: row.salva ?? null, expires_at: "" }));
  const missing = async (): Promise<(Row & { id: string })[]> => (await all<Missing>("missing")).map(row => ({ id: songId(row.artista, row.musica), artista: row.artista, musica: row.musica,
    curiosidade: "", created_at: row.ultima ?? null, expires_at: "" }));
  const blocked = (row: Blocked): LocalRecord => ({ id: "term:" + row.term, version: row.version, inactive: !row.active,
    data: { termo: row.term, capa_url: row.cover, artista_url: row.artist, background_url: null } });
  return {
    music_curiosity_catalog: { rows: known, ignoreWrites: true },
    infomusic: { records: {
      list: async () => [...await known(), ...await missing()].map(({ id, ...data }) => ({ id, version: 1, inactive: false, data })),
      save: async ({ current, patch }) => {
        const song = { ...current, ...patch } as { artista?: string; musica?: string; curiosidade?: string };
        const version = (await all<Known>("known")).find(row => songId(row.artista, row.musica) === songId(song.artista, song.musica))?.version ?? 0;
        await call("save-curiosity", { operation_id: crypto.randomUUID(), artista: song.artista, musica: song.musica, curiosidade: String(song.curiosidade ?? ""), expected_version: version });
        cache.clear();
        return { id: songId(song.artista, song.musica), version: 1, inactive: false, data: { created_at: new Date().toISOString(), ...song } };
      },
    } },
    infomusic_excecoes: { records: {
      list: async () => (await all<Blocked>("blocked")).filter(row => row.active).map(blocked),
      save: async ({ id, inactive, current, patch }) => {
        const term = label(patch.termo ?? current.termo ?? id.replace(/^term:/, ""));
        const before = (await all<Blocked>("blocked")).find(row => row.term === term);
        if ((before?.active ?? false) === inactive) await call("save-blocked", { operation_id: crypto.randomUUID(), term, active: !inactive, expected_version: before?.version ?? 0 });
        const images = { ...("capa_url" in patch ? { cover: patch.capa_url || null } : {}), ...("artista_url" in patch ? { artist: patch.artista_url || null } : {}) };
        if (!inactive && Object.keys(images).length) await call("save-blocked-images", { term, ...images });
        cache.clear();
        const after = (await all<Blocked>("blocked")).find(row => row.term === term);
        if (!after) throw new Error("blocked_not_confirmed");
        return { ...blocked(after), id: "term:" + term };
      },
    } },
    musicas_tocadas: { ignoreWrites: true, rows: async () => {
      const value = await call("list").catch(() => null) as { snapshot?: { history?: Row[] }; history?: Row[] } | null;
      return ((value?.snapshot ?? value)?.history ?? []).map(row => {
        const date = new Date(Number(row.start_ms));
        return { id: String(row.id), artista: row.artista, musica: row.musica, created_at: date.toISOString(), playback_start_ms: Number(row.start_ms),
          dia: date.toLocaleDateString("en-CA", { timeZone: stationZone() }), horario: date.toLocaleTimeString("pt-BR", { timeZone: stationZone() }) };
      });
    } },
  };
}
/** Default cover and artist of every blocked song without its own image. */
export async function localBlockedDefaults(call: LocalMusicCall = localMusicCall) {
  const page = await call("catalog", { kind: "blocked", offset: 0, limit: 1 }) as { defaults?: { cover: string | null; artist: string | null } };
  return { cover: page?.defaults?.cover ?? null, artist: page?.defaults?.artist ?? null };
}
