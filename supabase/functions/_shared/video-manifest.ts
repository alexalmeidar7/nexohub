// Only explicit concurrent viewer metadata; never estimate from bitrate, segments or cumulative hits.
export function explicitHlsViewers(body:string):number|null{
 if(!/^\uFEFF?\s*#EXTM3U\b/.test(body)&&!/^\s*#EXTM3U\b/.test(body))return null;
 const matches=[...body.matchAll(/^#EXT-X-VIEWERS:\s*(\d+)\s*$/gm)];if(matches.length!==1)return null;
 const n=Number(matches[0][1]);return Number.isSafeInteger(n)&&n>=0&&n<=1000000?n:null;
}
export function supportedHlsUrl(raw:string):boolean{try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/\.m3u8$/i.test(u.pathname)&&['logicahost.com.br','brasilstream.com.br'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h));}catch{return false}}
export async function discoverHlsViewers(url:string):Promise<number|null>{if(!supportedHlsUrl(url))return null;try{
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(4000),headers:{Accept:'application/vnd.apple.mpegurl,application/x-mpegURL,text/plain'}});if(!r.ok||Number(r.headers.get('content-length')||0)>262144)return null;
 const rd=r.body?.getReader();if(!rd)return null;const d=new TextDecoder();let size=0,body='';try{while(true){const p=await rd.read();if(p.done)break;size+=p.value.byteLength;if(size>262144)return null;body+=d.decode(p.value,{stream:true})}return explicitHlsViewers(body+d.decode())}finally{await rd.cancel().catch(()=>{});rd.releaseLock()}
 }catch{return null}}
