/** Direct CDN artwork that the Desktop can decode locally without the large PNG. */
export function preferredDesktopArtwork(value: string): string {
  if (typeof value !== "string" || value.length > 512) return "";
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.port || url.username || url.password || url.search || url.hash) return "";
    // Explicitly sized provider images. Keep custom artwork and the public PNG
    // path intact when the original dimensions or delivery are uncertain.
    const apple = url.hostname.endsWith(".mzstatic.com") &&
      /\/(?:[1-9]\d{1,2}|1[0-8]\d{2})x(?:[1-9]\d{1,2}|1[0-8]\d{2})bb\.(?:jpe?g|webp)$/i.test(url.pathname);
    const deezer = url.hostname.endsWith(".dzcdn.net") &&
      /\/(?:[1-9]\d{1,2}|1[0-8]\d{2})x(?:[1-9]\d{1,2}|1[0-8]\d{2})-[\w-]+\.(?:jpe?g|webp)$/i.test(url.pathname);
    return apple || deezer ? url.href : "";
  } catch {
    return "";
  }
}

/** Per-isolate cache for public artist art. Failed lookups remain retryable. */
export function createArtistArtworkLookup(
  lookup: (artist: string) => Promise<string>,
  now = Date.now,
) {
  const cache = new Map<string, { value: string; expires: number }>();
  const pending = new Map<string, Promise<string>>();
  return (artist: string): Promise<string> => {
    const key = artist.trim().toLowerCase();
    if (!key) return Promise.resolve("");
    const existing = cache.get(key);
    if (existing && existing.expires > now()) return Promise.resolve(existing.value);
    const active = pending.get(key);
    if (active) return active;
    const job = Promise.resolve().then(() => lookup(artist)).then(value => {
      if (value) {
        cache.delete(key);
        if (cache.size >= 256) {
          const oldest = cache.keys().next();
          if (!oldest.done) cache.delete(oldest.value);
        }
        cache.set(key, { value, expires: now() + 30 * 60_000 });
      }
      return value;
    }).finally(() => pending.delete(key));
    pending.set(key, job);
    return job;
  };
}
