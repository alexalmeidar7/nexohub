"use strict";
// Local server log: one line per event, secrets removed, at most ~2 MB on disk (two files).
const fs = require("node:fs");
const path = require("node:path");
const { sanitizeLogLine } = require("./local-api-host.cjs");

function createLocalServerLog(folder, { limit = 1024 * 1024, now = () => new Date() } = {}) {
  const file = path.join(folder, "local-server.log");
  function write(message) {
    try {
      fs.mkdirSync(folder, { recursive: true });
      try { if (fs.statSync(file).size > limit) fs.renameSync(file, file + ".1"); } catch {}
      fs.appendFileSync(file, `${now().toISOString()} ${sanitizeLogLine(message)}\n`, "utf8");
    } catch {}
  }
  function tail(lines = 200) {
    try { return fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).slice(-lines); } catch { return []; }
  }
  return { write, tail, file };
}

module.exports = { createLocalServerLog };
