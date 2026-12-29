"use strict";
// Local mode: what the House Mix may still reach without the cloud, the station's own images, and the
// album art of the song on air. Nothing here ever talks to the cloud database.
const NDI_HOST = "127.0.0.1:8765";
// The station's own channels, played by the mini player of the home: any streaming server, never the paused cloud.
function stationStream(url, type) {
  if (!["http:", "https:"].includes(url.protocol) || url.username || /(?:^|\.)supabase\.(?:co|in)$/.test(url.hostname) ||
    /^(?:localhost|127\.|\[)/.test(url.hostname)) return false;
  return type === "media" || type === "xhr" && /\.(?:m3u8|ts|m4s|aac|mp4)$/i.test(url.pathname);
}
function localModeRequestAllowed(raw, type) {
  if (!/^(?:https?|wss?):/i.test(raw)) return true;
  let url;
  try { url = new URL(raw); } catch { return false; }
  if (stationStream(url, type)) return true;
  // The video editor plays from this computer (desktop/video-editor.cjs), with a key in the address that changes every time.
  if (url.protocol === "http:" && url.hostname === "127.0.0.1" && /^\/[\w-]{24}\/(?:youtube|[0-9a-f-]{36})$/.test(url.pathname)) return ["subFrame", "media", "xhr"].includes(type);
  if (["http:", "ws:"].includes(url.protocol)) return url.host === NDI_HOST && url.pathname.startsWith("/ndi/");
  if (url.protocol !== "https:" || url.port) return false;
  // Public information of the screens: weather, quotes, cities of Brazil and the versions page.
  if (url.hostname === "api.github.com") return url.pathname.startsWith("/repos/alexalmeidar7/nexohub/releases");
  // Images of the station's own Link Bio page, kept on Nexo's site.
  if (url.hostname === "housemix.nexobrasil.net") return /^\/nexo-master\/imagens\/[a-f0-9]{64}(?:-\d+|-ig)?\.(?:png|jpg|webp)$/.test(url.pathname);
  // The player of the YouTube, inside the video editor, and the pictures of its videos.
  if (/(?:^|\.)(?:youtube\.com|youtube-nocookie\.com|googlevideo\.com|ytimg\.com)$/.test(url.hostname) || ["jnn-pa.googleapis.com", "yt3.ggpht.com", "fonts.gstatic.com"].includes(url.hostname)) return true;
  if (url.hostname === "www.google.com") return url.pathname.startsWith("/js/");
  if (["api.open-meteo.com", "geocoding-api.open-meteo.com", "nominatim.openstreetmap.org", "economia.awesomeapi.com.br",
    "servicodados.ibge.gov.br"].includes(url.hostname)) return true;
  // The photo of the connected Instagram account.
  if (type === "image" && /\.(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)) return true;
  return ["itunes.apple.com", "api.deezer.com"].includes(url.hostname) ||
    url.hostname.endsWith(".mzstatic.com") || url.hostname.endsWith(".dzcdn.net");
}

function localMediaHash(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "housemix:" || url.hostname !== "desktop") return null;
    return /^\/__housemix_program_media\/([a-f0-9]{64})$/.exec(url.pathname)?.[1] ?? null;
  } catch { return null; }
}

// session(): current station session, or undefined while the login is still being renewed.
function createLocalMediaReader({ session, read, limit = 60, attempts = 20, wait = ms => new Promise(r => setTimeout(r, ms)) }) {
  const cache = new Map();
  return sha => {
    const known = cache.get(sha);
    if (known) { cache.delete(sha); cache.set(sha, known); return known; }
    const work = (async () => {
      let token = session();
      for (let i = 0; !token && i < attempts; i++) { await wait(500); token = session(); }
      if (!token) throw new Error("invalid_local_session");
      const value = await read(token, sha);
      const match = typeof value === "string" ? /^data:(image\/(?:png|jpeg|webp|gif|avif)|video\/(?:mp4|webm));base64,(.+)$/s.exec(value) : null;
      if (!match) throw new Error("invalid_local_media");
      return { mime: match[1], bytes: Buffer.from(match[2], "base64") };
    })();
    cache.set(sha, work);
    work.catch(() => { if (cache.get(sha) === work) cache.delete(sha); });
    while (cache.size > limit) cache.delete(cache.keys().next().value);
    return work;
  };
}

const plain = value => String(value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
// Returns the saved PNG files of a song at once when known; otherwise searches in the background and
// calls onReady. A failed search never delays or blocks the song itself.
function createTrackArtwork({ cacheImage, onReady, fetchImpl = fetch, limit = 200, retryMs = 30 * 60 * 1000, now = Date.now }) {
  const known = new Map();
  const json = async url => {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error("artwork_search_failed");
    return response.json();
  };
  const sameArtist = (found, wanted) => {
    const a = plain(found), b = plain(wanted);
    return Boolean(a && b) && (a.includes(b) || b.includes(a));
  };
  const save = async (url, hint) => {
    if (typeof url !== "string" || !url.startsWith("https://")) return "";
    return await cacheImage(url, hint) || "";
  };
  async function search(title, artist) {
    const term = encodeURIComponent(`${artist} ${title}`.trim());
    const [songs, artists] = await Promise.allSettled([
      json(`https://itunes.apple.com/search?term=${term}&media=music&entity=song&country=BR&limit=5`),
      json(`https://api.deezer.com/search/artist?q=${encodeURIComponent(artist)}&limit=5`),
    ]);
    const song = (songs.value?.results ?? []).find(item => sameArtist(item?.artistName, artist));
    const person = (artists.value?.data ?? []).find(item => plain(item?.name) === plain(artist));
    const [cover, photo] = await Promise.all([
      save(song?.artworkUrl100?.replace("100x100", "600x600"), "capa").catch(() => ""),
      save(person?.picture_xl, "deezer artista").catch(() => ""),
    ]);
    return { cover: cover || photo, artist: photo };
  }
  return (title, artist) => {
    if (!title || !artist) return null;
    const key = plain(title) + "|" + plain(artist);
    const entry = known.get(key);
    if (entry && (entry.pending || entry.art.cover || now() - entry.at < retryMs)) return entry.art;
    const next = { art: { cover: "", artist: "" }, at: now(), pending: true };
    known.set(key, next);
    while (known.size > limit) known.delete(known.keys().next().value);
    void search(title, artist).then(art => { next.art = art; }, () => {}).then(() => {
      next.pending = false;
      if (next.art.cover || next.art.artist) onReady();
    });
    return next.art;
  };
}
module.exports = { localModeRequestAllowed, localMediaHash, createLocalMediaReader, createTrackArtwork };
