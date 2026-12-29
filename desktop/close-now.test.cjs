"use strict";
const assert = require("node:assert/strict"), { test } = require("node:test"), { EventEmitter } = require("node:events"), { closeAtOnce } = require("./close-now.cjs");
const fake = () => Object.assign(new EventEmitter(), { gone: false, hidden: 0, isDestroyed() { return this.gone; }, hide() { this.hidden++; }, destroy() { this.gone = true; this.ended = true; this.emit("closed"); } });
test("a page that does not answer never holds the window", async () => {
  const win = fake(), log = []; closeAtOnce(win, m => log.push(m), 30); closeAtOnce(win, m => log.push(m), 30);
  assert.equal(win.hidden, 1); await new Promise(r => setTimeout(r, 80)); assert.equal(win.ended, true); assert.equal(log.length, 1);
});
test("a page that answers closes by itself", async () => {
  const win = fake(); closeAtOnce(win, undefined, 30); win.gone = true; win.emit("closed"); await new Promise(r => setTimeout(r, 60)); assert.equal(win.ended, undefined);
});
