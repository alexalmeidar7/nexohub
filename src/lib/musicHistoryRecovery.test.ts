// @vitest-environment jsdom
import {expect,it} from 'vitest';
import {latestValidPlays} from './musicAuthority';
const row=(id:string,musica:string,ms:number,playback_start_ms:number|null=null)=>({id,artista:'Artista',musica,created_at:new Date(ms).toISOString(),playback_start_ms});
it('deduplica registros legados próximos mesmo com outro registro entre eles',()=>{
 const now=Date.UTC(2026,11,6,12);const records=[row('1','A',now),row('2','B',now-30000),row('3','A',now-60000),row('4','A',now-600000)];
 expect(latestValidPlays(records).map(r=>r.id)).toEqual(['1','2','4']);
});
it('preserva execuções distintas com identidade canônica',()=>{
 const now=Date.UTC(2026,11,6,12);const records=[row('1','A',now,now),row('2','A',now-60000,now-60000),row('3','A',now-60000,now-60000)];
 expect(latestValidPlays(records).map(r=>r.id)).toEqual(['1','2']);
});
