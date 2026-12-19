import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { planStorage } from "../scripts/plan-storage-export.mjs";
import { archiveStationMedia } from "../station-media-archive.mjs";

const row = { bucket: "images", name: "../../cover.jpg", size: "70", etag: "original", updated_at: "2026-12-09T00:00:00Z" };

test("plans immutable hashed paths, applies an exact budget and skips verified unchanged objects", () => {
  const extra = { ...row, name: "other", size: "31" };
  const first = planStorage([row, extra, { ...row, name: "unknown", size: null }], [], 100);
  assert.equal(first.summary.plannedBytes, 70);
  assert.equal(first.summary.deferred, 1);
  assert.equal(first.summary.unknown, 1);
  assert.match(first.objects[0].destination, /^objects\/[a-f0-9]{2}\/[a-f0-9]{64}$/);
  const receipts = [{ key: first.objects[0].key, sha256: "a".repeat(64) }];
  const incremental = planStorage([row, extra], receipts, 100);
  assert.equal(incremental.summary.reusable, 1);
  assert.equal(incremental.summary.plannedBytes, 31);
  assert.equal(planStorage([{ ...row, etag: "updated" }], receipts, 100).summary.reusable, 0);
  assert.throws(() => planStorage([row, row], [], 100), /Duplicate/);
});

test("concurrent media archive writers publish a single verified copy without replacing it", async () => {
  const root = await mkdtemp(join(tmpdir(), "housemix-test-media-"));
  const hash = createHash("sha256").update("a").digest("hex");
  const target = join(root, hash + ".bin");
  const records = [{ selo: "data:image/png;base64,YQ==" }];
  const key = Buffer.alloc(32, 1);
  try {
    const first = await Promise.all([archiveStationMedia(root, key, records), archiveStationMedia(root, key, records)]);
    assert.equal(first[0].added + first[1].added, 1);
    const original = await readFile(target);
    assert.equal((await archiveStationMedia(root, key, records)).added, 0);
    await assert.rejects(archiveStationMedia(root, Buffer.alloc(32, 2), records), /media_archive_integrity_failure/);
    assert.deepEqual(await readFile(target), original);
  } finally {
    await unlink(target).catch(error => { if (error.code !== "ENOENT") throw error; });
    await rmdir(root);
  }
});
