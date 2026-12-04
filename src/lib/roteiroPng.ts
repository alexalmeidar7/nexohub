// HOUSEMIX_PENDING_20261204
import { supabase } from "@/integrations/supabase/client";

const inFlight = new Map<string, Promise<string>>();
const completed = new Map<string, string>();
export const isWebpRoteiroUrl = (url: string) => /\.webp(?:[?#]|$)/i.test(url);

/** The desktop cache already downloads and converts images into real PNGs.
 * Keep the original remote URL in shared roteiro data; the local XML resolver
 * uses the cached PNG path. In the browser, publish a real PNG to existing storage.
 */
export function prepareRoteiroImage(url: string, owner: string, slug: string): Promise<string> {
  if (!/^https?:\/\//i.test(url) || !owner) return Promise.resolve(url);
  const key = `${owner}:${url}`;
  const previous = completed.get(key);
  if (previous) return Promise.resolve(previous);
  const running = inFlight.get(key);
  if (running) return running;
  const job = (async () => {
    const desktop = window.houseMixDesktop;
    if (desktop?.isDesktop) {
      if (!slug) throw new Error("Emissora não identificada");
      const file = await desktop.cacheImageFileUrl(url, "geral", slug);
      if (!file) throw new Error("Imagem não disponível no cache PNG local");
      return url;
    }
    let response: Response;
    const remoteImage=async()=>{const {data,error}=await supabase.functions.invoke("roteiro-image",{body:{url}});if(error||!(data instanceof Blob))throw new Error("Imagem indisponivel para conversao no servidor");return new Response(data,{headers:{"Content-Type":data.type}});};
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(8000), credentials: "omit" });
      if (!response.ok) throw new Error("Imagem indisponível");
    } catch (originalError) {
      // Local development proxy, restricted to the explicitly allowed news domain.
      if(import.meta.env.DEV){
        try{response=await fetch("/api/roteiro-image?url="+encodeURIComponent(url),{signal:AbortSignal.timeout(12000),credentials:"omit"});if(!response.ok)response=await remoteImage();}catch{response=await remoteImage();}
      }else{response=await remoteImage();}
    }
    if (!response.ok) throw new Error("Servidor de imagem indisponível");
    const size = Number(response.headers.get("content-length"));
    if (size > 20 * 1024 * 1024) throw new Error("Imagem muito grande");
    const blob = await response.blob();
    if (blob.size > 20 * 1024 * 1024) throw new Error("Imagem muito grande");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const webp = bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0,4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8,12)) === "WEBP";
    if (!webp && blob.type !== "image/webp" && !isWebpRoteiroUrl(url)) return url;
    const bitmap = await createImageBitmap(blob);
    try {
      if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40_000_000) throw new Error("Dimensões de imagem não suportadas");
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Conversão PNG indisponível");
      ctx.drawImage(bitmap, 0, 0);
      const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
      if (!png || png.type !== "image/png" || png.size > 20 * 1024 * 1024) throw new Error("PNG não disponível ou muito grande");
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await png.arrayBuffer())), b => b.toString(16).padStart(2, "0")).join("");
      const path = `apoio/${owner}/${hash}.png`;
      const bucket = supabase.storage.from("empresa-assets");
      const { error } = await bucket.upload(path, png, { contentType: "image/png", upsert: false });
      const publicUrl = bucket.getPublicUrl(path).data.publicUrl;
      if (error) {
        // Identical content may already exist. Never overwrite another asset.
        const existing = await fetch(publicUrl, { signal: AbortSignal.timeout(5000), credentials: "omit" });
        if (!existing.ok) throw error;
        const signature = new Uint8Array(await (await existing.blob()).slice(0,8).arrayBuffer());
        if (signature.join(",") !== "137,80,78,71,13,10,26,10") throw error;
      }
      return publicUrl;
    } finally { bitmap.close(); }
  })().then(result => {
    if (completed.size >= 128) completed.delete(completed.keys().next().value!);
    completed.set(key, result);
    return result;
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, job);
  return job;
}
