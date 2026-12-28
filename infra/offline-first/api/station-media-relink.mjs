import { createHash, randomUUID } from "node:crypto";
import { commercialImageType } from "./commercial-data.mjs";
import { appendCommercialRevision, storeCommercialMedia } from "./commercial-routes.mjs";
import { label } from "./music-state.mjs";
import { appendProgramEvent } from "./program-journal.mjs";

const objectPath = /^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/(public|authenticated|sign)\/([^?#\s]+)(?:\?[^#\s]*)?$/;
// The same key the copy used for each file: no cache suffix ("?t=…"), signed links as private ones.
export function storageKey(value) {
  if (typeof value !== "string" || value.length > 4096) return null;
  const match = objectPath.exec(value);
  return match ? `${new URL(value).origin}/storage/v1/object/${match[1] === "public" ? "public" : "authenticated"}/${match[2]}` : null;
}
const imageMime = bytes => ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"].find(mime => commercialImageType(bytes.subarray(0, 64), mime)) ?? null;

/**
 * Every field that still points to an online image whose file came with the station's copy now points to the local
 * image. Only those links change: whatever was edited since stays as it is. A file that did not come keeps its link.
 */
export async function relinkStationMedia(tx, { tenant, device, subject, readObject }) {
  const result = { records: 0, images: 0, missing: 0, domains: {} };
  const known = new Map(), missing = new Set();
  async function reference(key) {
    if (known.has(key)) return known.get(key);
    let value = null;
    const bytes = await readObject(key), mime = bytes && imageMime(bytes);
    if (mime) {
      const sha = createHash("sha256").update(bytes).digest("hex");
      await storeCommercialMedia(tx, tenant, sha, mime, bytes);
      value = `/__housemix_program_media/${sha}`;
      result.images++;
    } else missing.add(key);
    known.set(key, value);
    return value;
  }
  async function walk(value, depth = 0) {
    if (typeof value === "string") {
      const key = storageKey(value);
      return key ? await reference(key) ?? value : value;
    }
    if (!value || typeof value !== "object" || depth > 24) return value;
    let changed = false;
    const next = Array.isArray(value) ? [] : {};
    for (const [name, item] of Object.entries(value)) {
      next[name] = await walk(item, depth + 1);
      if (next[name] !== item) changed = true;
    }
    return changed ? next : value;
  }
  const count = domain => { result.records++; result.domains[domain] = (result.domains[domain] ?? 0) + 1; };
  const store = (domain, row, data) => appendCommercialRevision(tx, { tenant, domain, id: row.id, version: row.version + 1, device, subject,
    operationId: randomUUID(), inactive: false, data, request: { kind: "import_media" } });
  for (const row of await tx`SELECT domain,id,version,data FROM housemix_commercial_records
      WHERE tenant_id=${tenant} AND NOT inactive AND domain<>'presenters' AND data::text LIKE '%/storage/v1/object/%' ORDER BY domain,id`) {
    const data = await walk(row.data);
    if (data !== row.data) { await store(row.domain, row, data); count(row.domain); }
  }
  for (const row of await tx`SELECT id,version,data FROM housemix_presenter_catalog
      WHERE tenant_id=${tenant} AND data::text LIKE '%/storage/v1/object/%' ORDER BY id`) {
    const data = await walk(row.data);
    if (data === row.data) continue;
    const { id: _id, user_id: _owner, ...record } = data;
    await store("presenters", row, record);
    count("presenters");
  }
  for (const row of await tx`SELECT id,version,data FROM housemix_local_programs
      WHERE tenant_id=${tenant} AND data::text LIKE '%/storage/v1/object/%' ORDER BY id`) {
    const data = await walk(row.data);
    if (data === row.data) continue;
    await tx`UPDATE housemix_local_programs SET version=${row.version + 1},data=${tx.json(data)} WHERE tenant_id=${tenant} AND id=${row.id}`;
    await appendProgramEvent(tx, { tenant, id: row.id, device, subject, operation: randomUUID(), version: row.version + 1, data });
    count("programs");
  }
  // Covers and artists of the blocked songs came in the original records, not in the table the House Mix uses.
  for (const { record } of await tx`SELECT record FROM housemix_music_source_rows WHERE tenant_id=${tenant} AND kind='blocked'
      AND record::text LIKE '%/storage/v1/object/%' ORDER BY id`) {
    const term = label(record.termo), [cover, artist] = [await walk(record.capa_url ?? null), await walk(record.artista_url ?? null)].map(value => typeof value === "string" && value.startsWith("/__housemix") ? value : null);
    if (!term || (!cover && !artist)) continue;
    const updated = await tx`UPDATE housemix_local_music_blocked SET cover_url=coalesce(cover_url,${cover}),artist_url=coalesce(artist_url,${artist})
      WHERE tenant_id=${tenant} AND term=${term} AND ((cover_url IS NULL AND ${cover}::text IS NOT NULL) OR (artist_url IS NULL AND ${artist}::text IS NOT NULL)) RETURNING term`;
    if (updated.length) count("blocked");
  }
  result.missing = missing.size;
  return result;
}
