import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, link, unlink, lstat, realpath } from "node:fs/promises";
import { join, isAbsolute, relative, sep } from "node:path";

const batchName = /^([0-9]{19})-([0-9]{19})\.gcm$/;
const sequence = value => typeof value === "string" && /^(0|[1-9]\d{0,18})$/.test(value) ? BigInt(value) : -1n;
const padded = value => String(value).padStart(19, "0");
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const utcMicroseconds = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function checkEvents(events, first, last) {
  if (!Array.isArray(events) || !events.length || events.length > 50 ||
      sequence(events[0]?.sequence) !== first || sequence(events.at(-1)?.sequence) !== last ||
      events.some((event, index) => sequence(event?.sequence) !== first + BigInt(index))) {
    throw new Error("backup_journal_gap");
  }
}

function aad(tenantId, filename, format) {
  if (!["v1", "v2"].includes(format)) throw new Error("invalid_backup_format");
  return Buffer.from(`housemix-program-backup-${format}:${tenantId}:${filename}`);
}

function checkProvenance(events, format) {
  if (format !== "v2") return;
  if (events.some(event =>
    typeof event.device_id !== "string" || !uuid.test(event.device_id) ||
    typeof event.operation_id !== "string" || !uuid.test(event.operation_id) ||
    typeof event.operator_subject !== "string" ||
    typeof event.created_at !== "string" || !utcMicroseconds.test(event.created_at) ||
    !Number.isFinite(Date.parse(event.created_at))
  )) throw new Error("invalid_backup_event_provenance");
}

export function verifyBatch(raw, key, tenantId, filename, first, last, format = "v1") {
  if (raw.length < 28 || raw.length > 4 * 1024 * 1024) throw new Error("backup_batch_size");
  const cipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  cipher.setAAD(aad(tenantId, filename, format));
  cipher.setAuthTag(raw.subarray(12, 28));
  const plaintext = Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]);
  const { digest, payload } = JSON.parse(plaintext.toString("utf8"));
  if (typeof payload !== "string" || createHash("sha256").update(payload).digest("hex") !== digest) {
    throw new Error("backup_batch_integrity");
  }
  const events = JSON.parse(payload);
  checkEvents(events, first, last);
  checkProvenance(events, format);
  return events;
}

async function appendBatch(directory, key, tenantId, events, first, last, format) {
  const filename = `${padded(first)}-${padded(last)}.gcm`;
  const path = join(directory, filename);
  const temp = join(directory, `.${randomUUID()}.tmp`);
  const payload = JSON.stringify(events);
  const plain = Buffer.from(JSON.stringify({ digest: createHash("sha256").update(payload).digest("hex"), payload }));
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(tenantId, filename, format));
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
    verifyBatch(await readFile(temp), key, tenantId, filename, first, last, format);
    // Link creation is atomic and never replaces an existing batch.
    await link(temp, path);
  } finally {
    await unlink(temp);
  }
}

export async function backupProgramJournal({ directory, key, tenantId, loadPage, maxPages = 20, format = "v1" }) {
  if (!Buffer.isBuffer(key) || key.length !== 32 ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenantId) ||
      !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 100 ||
      !["v1", "v2"].includes(format)) throw new Error("invalid_backup_configuration");
  await mkdir(directory, { recursive: true });
  let cursor = 0n;
  const files = (await readdir(directory)).filter(name => name.endsWith(".gcm")).sort();
  for (const filename of files) {
    const match = batchName.exec(filename);
    if (!match) throw new Error("invalid_backup_batch_name");
    const first = BigInt(match[1]), last = BigInt(match[2]);
    if (first !== cursor + 1n || last < first) throw new Error("backup_journal_gap");
    verifyBatch(await readFile(join(directory, filename)), key, tenantId, filename, first, last, format);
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
    checkProvenance(page.events, format);
    await appendBatch(directory, key, tenantId, page.events, cursor + 1n, end, format);
    cursor = end;
    hasMore = page.has_more === true;
    addedPages++;
  }
  return { cursor: cursor.toString(), addedPages, hasMore };
}

export async function replicateProgramJournal({ source, destination, key, tenantId, maxBytes, format = "v1" }) {
  if (!Buffer.isBuffer(key) || key.length !== 32 ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenantId) ||
      !isAbsolute(source) || !isAbsolute(destination) ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 0 || !["v1", "v2"].includes(format)) throw Error("invalid_replica_configuration");
  const [from, to] = await Promise.all([realpath(source), realpath(destination)]);
  const contains = (a, b) => {
    const rel = relative(a, b);
    return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep));
  };
  if (contains(from, to) || contains(to, from)) throw Error("invalid_replica_configuration");

  async function index(directory) {
    let cursor = 0n;
    return (await readdir(directory)).filter(name => name.endsWith(".gcm")).sort().map(filename => {
      const match = batchName.exec(filename);
      if (!match) throw Error("invalid_backup_batch_name");
      const first = BigInt(match[1]), last = BigInt(match[2]);
      if (first !== cursor + 1n || last < first || last - first >= 50n) throw Error("backup_journal_gap");
      cursor = last;
      return { filename, first, last };
    });
  }
  async function readBatch(directory, batch) {
    const path = join(directory, batch.filename);
    const info = await lstat(path);
    if (!info.isFile() || info.size < 28 || info.size > 4 * 1024 * 1024) throw Error("backup_batch_size");
    const bytes = await readFile(path);
    const events = verifyBatch(bytes, key, tenantId, batch.filename, batch.first, batch.last, format);
    return { bytes, events };
  }

  const [sourceIndex, destinationIndex] = await Promise.all([index(from), index(to)]);
  let cursor = 0n;
  for (const [position, batch] of destinationIndex.entries()) {
    if (sourceIndex[position]?.filename !== batch.filename) throw Error("backup_replica_conflict");
    const [original, replica] = await Promise.all([readBatch(from, batch), readBatch(to, batch)]);
    if (JSON.stringify(original.events) !== JSON.stringify(replica.events)) throw Error("backup_replica_conflict");
    cursor = batch.last;
  }
  let copiedBytes = 0;
  for (const batch of sourceIndex.slice(destinationIndex.length)) {
    const path = join(from, batch.filename);
    const info = await lstat(path);
    if (info.size > maxBytes - copiedBytes) break;
    const { bytes } = await readBatch(from, batch);
    if (bytes.length > maxBytes - copiedBytes) break;
    const temp = join(to, "." + randomUUID() + ".tmp");
    const handle = await open(temp, "wx", 0o600);
    try {
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (!(await readFile(temp)).equals(bytes)) throw Error("backup_replica_integrity");
      try {
        await link(temp, join(to, batch.filename));
        copiedBytes += bytes.length;
      } catch (error) {
        if (error.code !== "EEXIST" || !(await readBatch(to, batch)).bytes.equals(bytes)) throw error;
      }
    } finally {
      await unlink(temp);
    }
    cursor = batch.last;
  }
  const sourceCursor = sourceIndex.at(-1)?.last ?? 0n;
  return { cursor: cursor.toString(), sourceCursor: sourceCursor.toString(), copiedBytes, caughtUp: cursor === sourceCursor };
}
