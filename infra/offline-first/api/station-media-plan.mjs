import { createHash } from "node:crypto";

export const stationMediaFields = ["selo", "capa", "thumb", "foto", "background_url", "imagem_url", "banner_l_url"];
const imageDataUrl = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,([A-Za-z0-9+/]+={0,2})$/i;

// The inventory remains in memory. No artwork is written or transferred here.
export function prepareInlineStationMedia(records) {
  let references = 0;
  let invalidReferences = 0;
  const objects = new Map();
  const projected = records.map(record => {
    const result = { ...record };
    for (const field of stationMediaFields) {
      const value = record[field];
      if (typeof value !== "string" || !/^data:/i.test(value)) continue;
      references++;
      const match = imageDataUrl.exec(value);
      if (!match || match[2].length > 32 * 1024 * 1024) {
        invalidReferences++;
        continue;
      }
      const bytes = Buffer.from(match[2], "base64");
      if (bytes.toString("base64") !== match[2]) {
        invalidReferences++;
        continue;
      }
      const digest = createHash("sha256").update(bytes).digest("hex");
      const mime = match[1].toLowerCase();
      const existing = objects.get(digest);
      if (existing && existing.mime !== mime) {
        invalidReferences++;
        continue;
      }
      if (!existing) objects.set(digest, { mime, bytes });
      result[field] = `/__housemix_program_media/${digest}`;
    }
    return result;
  });
  return { projected, objects, counts: { references, invalidReferences, uniqueObjects: objects.size,
    uniqueBytes: [...objects.values()].reduce((total, object) => total + object.bytes.length, 0) } };
}

export function planInlineStationMedia(records) {
  return prepareInlineStationMedia(records).counts;
}

const embeddedImage = /data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}/gi;
/**
 * Images written inside a record, in any field or depth, become local media (as the program covers already do).
 * keep(object) says whether the image can be stored; one that cannot stays exactly as it came.
 */
export function localizeEmbeddedImages(value, keep) {
  if (typeof value === "string") {
    if (!/data:image\//i.test(value)) return value;
    return value.replace(embeddedImage, text => {
      const inline = prepareInlineStationMedia([{ imagem_url: text }]);
      const [[hash, object] = []] = inline.objects;
      return hash && keep(hash, object) ? inline.projected[0].imagem_url : text;
    });
  }
  if (Array.isArray(value)) return value.map(item => localizeEmbeddedImages(item, keep));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, localizeEmbeddedImages(item, keep)]));
  return value;
}
