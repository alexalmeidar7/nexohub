"use strict";
// Fixed disks of this computer with their free space, for the Plan A storage
// choices. Read with one CIM query and cached briefly (the wizard polls).
const { execFile } = require("node:child_process");
const path = require("node:path");

const QUERY = "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | " +
  "Select-Object DeviceID,FreeSpace,Size,VolumeName | ConvertTo-Json -Compress";

function parseDisks(text) {
  const parsed = JSON.parse(text || "[]");
  return (Array.isArray(parsed) ? parsed : [parsed])
    .filter(disk => /^[A-Z]:$/i.test(disk?.DeviceID ?? "") && Number.isFinite(Number(disk.FreeSpace)) && Number(disk.Size) > 0)
    .map(disk => ({ drive: disk.DeviceID.toUpperCase(), free: Number(disk.FreeSpace), size: Number(disk.Size),
      label: typeof disk.VolumeName === "string" ? disk.VolumeName.slice(0, 64) : "" }))
    .sort((a, b) => a.drive.localeCompare(b.drive));
}

function createDiskReader({ exec = execFile, now = Date.now, ttlMs = 30_000 } = {}) {
  let cache = null, pending = null;
  return function readDisks() {
    if (cache && now() - cache.at < ttlMs) return Promise.resolve(cache.disks);
    pending ??= new Promise(resolve => {
      exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", QUERY], { windowsHide: true, timeout: 15_000 },
        (error, stdout) => {
          let disks = [];
          try { if (!error) disks = parseDisks(String(stdout)); } catch { disks = []; }
          cache = { at: now(), disks };
          resolve(disks);
        });
    }).finally(() => { pending = null; });
    return pending;
  };
}

/** Folders suggested for a new installation: the fixed disk with the most free space. */
function suggestStorage(disks, systemRoot) {
  const best = [...disks].sort((a, b) => b.free - a.free)[0];
  const system = path.parse(systemRoot || "C:\\").root.slice(0, 2).toUpperCase();
  if (!best || best.drive === system) return null;
  const base = best.drive + "\\HouseMix";
  return { drive: best.drive, free: best.free, database: base + "\\HouseMix-Dados", media: base + "\\HouseMix-Midias" };
}

function driveOf(folder) {
  return /^[a-z]:/i.test(folder ?? "") ? folder.slice(0, 2).toUpperCase() : null;
}

module.exports = { createDiskReader, parseDisks, suggestStorage, driveOf };
