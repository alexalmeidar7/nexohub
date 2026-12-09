const test = require("node:test");
const assert = require("node:assert/strict");
const { createImageDownloadCoordinator } = require("./image-download-coordinator.cjs");

test("different categories reuse persisted bytes and exact destinations join in flight", async () => {
  let release;
  let downloads = 0;
  let joins = 0;
  const saved = new Set();
  const gate = new Promise(resolve => { release = resolve; });
  const request = createImageDownloadCoordinator(async (url, category, station) => {
    const key = station + "/" + url;
    if (!saved.has(key)) {
      downloads++;
      await gate;
      saved.add(key);
    }
    return station + "/" + category;
  }, () => joins++);
  const url = "https://assets.invalid/thumb";
  const first = request(url, "capa", "alpha", false, "capa");
  assert.equal(first, request(url, "capa", "alpha", false, "capa"));
  const second = request(url, "logo", "alpha", false, "logo");
  const separateStation = request(url, "logo", "beta", false, "logo");
  release();
  assert.deepEqual(await Promise.all([first, second, separateStation]), ["alpha/capa", "alpha/logo", "beta/logo"]);
  assert.equal(downloads, 2);
  assert.equal(joins, 1);
});
