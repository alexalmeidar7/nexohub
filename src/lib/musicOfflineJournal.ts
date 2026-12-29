import { stationZone } from "@/lib/stationZone";
import { supabase } from '@/integrations/supabase/client';
import { validMusic, musicKey } from '@/lib/musicAuthority';

export type OfflinePlay = { start_ms: number; titulo: string; artista: string; capa: string };
const prefix = (owner: string) => `housemix:music-journal:v1:${owner}:`;
const validOwner = (s: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const busy = new Map<string, Promise<void>>();
const attempt = new Map<string, number>();
export const MUSIC_JOURNAL_CHANGED = 'housemix:music-journal-changed';
export function recordOfflinePlay(owner: string, track: {titulo:string;artista:string;capa?:string}, start: number) {
  if (!validOwner(owner) || !Number.isSafeInteger(start) || start <= 0 || !validMusic(track.titulo,track.artista)) return;
  const key = prefix(owner) + start;
  try {
    const old = localStorage.getItem(key);
    if (old) {
      const p = JSON.parse(old) as OfflinePlay;
      if (musicKey(p.artista,p.titulo) !== musicKey(track.artista,track.titulo)) console.warn('[MusicJournal] conflicting start retained');
      return;
    }
    const row: OfflinePlay = {start_ms:start,titulo:track.titulo.trim(),artista:track.artista.trim(),capa:track.capa||''};
    localStorage.setItem(key,JSON.stringify(row));
    window.dispatchEvent(new Event(MUSIC_JOURNAL_CHANGED));
  } catch (e) { console.error('[MusicJournal] Falha ao preservar histórico local',e); }
}
export function readOfflinePlays(owner: string): OfflinePlay[] {
  const result: OfflinePlay[] = [];
  if (!validOwner(owner)) return result;
  try {
    for (let i=0;i<localStorage.length;i++) {
      const key=localStorage.key(i); if (!key?.startsWith(prefix(owner))) continue;
      try { const r=JSON.parse(localStorage.getItem(key)||'null') as OfflinePlay; if(r && Number.isSafeInteger(r.start_ms) && key===prefix(owner)+r.start_ms && typeof r.titulo==='string' && typeof r.artista==='string') result.push(r); } catch { /* retain malformed entry for inspection */ }
    }
  } catch (e) { console.warn('[MusicJournal] leitura local',e); }
  return result.sort((a,b)=>a.start_ms-b.start_ms);
}
// Server acknowledgements are the only reason to remove an entry. A network
// failure or absent migration leaves the journal untouched, even after restart.
export function flushOfflinePlays(owner:string):Promise<void> {
  const existing=busy.get(owner); if(existing) return existing;
  if (!validOwner(owner) || !navigator.onLine || Date.now()-(attempt.get(owner)||0)<60000) return Promise.resolve();
  attempt.set(owner,Date.now());
  const cutoff=Date.now()-30*86400000;
  const rows=readOfflinePlays(owner).filter(r=>r.start_ms>=cutoff && r.start_ms<=Date.now()+60000).slice(0,100);
  if(!rows.length) return Promise.resolve();
  const task=(async()=>{
    const {data,error}=await (supabase.rpc as any)('housemix_replay_music_journal',{p_owner:owner,p_rows:rows});
    if(error) throw error;
    const ack=new Set<number>(Array.isArray(data)?data.filter((n:unknown)=>typeof n==='number'):[]);
    for(const row of rows){if(!ack.has(row.start_ms))continue;const k=prefix(owner)+row.start_ms;if(localStorage.getItem(k)===JSON.stringify(row))localStorage.removeItem(k);}
    window.dispatchEvent(new Event(MUSIC_JOURNAL_CHANGED));
  })().catch(e=>{console.warn('[MusicJournal] Sincronização pendente',e);}).finally(()=>busy.delete(owner));
  busy.set(owner,task);return task;
}

export type JournalHistoryRow = {id:string;artista:string;musica:string;created_at:string;dia:string;horario:string;playback_start_ms?:number|string|null;curiosidade?:string};
const cacheKey=(owner:string)=>`housemix:music-history-cache:v1:${owner}`;
export function readCachedMusicHistory(owner:string):JournalHistoryRow[]{
  if(!validOwner(owner))return [];
  try{const rows=JSON.parse(localStorage.getItem(cacheKey(owner))||'[]');return Array.isArray(rows)?rows.filter(r=>r && typeof r.id==='string' && typeof r.artista==='string' && typeof r.musica==='string' && Number.isFinite(Date.parse(r.created_at))):[];}catch{return [];}
}
export function cacheMusicHistory(owner:string,rows:JournalHistoryRow[]){if(validOwner(owner))try{localStorage.setItem(cacheKey(owner),JSON.stringify(rows.slice(0,50)));}catch(e){console.warn('[MusicJournal] cache',e);}}
export function withLocalMusicHistory(owner:string,remote:JournalHistoryRow[]):JournalHistoryRow[]{
  const local=readOfflinePlays(owner).filter(r=>!remote.some(h=>musicKey(h.artista,h.musica)===musicKey(r.artista,r.titulo)&&Math.abs(Date.parse(h.created_at)-r.start_ms)<=15000)).map(r=>{
    const date=new Date(r.start_ms);
    const dia=new Intl.DateTimeFormat('en-CA',{timeZone: stationZone(),year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
    const horario=new Intl.DateTimeFormat('pt-BR',{timeZone: stationZone(),hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(date);
    return {id:`journal:${r.start_ms}`,artista:r.artista,musica:r.titulo,created_at:date.toISOString(),dia,horario,playback_start_ms:r.start_ms};
  });
  return [...remote,...local].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
}
