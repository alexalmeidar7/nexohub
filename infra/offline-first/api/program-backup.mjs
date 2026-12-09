import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, link, unlink } from "node:fs/promises";
import { join } from "node:path";

const batchName = /^([0-9]{19})-([0-9]{19})\.gcm$/;
const sequence = value => typeof value === "string" && /^(0|[1-9]\d{0,18})$/.test(value) ? BigInt(value) : -1n;
const padded = value => String(value).padStart(19, "0");

function checkEvents(events, first, last) {
  if (!Array.isArray(events) || !events.length || events.length > 50 ||
      sequence(events[0]?.sequence) !== first || sequence(events.at(-1)?.sequence) !== last ||
      events.some((event, index) => sequence(event?.sequence) !== first + BigInt(index))) {
    throw new Error("backup_journal_gap");
  }
}

function aad(tenantId, filename) {
  return Buffer.from(`housemix-program-backup-v1:${tenantId}:${filename}`);
}

export function verifyBatch(raw, key, tenantId, filename, first, last) {
  if (raw.length < 28 || raw.length > 4 * 1024 * 1024) throw new Error("backup_batch_size");
  const cipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  cipher.setAAD(aad(tenantId, filename));
  cipher.setAuthTag(raw.subarray(12, 28));
  const plaintext = Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]);
  const { digest, payload } = JSON.parse(plaintext.toString("utf8"));
  if (typeof payload !== "string" || createHash("sha256").update(payload).digest("hex") !== digest) {
    throw new Error("backup_batch_integrity");
  }
  const events = JSON.parse(payload);
  checkEvents(events, first, last);
  return events;
}

async function appendBatch(directory, key, tenantId, events, first, last) {
  const filename = `${padded(first)}-${padded(last)}.gcm`;
  const path = join(directory, filename);
  const temp = join(directory, `.${randomUUID()}.tmp`);
  const payload = JSON.stringify(events);
  const plain = Buffer.from(JSON.stringify({ digest: createHash("sha256").update(payload).digest("hex"), payload }));
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(tenantId, filename));
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const sealed = Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
  if (sealed.length > 4 * 1024 * 1024) throw new Error("backup_batch_size");
  const handle = await open(temp, "wx", 0o600);
  try {
    try {
      await handle.writeFile(sealed);
      await handle.sync();
    } finally {
      await handle.close();
    }
    verifyBatch(await readFile(temp), key, tenantId, filename, first, last);
    // Link creation is atomic and never replaces an existing batch.
    await link(temp, path);
  } finally {
    await unlink(temp);
  }
}

export async function backupProgramJournal({ directory, key, tenantId, loadPage, maxPages = 20 }) {
  if (!Buffer.isBuffer(key) || key.length !== 32 ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenantId) ||
      !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 100) throw new Error("invalid_backup_configuration");
  await mkdir(directory, { recursive: true });
  let cursor = 0n;
  const files = (await readdir(directory)).filter(name => name.endsWith(".gcm")).sort();
  for (const filename of files) {
    const match = batchName.exec(filename);
    if (!match) throw new Error("invalid_backup_batch_name");
    const first = BigInt(match[1]), last = BigInt(match[2]);
    if (first !== cursor + 1n || last < first) throw new Error("backup_journal_gap");
    verifyBatch(await readFile(join(directory, filename)), key, tenantId, filename, first, last);
    cursor = last;
  }
  let addedPages = 0;
  let hasMore = true;
  while (addedPages < maxPages && hasMore) {
    const page = await loadPage(cursor.toString());
    if (!page || !Array.isArray(page.events) || typeof page.has_more !== "boolean") throw new Error("invalid_backup_page");
    const end = sequence(page.cursor);
    if (!page.events.length) {
      if (end !== cursor || page.has_more) throw new Error("backup_journal_gap");
      return { cursor: cursor.toString(), addedPages, hasMore: false };
    }
    checkEvents(page.events, cursor + 1n, end);
    await appendBatch(directory, key, tenantId, page.events, cursor + 1n, end);
    cursor = end;
    hasMore = page.has_more === true;
    addedPages++;
  }
  return { cursor: cursor.toString(), addedPages, hasMore };
}
