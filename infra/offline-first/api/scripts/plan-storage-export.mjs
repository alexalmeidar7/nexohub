import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const MAX_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const hash = value => createHash("sha256").update(value).digest("hex");

function sizeOf(value) {
  if (typeof value !== "string" || !/^\d{1,16}$/.test(value)) return null;
  const size = BigInt(value);
  return size <= MAX_BIGINT ? Number(size) : null;
}

/** Prepare an immutable object key supply list with no network calls. */
export function planStorage(objects, receipts, budgetBytes) {
  if (!Number.isSafeInteger(budgetBytes) || budgetBytes < 0) throw new Error("Invalid transfer budget");
  const completed = new Set(receipts.filter(receipt =>
    typeof receipt?.key === "string" && /^[a-f0-9]{64}$/.test(receipt.key) &&
    typeof receipt.sha256 === "string" && /^[a-f0-9]{64}$/.test(receipt.sha256)
  ).map(receipt => receipt.key));
  const seen = new Set();
  const selected = [];
  let total = 0, reusable = 0, unknown = 0, deferred = 0, plannedBytes = 0, estimatedMissingBytes = 0n;
  for (const row of objects) {
    if (typeof row.bucket !== "string" || !row.bucket || typeof row.name !== "string" || !row.name ||
        typeof row.updated_at !== "string" || !row.updated_at) throw new Error("Invalid object inventory row");
    const id = JSON.stringify([row.bucket, row.name]);
    if (seen.has(id)) throw new Error("Duplicate bucket and object name in snapshot");
    seen.add(id);
    total++;
    const key = hash(JSON.stringify([id, row.version ?? null, row.etag ?? null, row.updated_at, row.size ?? null]));
    if (completed.has(key)) { reusable++; continue; }
    const size = sizeOf(row.size);
    if (size === null) { unknown++; continue; }
    estimatedMissingBytes += BigInt(size);
    if (size > budgetBytes - plannedBytes) { deferred++; continue; }
    plannedBytes += size;
    selected.push({
      bucket: row.bucket, name: row.name, bytes: size, etag: row.etag ?? null,
      updated_at: row.updated_at, version: row.version ?? null, key,
      destination: `objects/${key.slice(0, 2)}/${key}`,
    });
  }
  return {
    summary: { total, reusable, unknown, deferred, scheduled: selected.length, plannedBytes,
      estimatedMissingBytes: estimatedMissingBytes.toString() },
    objects: selected,
  };
}

async function readLines(file) {
  return (await readFile(file, "utf8")).replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [inventory, output, limit, verifiedReceipts] = process.argv.slice(2);
  if (!inventory || !output || !/^\d+$/.test(limit || "")) {
    throw new Error("Usage: plan-storage-export.mjs INVENTORY.ndjson PLAN.json MAX_BYTES [VERIFIED_RECEIPTS.ndjson]");
  }
  const result = planStorage(await readLines(inventory), verifiedReceipts ? await readLines(verifiedReceipts) : [], Number(limit));
  await writeFile(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  process.stdout.write(JSON.stringify(result.summary) + "\n");
}
