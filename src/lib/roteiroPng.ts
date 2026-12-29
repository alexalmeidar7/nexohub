import { supabase } from "@/integrations/supabase/client";
import { localMediaReference, localStation } from "./localSupabase";

const LIMIT = 20 * 1024 * 1024;
const MAX_PIXELS = 120_000_000;
// The vMix shows 1920 x 1080. A press photo of 4500 px became a PNG larger than the station's store accepts and was lost.
const SCREEN = 1920, STORE = 12 * 1024 * 1024;
const inFlight = new Map<string, Promise<string>>();
const completed = new Map<string, string>();
const keyFor = (url: string, owner: string) => JSON.stringify([owner, url.trim()]);
export const isWebpRoteiroUrl = (url: string) => /\.webp(?:[?#]|$)/i.test(url);
export const isPngRoteiroUrl = (raw: string) => {
  try { const url=new URL(raw.trim());return /^https?:$/.test(url.protocol) && !url.search && !url.hash && /\.png$/i.test(url.pathname) && !url.username && !url.password; } catch { return false; }
};
export const hasPngSignature = (bytes: Uint8Array) => bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
export const isPreparedRoteiroImage = (url: string, owner: string) => !url.trim() || Boolean(localMediaReference(url)) || (isPngRoteiroUrl(url) && completed.get(keyFor(url, owner)) === url.trim());

async function responseBlob(response: Response): Promise<Blob> {
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > LIMIT) throw new Error("Imagem indisponível ou muito grande");
  const reader=response.body.getReader();
  const chunks: BlobPart[]=[];
  let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>LIMIT){await reader.cancel();throw new Error("Imagem muito grande");}
      chunks.push(new Uint8Array(value));
    }
  } finally { reader.releaseLock(); }
  return new Blob(chunks,{type:response.headers.get("content-type")||"application/octet-stream"});
}

// Portable timeout: works even in browsers and jsdom without AbortSignal.timeout.
async function fetchImageBlob(url: string, timeoutMs: number, options: RequestInit = {}): Promise<Blob> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await responseBlob(await fetch(url, { ...options, credentials: "omit", signal: controller.signal }));
  } finally { clearTimeout(timer); }
}

async function drawPng(blob: Blob): Promise<Blob> {
  let bitmap: ImageBitmap | null=null;
  let objectUrl="";
  try {
    let image: CanvasImageSource;
    let width: number, height: number;
    try {
      bitmap=await createImageBitmap(blob); image=bitmap; width=bitmap.width; height=bitmap.height;
    } catch {
      objectUrl=URL.createObjectURL(blob);
      const img=new Image();
      await new Promise<void>((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(new Error("Tempo limite da decodificação")),8000);
        img.onload=()=>{clearTimeout(timeout);resolve();};
        img.onerror=()=>{clearTimeout(timeout);reject(new Error("Imagem inválida"));};
        img.src=objectUrl;
      });
      image=img; width=img.naturalWidth; height=img.naturalHeight;
    }
    if(!width||!height||width*height>MAX_PIXELS)throw new Error("Dimensões de imagem não suportadas");
    let scale=Math.min(1,SCREEN/Math.max(width,height)),png:Blob|null=null;
    for(let attempt=0;attempt<4;attempt++,scale*=.75){
      const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
      const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Conversão PNG indisponível");
      ctx.imageSmoothingQuality="high";ctx.drawImage(image,0,0,canvas.width,canvas.height);
      png=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
      if(png&&png.size<=STORE)break;
    }
    if(!png||png.size>LIMIT||!hasPngSignature(new Uint8Array(await png.slice(0,8).arrayBuffer())))throw new Error("PNG inválido ou muito grande");
    return png;
  } finally { bitmap?.close(); if(objectUrl)URL.revokeObjectURL(objectUrl); }
}

async function downloadAndConvert(url:string):Promise<Blob> {
  // Local mode: the screens do not open other sites, so the program itself brings the photo.
  if(localStation()){
    const answer=await (window.houseMixDesktop?.tickerFeed as unknown as ((kind:string,value:string)=>Promise<{ok:boolean;mime?:string;bytes?:Uint8Array}>)|undefined)?.("image",url);
    if(!answer?.ok||!answer.bytes)throw new Error("Imagem indisponível");
    return drawPng(new Blob([new Uint8Array(answer.bytes) as BlobPart],{type:answer.mime}));
  }
  const routes: (()=>Promise<Blob>)[]=[async()=>fetchImageBlob(url,8000)];
  if(import.meta.env.DEV) routes.push(async()=>fetchImageBlob("/api/roteiro-image?url="+encodeURIComponent(url),12000));
  routes.push(async()=>{
    const {data,error}=await supabase.functions.invoke("roteiro-image",{body:{url}});
    if(error||!(data instanceof Blob)||data.size>LIMIT)throw new Error("Imagem indisponível no servidor");
    return data;
  });
  const failures: string[] = [];
  for(const route of routes){
    try {return await drawPng(await route());} catch(error){failures.push(error instanceof Error ? error.message : String(error));}
  }
  throw new Error("Imagem indisponível: " + failures.join(" | "));
}

async function publishPng(png:Blob,owner:string):Promise<string>{
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await png.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("");
  const path=`${owner}/roteiro-temp/${hash}.png`;
  const bucket=supabase.storage.from("empresa-assets");
  const {error}=await bucket.upload(path,png,{contentType:"image/png",upsert:false});
  const url=bucket.getPublicUrl(path).data.publicUrl;
  if(localStation()){if(error||!localMediaReference(url))throw new Error(error?.message||"Imagem não salva neste computador");return url;}
  if(!isPngRoteiroUrl(url))throw new Error("URL PNG indisponível");
  for(let attempt=0;attempt<2;attempt++){
    try{
      const blob=await fetchImageBlob(url,8000,{cache:"no-store"});
      if(!hasPngSignature(new Uint8Array(await blob.slice(0,8).arrayBuffer())))throw new Error("PNG publicado inválido");
      return url;
    }catch(e){if(attempt===1)throw error||e;await new Promise(resolve=>setTimeout(resolve,500));}
  }
  throw new Error("Não foi possível confirmar o PNG publicado");
}

/** Persist only a verified PNG URL, never a renamed WebP or a machine-specific file URL. */
export function prepareRoteiroImage(raw:string,owner:string,slug:string):Promise<string>{
  const url=raw.trim();
  if(!url)return Promise.resolve("");
  // Local mode: an image already stored by the station; the vMix file gets it as PNG.
  const stored=localMediaReference(url);if(stored)return Promise.resolve(stored);
  if(!/^https?:\/\//i.test(url)||!owner)return Promise.reject(new Error("URL de imagem inválida"));
  const key=keyFor(url,owner);
  const previous=completed.get(key);if(previous)return Promise.resolve(previous);
  const running=inFlight.get(key);if(running)return running;
  const job=(async()=>{
    // Already-PNG URLs still need byte-level validation. Offline HMD may use its existing PNG cache.
    if(isPngRoteiroUrl(url)){
      try{
        const blob=await fetchImageBlob(url,8000);
        if(hasPngSignature(new Uint8Array(await blob.slice(0,8).arrayBuffer()))){await drawPng(blob);return url;}
        return await publishPng(await drawPng(blob),owner);
      }catch{
        const desktop=window.houseMixDesktop;
        if(!navigator.onLine&&desktop?.isDesktop&&slug){
          const cached=await desktop.getCachedImageFileUrl(url,"geral",slug).catch(()=>null);
          if(typeof cached==="string"&&/\.png$/i.test(cached))return url;
        }
      }
    }
    if(!import.meta.env.DEV && /^https:\/\/(?:www\.)?(?:maisgoias\.com\.br|portal6\.com\.br)\//i.test(url)){
      try{
        const {data,error}=await supabase.functions.invoke("roteiro-smart-png",{body:{url,owner,mode:"smart-png"}});
        const expectedPrefix=supabase.storage.from("empresa-assets").getPublicUrl(`${owner}/roteiro-temp/`).data.publicUrl;
        const target=typeof data?.url==="string"?data.url:"";
        if(error||!target.startsWith(expectedPrefix)||!isPngRoteiroUrl(target))throw Error("Conversor servidor indisponível");
        const result=await fetchImageBlob(target,8000,{cache:"no-store"});
        if(!hasPngSignature(new Uint8Array(await result.slice(0,8).arrayBuffer())))throw Error("PNG remoto inválido");
        return target;
      }catch(error){console.warn("[Smart PNG] Servidor indisponível; usando conversão alternativa",error);}
    }
    const png=await downloadAndConvert(url);
    return publishPng(png,owner);
  })().then(result=>{
    completed.set(key,result);completed.set(keyFor(result,owner),result);
    return result;
  }).finally(()=>inFlight.delete(key));
  inFlight.set(key,job);return job;
}
