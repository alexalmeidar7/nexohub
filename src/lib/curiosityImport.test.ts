// @vitest-environment jsdom
import {expect,it} from 'vitest';
import {parseCuriositySheet,importTrackKey,confirmedBatches,retryCuriosity} from './curiosityImport';
it('normaliza acentos, espaços, cabeçalhos e duplicatas',()=>{
 const r=parseCuriositySheet([{ARTISTA:' João ', 'MÚSICA':' Coração',CURIOSIDADE:'Texto'},{Artista:'joao',Musica:'coracao',Curiosidade:'Outro'},{Artista:'x'}]);
 expect(r.items).toHaveLength(1);expect(r.duplicates).toBe(1);expect(r.invalid).toBe(1);expect(importTrackKey('JOÃO','coração')).toBe(importTrackKey('joao','coracao'));
});
it('processa 1564 registros em 32 lotes confirmados',async()=>{let calls=0;const r=await confirmedBatches(Array.from({length:1564},(_,i)=>i),async()=>{calls++},()=>{});expect(r.done).toBe(1564);expect(r.failed).toEqual([]);expect(calls).toBe(32);});
it('repete somente operação que falhou',async()=>{let calls=0;expect(await retryCuriosity(async()=>{if(++calls<3)throw Error('temporario');return 42;},async()=>{})).toBe(42);});
