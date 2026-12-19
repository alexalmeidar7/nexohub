import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, open, link, unlink, lstat } from "node:fs/promises";
import { join } from "node:path";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const formats = {
  database: { magic: Buffer.from("HMDB1"), suffix: "pgdump.gcm" },
  files: { magic: Buffer.from("HMFS1"), suffix: "files.gcm" },
};
const headerBytes = 5 + 12;
const tagBytes = 16;
const maxLimit = 64 * 1024 ** 3;

function validate({ key, tenantId, backupId, maxBytes }) {
  if (!Buffer.isBuffer(key) || key.length !== 32 || typeof tenantId !== "string" || !uuid.test(tenantId) ||
      typeof backupId !== "string" || !uuid.test(backupId) || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > maxLimit) {
    throw new Error("invalid_database_backup_configuration");
  }
}
const aad = (kind, tenantId, backupId) => Buffer.from(`housemix-${kind}-backup-v1:${tenantId}:${backupId}`);

// No plaintext is emitted by verification. The authenticated digest can be
// recorded independently of the archive for later recovery checks.
export async function verifyDatabaseBackup({ path, key, tenantId, backupId, maxBytes, kind = "database" }) {
  validate({ key, tenantId, backupId, maxBytes });
  if (!Object.hasOwn(formats, kind)) throw new Error("invalid_backup_format");
  const { magic } = formats[kind];
  const info = await lstat(path);
  if (!info.isFile() || info.size <= headerBytes + tagBytes || info.size > maxBytes + headerBytes + tagBytes) {
    throw new Error("database_backup_size");
  }
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    if (stat.size !== info.size || !stat.isFile()) throw new Error("database_backup_changed");
    const header = Buffer.alloc(headerBytes), tag = Buffer.alloc(tagBytes);
    if ((await file.read(header, 0, header.length, 0)).bytesRead !== header.length ||
        (await file.read(tag, 0, tag.length, stat.size - tag.length)).bytesRead !== tag.length ||
        !header.subarray(0, magic.length).equals(magic)) throw new Error("invalid_database_backup_header");
    const cipher = createDecipheriv("aes-256-gcm", key, header.subarray(magic.length));
    cipher.setAAD(aad(kind, tenantId, backupId));
    cipher.setAuthTag(tag);
    const hash = createHash("sha256");
    let bytes = 0;
    for await (const chunk of file.createReadStream({ start: headerBytes, end: stat.size - tagBytes - 1, autoClose: false })) {
      const clear = cipher.update(chunk);
      bytes += clear.length;
      hash.update(clear);
    }
    const final = cipher.final();
    bytes += final.length;
    hash.update(final);
    if (bytes !== stat.size - headerBytes - tagBytes) throw new Error("database_backup_changed");
    return { tenantId, backupId, bytes, sha256: hash.digest("hex") };
  } finally {
    await file.close();
  }
}

// A fresh read verifies the same authenticated archive while streaming it to
// isolated staging. Callers publish only after the iterator finishes.
export async function* readVerifiedBackup({ path, key, receipt, kind }) {
  if (!Object.hasOwn(formats, kind)) throw new Error("invalid_backup_format");
  const { magic } = formats[kind];
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    const header = Buffer.alloc(headerBytes), tag = Buffer.alloc(tagBytes);
    if (!stat.isFile() || stat.size !== receipt.bytes + headerBytes + tagBytes ||
        (await file.read(header, 0, header.length, 0)).bytesRead !== header.length ||
        (await file.read(tag, 0, tag.length, stat.size - tag.length)).bytesRead !== tag.length ||
        !header.subarray(0, magic.length).equals(magic)) throw new Error("backup_archive_changed");
    const cipher = createDecipheriv("aes-256-gcm", key, header.subarray(magic.length));
    cipher.setAAD(aad(kind, receipt.tenantId, receipt.backupId));
    cipher.setAuthTag(tag);
    const hash = createHash("sha256");
    for await (const chunk of file.createReadStream({ start: headerBytes, end: stat.size - tagBytes - 1, autoClose: false })) {
      const clear = cipher.update(chunk);
      hash.update(clear);
      yield clear;
    }
    const final = cipher.final();
    hash.update(final);
    if (hash.digest("hex") !== receipt.sha256) throw new Error("backup_archive_changed");
    if (final.length) yield final;
  } finally {
    await file.close();
  }
}

// Stream encrypted data to a temporary file, require a successful producer
// exit, authenticate the full file, and publish atomically without replacing.
export async function sealDatabaseBackup({ directory, key, tenantId, backupId, maxBytes, stream, finish = async () => {}, kind = "database" }) {
  validate({ key, tenantId, backupId, maxBytes });
  if (!Object.hasOwn(formats, kind)) throw new Error("invalid_backup_format");
  const { magic, suffix } = formats[kind];
  const stationDirectory = join(directory, tenantId);
  await mkdir(stationDirectory, { recursive: true, mode: 0o700 });
  const path = join(stationDirectory, `${backupId}.${suffix}`);
  const temp = join(stationDirectory, `.${randomUUID()}.tmp`);
  const file = await open(temp, "wx", 0o600);
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(kind, tenantId, backupId));
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    try {
      await file.writeFile(Buffer.concat([magic, iv]));
      for await (const chunk of stream) {
        const buffer = Buffer.from(chunk);
        bytes += buffer.length;
        if (bytes > maxBytes) throw new Error("database_backup_budget_exceeded");
        hash.update(buffer);
        await file.writeFile(cipher.update(buffer));
      }
      await finish();
      if (!bytes) throw new Error("empty_database_backup");
      await file.writeFile(cipher.final());
      await file.writeFile(cipher.getAuthTag());
      await file.sync();
    } finally {
      await file.close();
    }
    const verified = await verifyDatabaseBackup({ path: temp, key, tenantId, backupId, maxBytes, kind });
    if (verified.bytes !== bytes || verified.sha256 !== hash.digest("hex")) throw new Error("database_backup_integrity");
    await link(temp, path);
    return { ...verified, path };
  } finally {
    await unlink(temp);
  }
}
