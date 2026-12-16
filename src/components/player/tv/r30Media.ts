import {playerSupabase} from "@/integrations/supabase/playerClient";
import {getArtistImageSync,fetchArtistImageCached,fetchArtistImageCandidates,upgradeArtistImageResolution} from "@/lib/artistImageCache";

export const normalized=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/&/g," e ").replace(/[^a-z0-9]+/g," ").trim();
export const cleanTitle=(s:string)=>s.replace(/\s*(?:[([][^)\]]*(?:ao vivo|live|ac[uú]stic[oa]|acoustic|remaster|vers[aã]o|version|feat\.?|part\.?)[^)\]]*[)\]]|\s[-–—]\s*(?:ao vivo|live|ac[uú]stic[oa]|acoustic|remaster(?:ed)?|feat\.?|part\.?).*)\s*$/i,"").trim();
type Lyrics={plainLyrics?:string;syncedLyrics?:string;trackName?:string;artistName?:string};
const text=(r?:Lyrics)=>String(r?.plainLyrics||r?.syncedLyrics||"").replace(/\[\d{2}:\d{2}(?:[.:]\d{2,3})?\]/g,"").trim();
export function matchedLyrics(rows:Lyrics[],title:string,artist:string){
 const names=[artist,artist.split(/\s+feat\.?\s+/i)[0]].map(normalized);
 const valid=rows.filter(r=>r.trackName&&r.artistName&&normalized(cleanTitle(r.trackName))===normalized(cleanTitle(title))&&names.includes(normalized(r.artistName))&&text(r));
 return text(valid.find(r=>normalized(r.trackName!)===normalized(title))||valid[0]);
}
const requests=new Map<string,Promise<string>>();
const lyrics=new Map<string,string>();
export async function lyricsFor(owner:string,title:string,artist:string){
 if(!artist.trim()||!title.trim())return "";
 const key=JSON.stringify([owner,normalized(title),normalized(artist)]);
 const hit=lyrics.get(key)||requests.get(key);
 if(hit)return hit;
 const read=async()=>{
  let result="";
  const control=new AbortController();
  const timer=setTimeout(()=>control.abort(),3500);
  try{
   const params=new URLSearchParams({track_name:cleanTitle(title),artist_name:artist});
   const response=await fetch("https://lrclib.net/api/search?"+params,{signal:control.signal,credentials:"omit",referrerPolicy:"no-referrer"});
   if(response.ok)result=matchedLyrics(await response.json(),title,artist);
  }catch{/* A estação tem uma segunda fonte. */}finally{clearTimeout(timer)}
  if(!result){
   const {data,error}=await playerSupabase.functions.invoke("fetch-lyrics",{body:{title:cleanTitle(title),artist}});
   if(error)throw error;
   result=text(data);
  }
  if(result){
   if(lyrics.size>=80)lyrics.delete(lyrics.keys().next().value!);
   lyrics.set(key,result);
  }
  return result;
 };
 const promise=read().finally(()=>requests.delete(key));
 requests.set(key,promise);
 return promise;
}

const pictures=new Map<string,Promise<string|null>>();
const readyPictures=new Map<string,{url:string|null;at:number}>();
// Global budget: at most two artist lookups and two image decodes at once.
function gate(limit:number){
 let active=0;const waiting:Array<()=>void>=[];
 return async function run<T>(job:()=>Promise<T>):Promise<T>{
  if(active>=limit)await new Promise<void>(resolve=>waiting.push(resolve));else active++;
  try{return await job();}finally{const next=waiting.shift();if(next)next();else active--;}
 };
}
const lookupSlot=gate(2),decodeSlot=gate(2);
export function landscape(w:number,h:number){
 return w>=320&&h>=180&&w/h>=1.3&&w/h<=2.4;
}
export function artistPhoto(name:string,owner="",listener="",strictLandscape=false){
 const artist=normalized(name);
 if(!artist)return Promise.resolve(null);
 const key=[location.pathname.split("/")[1],owner,listener,artist,strictLandscape?"landscape":"any"].join("\u001f");
 const cached=readyPictures.get(key);
 const age=cached?Date.now()-cached.at:-1;
 if(cached&&age>=0&&age<(cached.url?86400000:60000))return Promise.resolve(cached.url);
 const pending=pictures.get(key);
 if(pending)return pending;
 const read=async()=>{
  const duo=/\bhugo (e )?guilherme\b/.test(artist);
  const first=duo?"https://uploads.maisgoias.com.br/2025/04/b308ce97-confira-a-agenda-de-shows-de-hugo-e-guilherme-%E2%80%93.webp.webp":upgradeArtistImageResolution(getArtistImageSync(name)||await fetchArtistImageCached(name));
  const allowed=(url:string)=>{try{const host=new URL(url).hostname;return url.startsWith("https://")&&!url.includes("ANd9GcThft-AoC4Eva5RzWtqB3ak6MUO7L9sExBJvJ89buApnnBYWLbA18XGVRaK")&&!/mzstatic\.com$/i.test(host)&&(!strictLandscape||duo||/(^|\.)(wikimedia\.org|fanart\.tv|dzcdn\.net|deezer\.com)$/i.test(host));}catch{return false}};
  const measure=(url:string)=>decodeSlot(async()=>{const img=new Image();let timer:ReturnType<typeof setTimeout>|undefined;img.src=url;try{await Promise.race([img.decode(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("image timeout")),5000)})]);return {url,w:img.naturalWidth,h:img.naturalHeight};}catch{return null}finally{clearTimeout(timer);img.removeAttribute("src");}});
  if(first&&allowed(first)){const m=await measure(first);if(m&&(landscape(m.w,m.h)||!strictLandscape&&m.w>=640&&m.h>=360&&m.w/m.h>=.75&&m.w/m.h<=2.4))return first;}
  if(!strictLandscape||duo)return null;
  const candidates=Array.from(new Set((await fetchArtistImageCandidates(name)).map(upgradeArtistImageResolution).filter((v):v is string=>!!v))).filter(v=>allowed(v)&&v!==first).slice(0,8);
  const measured=await Promise.all(candidates.map(measure));
  const wide=measured.find(m=>m&&landscape(m.w,m.h));if(wide)return wide.url;
  // TV R24 allows a verified Deezer artist portrait cropped to 16:9, never blurred album covers.
  for(const url of [first,...candidates]){if(!url||!allowed(url)||!/(^|\.)(dzcdn\.net|deezer\.com)$/i.test(new URL(url).hostname))continue;if(!/\/artist\//i.test(url))continue;const m=measured.find(x=>x?.url===url)||await measure(url);if(m&&m.w>=640&&m.h>=480&&m.w/m.h>=.75)return url;}
  return null;
 };
 const promise=lookupSlot(read).then(url=>{
  {
   if(readyPictures.size>=96)readyPictures.delete(readyPictures.keys().next().value!);
   readyPictures.set(key,{url,at:Date.now()});
  }
  return url;
 }).catch(()=>null).finally(()=>pictures.delete(key));
 pictures.set(key,promise);
 return promise;
}
