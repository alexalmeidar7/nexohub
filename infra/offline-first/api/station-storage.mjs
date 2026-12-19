import { createHash } from "node:crypto";
import { stationMediaFields } from "./station-media-plan.mjs";
import { campaignMediaType,commercialImageType,commercialMediaLimit } from "./commercial-data.mjs";

const maxObjectBytes = 25_165_824;
const imageType = /^image\/(?:png|jpeg|webp|gif|avif)$/;
const mediaReference = hash => `/__housemix_program_media/${hash}`;

export function storageOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname) ||
      url.port || url.pathname !== "/" || url.username || url.password || url.search || url.hash) {
    throw new Error("invalid_station_storage_origin");
  }
  return url.origin;
}

function eligible(value, origin, allowPrivate) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.origin !== origin || url.username || url.password || url.hash) return null;
    const match = /^\/storage\/v1\/object\/(public|authenticated|sign)\/([^/]+\/.+)$/.exec(url.pathname);
    if (!match) return null;
    if (match[1] === "public") return url.search ? null : { href: url.href, private: false };
    if (!allowPrivate) return null;
    if (match[1] === "sign") {
      if (!url.searchParams.has("token") || [...url.searchParams.keys()].some(key => key !== "token")) return null;
    } else if (url.search) return null;
    return { href: `${origin}/storage/v1/object/authenticated/${match[2]}`, private: true };
  } catch {
    return null;
  }
}

function jwtClaims(value) {
  if (typeof value !== "string" || value.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) return null;
  try { return JSON.parse(Buffer.from(value.split(".")[1], "base64url").toString()); }
  catch { return null; }
}

function storageAuthorization(credentials, origin) {
  if (!credentials) return null;
  const { owner, apiKey, accessToken } = credentials;
  const session = jwtClaims(accessToken);
  const publishable = typeof apiKey === "string" && /^sb_publishable_[A-Za-z0-9_-]+$/.test(apiKey);
  if ((!publishable && jwtClaims(apiKey)?.role !== "anon") || !owner || session?.sub !== owner ||
      session.role !== "authenticated" || session.iss !== `${origin}/auth/v1` ||
      !Number.isSafeInteger(session.exp) || session.exp <= Date.now() / 1000) throw new Error("invalid_station_storage_session");
  // Supabase validates the signature and enforces Storage RLS. The local
  // claims check only prevents sending an unexpected credential upstream.
  return { apikey: apiKey, authorization: `Bearer ${accessToken}` };
}

export async function prepareStorageMedia(media, {
  origin, maxBytes, maxRequests, cached = new Map(), fetchObject = fetch, credentials, campaignAssets = [],agendaAssets=[], archive,
}) {
  origin = storageOrigin(origin);
  if (archive && credentials) throw Error("ambiguous_storage_source");
  const authorization = archive ? {} : storageAuthorization(credentials, origin);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || maxBytes > 256 * 1024 * 1024 ||
      !Number.isSafeInteger(maxRequests) || maxRequests < 0 || maxRequests > 500) {
    throw new Error("invalid_station_storage_budget");
  }
  const seen = new Map();
  const stats = { requests: 0, bytes: 0, cached: 0, deferred: 0 };
  let stopped = false;
  let privateStopped = false;
  async function load({ href: url, private: privateObject }, original, campaign = false, agenda=false) {
    const prior = cached.get(original);
    const versionHash = /\/([a-f0-9]{64})(?:\.[a-z0-9]{1,8})?$/.exec(new URL(url).pathname)?.[1];
    if (versionHash && prior === versionHash) {
      stats.cached++;
      return prior;
    }
    const limit = Math.min(campaign||agenda?commercialMediaLimit:maxObjectBytes, maxBytes - stats.bytes);
    if (stopped || (privateObject && privateStopped) || (!archive && stats.requests >= maxRequests) || limit < 1) return null;
    let response;
    if (archive) {
      response = await archive(url, limit);
      stats.archiveReads = (stats.archiveReads ?? 0) + 1;
    } else try {
      stats.requests++;
      response = await fetchObject(url, {
        redirect: "error",
        headers: { "accept-encoding": "identity", ...(privateObject ? authorization : {}) },
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      stopped = true;
      return null;
    }
    if ([402, 429, 503].includes(response.status)) stopped = true;
    if (privateObject && [401, 403].includes(response.status)) privateStopped = true;
    const mime = response.headers.get("content-type")?.split(";", 1)[0].toLowerCase();
    const sizeHeader = response.headers.get("content-length");
    const size = Number(sizeHeader);
    if (!response.ok || !(imageType.test(mime ?? "") || campaign&&/^(audio\/(mpeg|aac|mp4)|video\/mp4)$/.test(mime??"")) || !/^\d+$/.test(sizeHeader ?? "") ||
        !Number.isSafeInteger(size) || size < 1 || size > limit || response.headers.has("content-encoding") || !response.body) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let obtained = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        obtained += value.byteLength;
        stats.bytes += value.byteLength;
        if (obtained > size || stats.bytes > maxBytes) {
          stopped = true;
          return null;
        }
        chunks.push(value);
      }
    } catch {
      stopped = true;
      return null;
    } finally {
      await reader.cancel().catch(() => {});
    }
    if (obtained !== size) return null;
    const bytes = Buffer.concat(chunks, obtained);
    if(campaign&&!campaignMediaType(bytes,mime))return null;
    if(agenda&&!commercialImageType(bytes,mime))return null;
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (versionHash && digest !== versionHash) return null;
    const existing = media.objects.get(digest);
    if (existing && existing.mime !== mime) return null;
    if (!existing) media.objects.set(digest, { bytes, mime });
    return digest;
  }
  for (const record of media.projected) {
    for (const field of stationMediaFields) {
      const object = eligible(record[field], origin, Boolean(authorization));
      if (!object) continue;
      if (!seen.has(object.href)) seen.set(object.href, await load(object, record[field]));
      const digest = seen.get(object.href);
      if (digest) record[field] = mediaReference(digest);
      else stats.deferred++;
    }
  }
  for(const {row,field,owner} of campaignAssets){
    const value=row[field];
    const object=eligible(value,origin,false);
    if(!object||!new URL(object.href).pathname.startsWith(`/storage/v1/object/public/comercial/${owner}/player-ads/`))continue;
    const key="campaign:"+object.href;
    if(!seen.has(key))seen.set(key,await load(object,value,true));
    const digest=seen.get(key);
    if(digest)row[field]=mediaReference(digest);
    else stats.deferred++;
  }
  for(const {row,field,owner,promoScreen=false,sponsor=false,broadcast=false,studioGroup} of agendaAssets){
    const value=row[field];
    const object=eligible(value,origin,Boolean(authorization));
    if(!object)continue;
    const path=new URL(object.href).pathname;
    const allowed=studioGroup?[
      `cenario-estudio/${owner}/${studioGroup}/`,`empresa-assets/${owner}/cenario-estudio/${studioGroup}/`,
      `comercial/${owner}/cenarios/${studioGroup}/`,
    ]:sponsor?[`comercial/${owner}/logos/`,`empresa-assets/${owner}/logos/`]:
      [`empresa-assets/${promoScreen ? owner + "/tela-promo" : broadcast ? "broadcast/" + owner : "agenda/" + owner}/`];
    if(!['public','authenticated'].some(scope=>allowed.some(prefix=>path.startsWith(`/storage/v1/object/${scope}/${prefix}`))))continue;
    const key="agenda:"+object.href;
    if(!seen.has(key))seen.set(key,await load(object,value,false,true));
    const digest=seen.get(key);
    if(digest)row[field]=mediaReference(digest);
    else stats.deferred++;
  }
  return stats;
}
