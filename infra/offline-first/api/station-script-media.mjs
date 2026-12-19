import { prepareInlineStationMedia } from "./station-media-plan.mjs";

const maxParticipantsBytes = 512 * 1024;
const maxImagesPerScript = 250;

export function collectScriptImageReferences(scripts, known = new Map()) {
  const projected = [];
  const references = new Map();
  const objects = new Map();
  let invalidInlineReferences = 0;
  let inlineBytes = 0;
  const maxInlineBytes = 64 * 1024 * 1024;
  for (const script of scripts) {
    if (typeof script.participantes !== "string" ||
        Buffer.byteLength(script.participantes) > maxParticipantsBytes) continue;
    let contents;
    try {
      contents = JSON.parse(script.participantes);
    } catch {
      continue;
    }
    if (!contents || typeof contents !== "object") continue;
    const images = new Map();
    function add(item) {
      const url = item?.imagemUrl;
      if (typeof url !== "string" || !url || (url.length > 8192 && !/^data:/i.test(url)) ||
          images.size >= maxImagesPerScript || images.has(url)) return;
      const candidate = known.get(script.id)?.get(url);
      const hash = typeof candidate === "string" && /^[a-f0-9]{64}$/.test(candidate) ? candidate : null;
      // An upstream record must not invent a reference to an object in the
      // local tenant's media store. Only verified cached or imported bytes
      // may resolve to an internal hash.
      if (!hash && /^\/__housemix_program_media\//.test(url)) return;
      const record = { thumb: hash ? `/__housemix_program_media/${hash}` : url };
      images.set(url, record);
      if (!hash && /^data:/i.test(url)) {
        const inline = prepareInlineStationMedia([record]);
        const [entry] = inline.objects;
        if (inline.counts.invalidReferences || !entry) {
          invalidInlineReferences++;
          return;
        }
        const [digest, object] = entry;
        const existing = objects.get(digest);
        if (existing && existing.mime !== object.mime) throw new Error("script_media_mime_conflict");
        if (!existing) {
          inlineBytes += object.bytes.length;
          if (inlineBytes > maxInlineBytes) throw new Error("script_inline_media_capacity_exceeded");
          objects.set(digest, object);
        }
        record.thumb = inline.projected[0].thumb;
      } else if (!hash) projected.push(record);
    }
    if (Array.isArray(contents.escaladaList)) contents.escaladaList.forEach(add);
    if (Array.isArray(contents.blocos)) {
      for (const block of contents.blocos) {
        if (Array.isArray(block?.noticias)) block.noticias.forEach(add);
      }
    }
    if (images.size) references.set(script.id, images);
  }
  return {
    projected, objects, invalidInlineReferences,
    resolved() {
      const scriptsWithMedia = new Map();
      for (const [id, images] of references) {
        const links = [...images].flatMap(([source, record]) => {
          const sha256 = /^\/__housemix_program_media\/([a-f0-9]{64})$/.exec(record.thumb)?.[1];
          return sha256 ? [{ source, sha256 }] : [];
        });
        if (links.length) scriptsWithMedia.set(id, links);
      }
      return scriptsWithMedia;
    },
  };
}
