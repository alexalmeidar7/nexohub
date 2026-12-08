"use strict";
const fs = require("node:fs");
const path = require("node:path");

const RESTART_FILE = "vmix-restore-after-update.json";
const RESTORE_VALID_MS = 72 * 60 * 60 * 1000;

function restartStatePath(root) { return path.join(root, RESTART_FILE); }
function saveVmixUpdateRestore(root, version, isVmixOpen, now = Date.now()) {
  const target = restartStatePath(root);
  // No passwords, raw studio URLs, access tokens or personal data on disk.
  if (!isVmixOpen) {
    try { fs.rmSync(target, { force: true }); } catch {}
    return false;
  }
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i.test(version)) return false;
  const value = { version, wasOpen: true, savedAt: now };
  fs.mkdirSync(root, { recursive: true });
  const temp = target + "." + process.pid + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(temp, target);
  return true;
}
function takeVmixUpdateRestore(root, runningVersion, now = Date.now()) {
  const target = restartStatePath(root);
  let record;
  try { record = JSON.parse(fs.readFileSync(target, "utf8")); } catch { return false; }
  try { fs.rmSync(target, { force: true }); } catch {}
  return Boolean(record?.wasOpen && record?.version === runningVersion &&
    typeof record.savedAt === "number" && record.savedAt <= now &&
    now - record.savedAt < RESTORE_VALID_MS);
}
module.exports = { saveVmixUpdateRestore, takeVmixUpdateRestore };
