const pngCache = new Map<string, string>();
const pendingPngs = new Map<string, Promise<string>>();
const MAX_CACHED_PNGS = 2048;

/** Materializes any remote image as a real PNG object in the public XML bucket. */
export async function ensureVmixPngUrl(
  supabase: any,
  source: string | null | undefined,
  folder: string,
): Promise<string> {
  const original = String(source || "").trim();
  if (!original) return "";
  if (/\.png(?:$|[?#])/i.test(original)) return original;
  if (!/^https?:\/\//i.test(original)) return "";

  const cacheKey = `${folder}:${original}`;
  const cached = pngCache.get(cacheKey);
  if (cached) return cached;
  const pending = pendingPngs.get(cacheKey);
  if (pending) return pending;

  const job = materializePng(supabase, original, folder);
  pendingPngs.set(cacheKey, job);
  try {
    const url = await job;
    if (url) {
      if (pngCache.size >= MAX_CACHED_PNGS) {
        const oldest = pngCache.keys().next();
        if (!oldest.done) pngCache.delete(oldest.value);
      }
      pngCache.set(cacheKey, url);
    }
    return url;
  } finally {
    pendingPngs.delete(cacheKey);
  }
}

async function materializePng(supabase: any, original: string, folder: string): Promise<string> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(original));
    const hash = Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 32);
    const path = `${folder.replace(/^\/+|\/+$/g, "")}/${hash}.png`;
    const { data: publicData } = supabase.storage.from("xml-files").getPublicUrl(path);
    const publicUrl = publicData?.publicUrl || "";
    if (!publicUrl) return "";

    const { data: existing, error: listError } = await supabase.storage.from("xml-files").list(folder, { search: `${hash}.png`, limit: 1 });
    if (listError) throw listError;
    if (!existing?.some((file: { name: string }) => file.name === `${hash}.png`)) {
      const convertUrl = `https://wsrv.nl/?url=${encodeURIComponent(original)}&output=png&w=1920&h=1920`;
      const response = await fetch(convertUrl, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error(`PNG conversion HTTP ${response.status}`);
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.toLowerCase().includes("image/png")) throw new Error("Conversor não retornou image/png");
      const bytes = new Uint8Array(await response.arrayBuffer());
      const { error } = await supabase.storage.from("xml-files").upload(path, bytes, {
        upsert: false,
        contentType: "image/png",
        cacheControl: "31536000",
      });
      if (error && error.statusCode !== "409" && error.statusCode !== 409) throw error;
    }
    return publicUrl;
  } catch (error) {
    console.error("[ensureVmixPngUrl] conversão falhou:", error);
    return "";
  }
}
