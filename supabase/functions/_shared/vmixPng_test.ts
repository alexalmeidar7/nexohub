import { ensureVmixPngUrl } from "./vmixPng.ts";

Deno.test("concurrent XML reads share one PNG conversion and upload", async () => {
  const originalFetch = globalThis.fetch;
  let listings = 0;
  let conversions = 0;
  let uploads = 0;
  globalThis.fetch = () => {
    conversions++;
    return Promise.resolve(new Response(new Uint8Array(1024), { headers: { "content-type": "image/png" } }));
  };
  const bucket = {
    getPublicUrl: (path: string) => ({ data: { publicUrl: `https://assets.invalid/${path}` } }),
    list: () => {
      listings++;
      return Promise.resolve({ data: [], error: null });
    },
    upload: (_path: string, _bytes: Uint8Array, options: { upsert: boolean }) => {
      if (options.upsert) throw new Error("Immutable PNG must not overwrite an existing object");
      uploads++;
      return Promise.resolve({ error: null });
    },
  };
  const client = { storage: { from: () => bucket } };
  try {
    const resolve = () => ensureVmixPngUrl(client, "https://art.invalid/cover.jpg", "vmix-live/station");
    const urls = await Promise.all(Array.from({ length: 10 }, resolve));
    const warmUrl = await resolve();
    if (!warmUrl || urls.some(url => url !== warmUrl)) throw new Error("Expected one stable nonempty URL");
    if (listings !== 1 || conversions !== 1 || uploads !== 1) {
      throw new Error(`Expected one listing, conversion and upload, got ${listings}/${conversions}/${uploads}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
