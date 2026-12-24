"use strict";
// One vMix executor at a time. The vMix Control window runs the automation once it reports it is ready;
// otherwise the main window does. Every automatic firing (scheduled preset or button, preset on air,
// agenda, audio trigger) is claimed once by key, so it fires exactly once even when the window opens
// or closes in the same minute.
const KEEP_MS = 26 * 3600 * 1000;
function createVmixExecutor({ windowAlive, mainId, now = Date.now }) {
  const claims = new Map();
  let windowId = null;
  const owner = () => {
    if (windowId !== null && !windowAlive(windowId)) windowId = null;
    return windowId ?? mainId();
  };
  return {
    owner,
    ready(id, value) {
      if (value) windowId = id;
      else if (windowId === id) windowId = null;
    },
    closed(id) { if (windowId === id) windowId = null; },
    claim(id, key, release = false) {
      if (typeof key !== "string" || !key || key.length > 300) return false;
      const at = now();
      for (const [k, time] of claims) if (at - time > KEEP_MS) claims.delete(k);
      if (release) { if (claims.has(key) && id === owner()) claims.delete(key); return true; }
      if (id !== owner() || claims.has(key)) return false;
      claims.set(key, at);
      return true;
    },
  };
}
module.exports = { createVmixExecutor };
