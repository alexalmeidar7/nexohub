"use strict";
// The installers kept beside the program (installer-keep.ps1), to go back to a previous version without internet.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const NAME = /^House-Mix-Desktop-(\d{1,4}\.\d{1,4}\.\d{1,4})-Setup\.exe$/;
const compare = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
const folderOf = exe => path.join(path.dirname(exe), "versoes-guardadas");
function stored(folder) {
  try {
    return fs.readdirSync(folder).flatMap(name => {
      const version = NAME.exec(name)?.[1]; if (!version) return [];
      const stat = fs.lstatSync(path.join(folder, name));
      return stat.isFile() && stat.size > 1_000_000 ? [{ version, size: stat.size, savedAt: stat.mtime.toISOString() }] : [];
    }).sort((a, b) => compare(b.version, a.version));
  } catch { return []; }
}
const fileOf = (folder, version) => { const file = path.join(folder, `House-Mix-Desktop-${version}-Setup.exe`); return stored(folder).some(item => item.version === version) ? file : null; };
// Automatic updates stay paused after going back, until the person turns them on again.
const pauseFile = data => path.join(data, "atualizacao-pausada.json");
const paused = data => { try { return JSON.parse(fs.readFileSync(pauseFile(data), "utf8")).paused === true; } catch { return false; } };
function setPaused(data, value) { if (value) fs.writeFileSync(pauseFile(data), JSON.stringify({ paused: true, at: new Date().toISOString() })); else fs.rmSync(pauseFile(data), { force: true }); }
/** Same call as the automatic update: silent, with the Windows permission, opening the House Mix at the end. */
function runInstaller(file, { resources = process.resourcesPath, spawnProcess = spawn } = {}) {
  const args = ["--updated", "/S", "--force-run"], elevate = path.join(resources ?? "", "elevate.exe");
  const child = fs.existsSync(elevate) ? spawnProcess(elevate, [file, ...args], { detached: true, stdio: "ignore" }) : spawnProcess(file, args, { detached: true, stdio: "ignore" });
  return new Promise((resolve, reject) => { child.once("error", reject); child.once("spawn", () => { child.unref(); resolve(true); }); });
}
module.exports = { stored, fileOf, folderOf, paused, setPaused, runInstaller, compare };
