import assert from "node:assert/strict";
import test from "node:test";
import { planStorage } from "../scripts/plan-storage-export.mjs";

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
