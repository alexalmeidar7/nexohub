import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { link, lstat, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { prepareInlineStationMedia } from "./station-media-plan.mjs";

async function verifyExisting(path, key, hash, bytesExpected) {
  const info = await lstat(path).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!info) return false;
  if (!info.isFile() || info.size !== bytesExpected + 28) throw new Error("media_archive_integrity_failure");
  const sealed = await readFile(path);
  if (sealed.length !== info.size) throw new Error("media_archive_integrity_failure");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
    decipher.setAAD(Buffer.from(hash, "hex"));
    decipher.setAuthTag(sealed.subarray(12, 28));
    const digest = createHash("sha256").update(decipher.update(sealed.subarray(28))).update(decipher.final()).digest("hex");
    if (digest !== hash) throw new Error("media_archive_integrity_failure");
    return true;
  } catch {
    throw new Error("media_archive_integrity_failure");
  }
}

export async function archiveStationMedia(directory, key, records) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("invalid_media_archive_key");
  const { counts, objects } = prepareInlineStationMedia(records);
  if (counts.invalidReferences) throw new Error("unsupported_inline_media");
  await mkdir(directory, { recursive: true });
  let added = 0;
  for (const [hash, object] of objects) {
    const path = join(directory, `${hash}.bin`);
    if (await verifyExisting(path, key, hash, object.bytes.length)) continue;
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(hash, "hex"));
    const ciphertext = Buffer.concat([cipher.update(object.bytes), cipher.final()]);
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, Buffer.concat([iv, cipher.getAuthTag(), ciphertext]), { flag: "wx", mode: 0o600, flush: true });
      try {
        await link(temp, path);
        added++;
      } catch (error) {
        if (error.code !== "EEXIST" || !await verifyExisting(path, key, hash, object.bytes.length)) throw error;
      }
    } finally {
      await unlink(temp).catch(error => { if (error.code !== "ENOENT") throw error; });
    }
  }
  return { ...counts, added };
}
