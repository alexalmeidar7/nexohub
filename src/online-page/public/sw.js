// The photos of the station: the screens ask for them by their name, and only the open page knows the way to the station.
const CACHE = "housemix-online-fotos-1", PHOTO = /\/__housemix_program_media\/([a-f0-9]{64})$/;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("message", event => { if (event.data === "apagar") event.waitUntil(caches.delete(CACHE)); });
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url), sha = url.origin === self.location.origin && event.request.method === "GET" ? PHOTO.exec(url.pathname)?.[1] : null;
  if (sha) event.respondWith(photo(sha, event.clientId));
});
async function photo(sha, clientId) {
  const cache = await caches.open(CACHE), key = "/online/foto/" + sha, saved = await cache.match(key);
  if (saved) return saved;
  const page = await self.clients.get(clientId);
  if (!page) return new Response(null, { status: 404 });
  const answer = await new Promise(resolve => {
    const line = new MessageChannel(), timer = setTimeout(() => resolve(null), 60000);
    line.port1.onmessage = event => { clearTimeout(timer); resolve(event.data); };
    page.postMessage({ foto: sha }, [line.port2]);
  });
  if (!answer?.bytes) return new Response(null, { status: 404 });
  const response = new Response(answer.bytes, { headers: { "Content-Type": answer.mime, "Cache-Control": "private, max-age=31536000, immutable" } });
  await cache.put(key, response.clone()).catch(() => {});
  return response;
}
