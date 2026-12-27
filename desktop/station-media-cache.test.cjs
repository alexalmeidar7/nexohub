const test = require("node:test"), assert = require("node:assert/strict"), crypto = require("node:crypto");
const { mkdtempSync, rmSync, readdirSync, writeFileSync } = require("node:fs"), { join } = require("node:path"), { tmpdir } = require("node:os");
const { createStationMediaCache } = require("./station-media-cache.cjs");
const image = n => { const b = crypto.randomBytes(500 + n); return { sha: crypto.createHash("sha256").update(b).digest("hex"), url: "data:image/webp;base64," + b.toString("base64") }; };
test("a gallery reads a few at a time, repeats failures and keeps each image on disk", async t => {
  const directory = mkdtempSync(join(tmpdir(), "hm-media-")); t.after(() => rmSync(directory, { recursive: true, force: true }));
  const all = Array.from({ length: 30 }, (_, i) => image(i)), by = new Map(all.map(i => [i.sha, i.url])), failed = new Set();
  let now = 0, top = 0, calls = 0;
  const read = async (_t, sha) => { calls++; top = Math.max(top, ++now); await new Promise(r => setTimeout(r, 2)); now--;
    if (!failed.has(sha)) { failed.add(sha); throw new Error("timeout"); } return by.get(sha); };
  const media = createStationMediaCache({ read, directory, wait: async () => {} });
  assert.deepEqual(await Promise.all(all.map(i => media("t", i.sha))), all.map(i => i.url));
  assert.ok(top <= 4); assert.equal(calls, 60); assert.equal(readdirSync(directory).length, 30);
  const offline = createStationMediaCache({ read: async () => { throw new Error("offline"); }, directory, wait: async () => {} });
  assert.equal(await offline("t", all[3].sha), all[3].url);
  writeFileSync(join(directory, all[3].sha), "image/webp\nestragada");
  await assert.rejects(offline("t", all[3].sha), /offline/);
  assert.equal(await media("t", all[3].sha), all[3].url);
});
test("a missing image is not asked again and again", async () => {
  let calls = 0; const media = createStationMediaCache({ read: async () => { calls++; throw new Error("program_media_missing"); } });
  await assert.rejects(media("t", "a".repeat(64)), /missing/); assert.equal(calls, 1);
  await assert.rejects(media("t", "../x"), /invalid_media_reference/);
});
