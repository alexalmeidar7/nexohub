import { blockedWordMatches } from "@/lib/blockedWords";
/** Pure station-scoped music authority helpers. No database writes here. */
export type PlayedRow = { id: string; artista?: string | null; musica?: string | null; created_at?: string | null; playback_start_ms?: number | string | null };
export const musicLabel = (v: unknown) => String(v ?? '').normalize('NFC').trim().toLocaleLowerCase('pt-BR').replace(/\s+/g,' ');
export const musicKey = (a: unknown, t: unknown) => musicLabel(a)+'::'+musicLabel(t);
export function isCommercialBreak(t: unknown, a: unknown) {
  return [t,a].some(v=>['break','intervalo','commercial break','intervalo comercial'].includes(musicLabel(v)));
}
export function validMusic(t: unknown, a: unknown, terms: Array<string|{termo?:string}> = []) {
  const title=musicLabel(t), artist=musicLabel(a);
  if(!title || !artist || isCommercialBreak(title,artist) || ['sem título','sem titulo','aguardando leitura...','sem reprodução','sem reproducao','standby musical','stopped'].includes(title) || ['desconhecido','standby musical','stopped'].includes(artist)) return false;
  return !terms.some(x=>{const term=musicLabel(typeof x==='string'?x:x.termo);return !!term&&(blockedWordMatches(term,title)||blockedWordMatches(term,artist));});
}
/** Historical rows have no execution ID. Collapse nearby identical consecutive valid rows only.
 * New canonical rows use the actual source start; an explicitly distinct play is never collapsed. */
export function latestValidPlays<T extends PlayedRow>(rows: readonly T[], terms: Array<string|{termo?:string}> = [], limit=50): T[] {
  const out:T[]=[]; const seen=new Set<string>(); const recent=new Map<string,T>(); let previous:T|undefined;
  for(const row of rows){
    if(!validMusic(row.musica,row.artista,terms))continue;
    const key=musicKey(row.artista,row.musica), epoch=Number(row.playback_start_ms||0);
    if(epoch>0){if(seen.has(String(epoch)))continue; seen.add(String(epoch));}
    const last=recent.get(key);
    if(last){
      const lastEpoch=Number(last.playback_start_ms||0);
      const gap=Math.abs(Date.parse(last.created_at||'')-Date.parse(row.created_at||''));
      // Only ambiguous legacy rows, never two distinct canonical starts.
      if((!epoch||!lastEpoch)&&Number.isFinite(gap)&&gap<=90_000)continue;
    }
    if(previous && musicKey(previous.artista,previous.musica)===key){
      const prevEpoch=Number(previous.playback_start_ms||0);
      const delta=Math.abs(Date.parse(previous.created_at||'')-Date.parse(row.created_at||''));
      // Legacy rows around the same song start are display duplicates, not deleted records.
      if((!epoch||!prevEpoch)&&Number.isFinite(delta)&&delta<=300000){previous=row;continue;}
    }
    out.push(row);recent.set(key,row);previous=row;if(out.length>=limit)break;
  }
  return out;
}
export function sourceStartMs(value: unknown): number {
  const n=Number(value);return Number.isFinite(n)&&n>=946684800000&&n<4102444800000?Math.trunc(n):0;
}
export function isStaleMusicPatch(before: Record<string,unknown>, patch: Record<string,unknown>) {
  const oldStart=sourceStartMs(before.music_start_time), newStart=sourceStartMs(patch.music_start_time);
  if(newStart && oldStart && newStart<oldStart)return true;
  if(!newStart||newStart!==oldStart)return false;
  const nextTitle=patch.music_current_title, nextArtist=patch.music_current_artist;
  // A same-start enrichment cannot relabel the current music; a mask is allowed.
  if(nextTitle===undefined&&nextArtist===undefined)return false;
  if(patch.music_current_excecao && !nextTitle && !nextArtist)return false;
  return musicKey(nextArtist??before.music_current_artist,nextTitle??before.music_current_title)!==musicKey(before.music_current_artist,before.music_current_title);
}
