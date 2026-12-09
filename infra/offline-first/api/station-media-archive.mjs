import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { prepareInlineStationMedia } from "./station-media-plan.mjs";

export async function archiveStationMedia(directory, key, records) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("invalid_media_archive_key");
  const { counts, objects } = prepareInlineStationMedia(records);
  if (counts.invalidReferences) throw new Error("unsupported_inline_media");
  await mkdir(directory, { recursive: true });
  let added = 0;
  for (const [hash, object] of objects) {
    const path = join(directory, `${hash}.bin`);
    try {
      const sealed = await readFile(path);
      const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
      decipher.setAAD(Buffer.from(hash, "hex"));
      decipher.setAuthTag(sealed.subarray(12, 28));
      const bytes = Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
      if (createHash("sha256").update(bytes).digest("hex") !== hash) throw new Error("media_archive_integrity_failure");
      continue;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(hash, "hex"));
    const ciphertext = Buffer.concat([cipher.update(object.bytes), cipher.final()]);
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, Buffer.concat([iv, cipher.getAuthTag(), ciphertext]), { flag: "wx", mode: 0o600, flush: true });
      await rename(temp, path);
    } finally {
      await unlink(temp).catch(error => { if (error.code !== "ENOENT") throw error; });
    }
    added++;
  }
  return { ...counts, added };
}
