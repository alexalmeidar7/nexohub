import { blockedWordMatches } from "@/lib/blockedWords";
import { supabase } from "@/integrations/supabase/client";
import { localStation } from "@/lib/localSupabase";

export interface MusicException {
  id: string;
  termo: string;
  capa_url: string | null;
  artista_url: string | null;
  background_url: string | null;
}

type CacheEntry = { list: MusicException[]; ts: number };
const cache = new Map<string, CacheEntry>();
const TTL_MS = 30_000;
const localKey = (id: string) => "nexohub_music_exceptions_" + id;
export const MUSIC_EXCEPTIONS_CHANGED = "music-exceptions-changed";
const pendingKey = (id: string) => localKey(id) + "_pending";
export const normalizeMusicExceptionTerm=(term:string)=>term.normalize("NFC").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g," ");
export function combineMusicExceptionSources(rows:MusicException[],legacy:string|null|undefined,pending:string[]=[]):MusicException[]{
  const merged=new Map<string,MusicException>();
  for(const row of rows){const key=normalizeMusicExceptionTerm(row.termo||"");if(key&&!merged.has(key))merged.set(key,row);}
  for(const raw of [...splitMusicExceptionTerms(legacy||""),...pending]){const termo=normalizeMusicExceptionTerm(raw);if(termo&&!merged.has(termo))merged.set(termo,{id:"pending:"+termo,termo,capa_url:null,artista_url:null,background_url:null});}
  return [...merged.values()];
}

function readList<T>(key: string): T[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function includePendingMusicExceptions(id: string, list: MusicException[]): MusicException[] {
  return combineMusicExceptionSources(list,null,readList<string>(pendingKey(id)));
}
export function splitMusicExceptionTerms(value:string):string[]{return [...new Set(value.split(/[,;\r\n]+/).map(normalizeMusicExceptionTerm).filter(Boolean))];}

export function readCachedMusicExceptions(id: string): MusicException[] {
  return includePendingMusicExceptions(id, readList<MusicException>(localKey(id)));
}

const pendingSync = new Map<string, Promise<void>>();
const writeRevision = new Map<string, number>();
export function formatMusicExceptionTerms(rows: Pick<MusicException,"termo">[]): string {
  return Array.from(new Set(rows.map(row=>normalizeMusicExceptionTerm(row.termo||"")).filter(Boolean))).map(term=>term.toLocaleUpperCase("pt-BR")).join(", ");
}

export function queueMusicExceptionTerms(id: string, terms: string[]) {
  const list = [...new Set([...readList<string>(pendingKey(id)), ...terms].map(normalizeMusicExceptionTerm).filter(Boolean))];
  localStorage.setItem(pendingKey(id), JSON.stringify(list));
  invalidateMusicExceptionsCache(id);
  window.dispatchEvent(new Event(MUSIC_EXCEPTIONS_CHANGED));
}

export function syncQueuedMusicExceptionTerms(id: string): Promise<void> {
  const active = pendingSync.get(id);
  if (active) return active;
  const terms = [...new Set(readList<string>(pendingKey(id)).map(normalizeMusicExceptionTerm).filter(Boolean))];
  if (!terms.length || (!navigator.onLine && !localStation())) return Promise.resolve();
  const sync = (async () => {
    const { error } = await supabase.from("infomusic_excecoes")
      .upsert(terms.map(termo => ({ user_id: id, termo })), { onConflict: "user_id,termo", ignoreDuplicates: true });
    if (error) throw error;
    const confirmation = await supabase.from("infomusic_excecoes").select("*").eq("user_id",id).in("termo",terms);
    if(confirmation.error)throw confirmation.error;
    const confirmed=new Set((confirmation.data||[]).map(row=>String(row.termo).trim().toLowerCase()));
    if(terms.some(term=>!confirmed.has(term)))throw new Error("O banco não confirmou todas as palavras-chave");
    writeRevision.set(id,(writeRevision.get(id)||0)+1);
    const merged=new Map(readCachedMusicExceptions(id).map(row=>[normalizeMusicExceptionTerm(row.termo),row]));
    for(const row of confirmation.data||[])merged.set(normalizeMusicExceptionTerm(row.termo),row);
    storeCachedMusicExceptions(id,[...merged.values()]);
    const remaining = readList<string>(pendingKey(id)).filter(term => !confirmed.has(normalizeMusicExceptionTerm(term)));
    localStorage.setItem(pendingKey(id), JSON.stringify(remaining));
    invalidateMusicExceptionsCache(id);
    window.dispatchEvent(new Event(MUSIC_EXCEPTIONS_CHANGED));
  })().finally(() => pendingSync.delete(id));
  pendingSync.set(id, sync);
  return sync;
}

export function storeCachedMusicExceptions(id: string, list: MusicException[]) {
  try { localStorage.setItem(localKey(id), JSON.stringify(list)); } catch {}
}

export async function fetchAllMusicExceptions(userId:string,retry=true):Promise<MusicException[]> {
  const revision=writeRevision.get(userId)||0;
  const all:MusicException[]=[];
  for(let offset=0;;offset+=500){
    const {data,error}=await supabase.from("infomusic_excecoes").select("*").eq("user_id",userId).order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+499);
    if(error)throw error;
    all.push(...(data||[]));if((data||[]).length<500)break;
  }
  const {data:settings,error:settingsError}=await supabase.from("user_settings").select("infomusic_excecoes").eq("user_id",userId).maybeSingle();
  if(settingsError)throw settingsError;
  if(revision!==(writeRevision.get(userId)||0)){
    if(retry)return fetchAllMusicExceptions(userId,false);
    throw new Error("Bloqueadas alteradas durante a leitura; mantendo cache confirmado");
  }
  return combineMusicExceptionSources(all,settings?.infomusic_excecoes);
}

/**
 * Busca exceções de música (artistas ou títulos) com metadados (capa/fundo).
 */
export async function getMusicExceptions(userId: string | null | undefined): Promise<MusicException[]> {
  if (!userId) return [];
  if (!navigator.onLine) return readCachedMusicExceptions(userId);
  const revision=writeRevision.get(userId)||0;
  const hit = cache.get(userId);
  const now = Date.now();
  if (hit && now - hit.ts < TTL_MS) return includePendingMusicExceptions(userId, hit.list);
  
  try {
    const [{ data, error }, { data: settings }] = await Promise.all([
      fetchAllMusicExceptions(userId).then(data=>({data,error:null})),
      supabase
        .from("user_settings")
        .select("infomusic_excecoes_capa_url, infomusic_excecoes_artista_url")
        .eq("user_id", userId)
        .maybeSingle(),
    ]);

    if (error) throw error;
    // Imagens gerais da lista de exceções (valem para todos os termos sem imagem própria)
    const defaultCapa = (settings as any)?.infomusic_excecoes_capa_url || null;
    const defaultArtista = (settings as any)?.infomusic_excecoes_artista_url || null;

    const list: MusicException[] = (data || []).map((d: any) => ({
      id: d.id,
      termo: d.termo,
      capa_url: d.capa_url || defaultCapa,
      artista_url: d.artista_url || defaultArtista,
      background_url: d.background_url || defaultArtista
    }));


    if(revision!==(writeRevision.get(userId)||0))return readCachedMusicExceptions(userId);
    cache.set(userId, { list, ts: now });
    storeCachedMusicExceptions(userId, list);
    return includePendingMusicExceptions(userId, list);
  } catch {
    return readCachedMusicExceptions(userId);
  }
}


export function matchesMusicException(
  exceptions: (string | MusicException)[],
  artista?: string | null,
  musica?: string | null,
): MusicException | null {
  if (!exceptions || exceptions.length === 0) return null;
  const a = (artista || "").toLowerCase();
  const m = (musica || "").toLowerCase();
  if (!a && !m) return null;

  for (const ex of exceptions) {
    const term = typeof ex === "string" ? ex : ex.termo;
    const ww = term.trim().toLowerCase();
    if (!ww) continue;
    if (blockedWordMatches(ww, a) || blockedWordMatches(ww, m)) {
      return typeof ex === "string" ? { id: "", termo: ex, capa_url: null, artista_url: null, background_url: null } : ex;
    }
  }
  return null;
}

export function filterOutMusicExceptions<T extends { artista?: string | null; musica?: string | null }>(
  exceptions: (string | MusicException)[],
  rows: T[],
): T[] {
  if (!exceptions || exceptions.length === 0) return rows;
  return rows.filter((r) => !matchesMusicException(exceptions, r.artista, r.musica));
}

export function invalidateMusicExceptionsCache(userId?: string | null) {
  if (userId) cache.delete(userId);
  else cache.clear();
}
