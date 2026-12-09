import { createHash } from "node:crypto";

const fields = ["selo", "capa", "thumb", "foto", "background_url"];
const imageDataUrl = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,([A-Za-z0-9+/]+={0,2})$/i;

// The inventory remains in memory. No artwork is written or transferred here.
export function planInlineStationMedia(records) {
  let references = 0;
  let invalidReferences = 0;
  const objects = new Map();
  for (const record of records) {
    for (const field of fields) {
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
      if (!objects.has(digest)) objects.set(digest, bytes.length);
    }
  }
  return { references, invalidReferences, uniqueObjects: objects.size,
    uniqueBytes: [...objects.values()].reduce((total, size) => total + size, 0) };
}
