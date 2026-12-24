const test = require("node:test");
const assert = require("node:assert/strict");
const { createVmixExecutor } = require("./vmix-executor.cjs");

test("the main window runs vMix until the vMix Control window is ready, then only the window", () => {
  const alive = new Set([2]);
  const exec = createVmixExecutor({ windowAlive: id => alive.has(id), mainId: () => 1 });
  assert.equal(exec.claim(1, "0800_btn_a"), true);
  assert.equal(exec.claim(2, "0801_btn_a"), false);
  exec.ready(2, true);
  assert.equal(exec.owner(), 2);
  assert.equal(exec.claim(1, "0801_btn_a"), false);
  assert.equal(exec.claim(2, "0801_btn_a"), true);
});
test("a firing claimed before the switch is not repeated by the new executor in the same minute", () => {
  const alive = new Set([2]);
  const exec = createVmixExecutor({ windowAlive: id => alive.has(id), mainId: () => 1 });
  assert.equal(exec.claim(1, "2026-12-24_0900_btn_x"), true);
  exec.ready(2, true);
  assert.equal(exec.claim(2, "2026-12-24_0900_btn_x"), false);
  alive.delete(2);
  assert.equal(exec.owner(), 1);
  assert.equal(exec.claim(1, "2026-12-24_0900_btn_x"), false);
  assert.equal(exec.claim(1, "2026-12-24_0901_btn_x"), true);
});
test("closing the window gives the automation back; a failed firing can be released and retried once", () => {
  const exec = createVmixExecutor({ windowAlive: () => true, mainId: () => 1 });
  exec.ready(2, true);
  assert.equal(exec.claim(2, "noar:p1"), true);
  assert.equal(exec.claim(2, "noar:p1"), false);
  exec.claim(2, "noar:p1", true);
  assert.equal(exec.claim(2, "noar:p1"), true);
  exec.closed(2);
  assert.equal(exec.owner(), 1);
  assert.equal(exec.claim(1, "noar:p2"), true);
  assert.equal(exec.claim(1, ""), false);
});
test("old claims expire after a day", () => {
  let t = 0;
  const exec = createVmixExecutor({ windowAlive: () => false, mainId: () => 1, now: () => t });
  assert.equal(exec.claim(1, "k"), true);
  t = 27 * 3600 * 1000;
  assert.equal(exec.claim(1, "k"), true);
});
