"use strict";
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const FILE_LIMIT_BYTES = 2_000_000;
const ALLOWED_EXTENSIONS = new Set([".xml", ".txt", ".log", ".nowplaying"]);
function validStation(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{3,110}$/.test(id);
}
function validLocalMusicPath(p) {
  return typeof p === "string" && path.isAbsolute(p) &&
    ALLOWED_EXTENSIONS.has(path.extname(p).toLowerCase());
}
function createLocalMusicSourceManager(root, onChange = () => {}, options = {}) {
  const io = options.io || fsp;
  const watch = options.watch || fs.watch;
  const sourceFile = path.join(root, "local-music-sources.json");
  const watchers = new Map(), lastRead = new Map();
  let sources = new Map();
  let selection = Promise.resolve();
  try {
    const saved = JSON.parse(fs.readFileSync(sourceFile, "utf8"));
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      for (const [id, p] of Object.entries(saved)) {
        if (validStation(id) && validLocalMusicPath(p)) sources.set(id, p);
      }
    }
  } catch { /* first launch */ }
  async function persist(next) {
    await io.mkdir(root, { recursive: true });
    const tmp = sourceFile + "." + randomUUID() + ".tmp";
    try {
      await io.writeFile(tmp, JSON.stringify(Object.fromEntries(next), null, 2), { encoding: "utf8", mode: 0o600, flag: "wx" });
      await io.rename(tmp, sourceFile);
    } catch (error) {
      await io.rm(tmp, { force: true }).catch(() => {});
      throw error;
    }
  }
  function closeWatcher(id) {
    const current = watchers.get(id);
    if (!current) return;
    clearTimeout(current.debounce);
    try { current.watcher.close(); } catch {}
    watchers.delete(id);
  }
  function startWatcher(id) {
    closeWatcher(id);
    const file = sources.get(id);
    if (!file) return;
    try {
      const entry = { watcher: null, debounce: null };
      entry.watcher = watch(path.dirname(file), { persistent: false }, (_type, name) => {
        if (name && String(name).toLowerCase() !== path.basename(file).toLowerCase()) return;
        clearTimeout(entry.debounce);
        entry.debounce = setTimeout(() => {
          lastRead.delete(id); // writer could replace file without changing timestamp
          onChange(id);
        }, 180);
      });
      entry.watcher.on?.("error", () => closeWatcher(id));
      watchers.set(id, entry);
    } catch { /* fallback: the caller will still run occasional safety checks */ }
  }
  function getSource(id) {
    if (!validStation(id)) throw new Error("invalid_station");
    const file = sources.get(id);
    if (file && !watchers.has(id)) startWatcher(id);
    return file ? { configured: true, name: path.basename(file) } : { configured: false, name: "" };
  }
  async function savePickedSource(id, selectedPath) {
    if (!validStation(id) || !validLocalMusicPath(selectedPath)) throw new Error("invalid_local_music_source");
    const commit = selection.then(async () => {
      const stat = await io.stat(selectedPath);
      if (!stat.isFile() || stat.size > FILE_LIMIT_BYTES) throw new Error("invalid_local_music_file");
      const next = new Map(sources).set(id, selectedPath);
      await persist(next);
      sources = next;
      lastRead.delete(id);
      startWatcher(id);
      return getSource(id);
    });
    selection = commit.catch(() => {});
    return commit;
  }
  async function read(id) {
    const source = getSource(id);
    if (!source.configured) return null;
    const file = sources.get(id);
    const handle = await io.open(file, "r");
    let stat, buffer;
    try {
      stat = await handle.stat();
      if (!stat.isFile() || stat.size > FILE_LIMIT_BYTES) throw new Error("invalid_local_music_file");
      const raw = Buffer.allocUnsafe(stat.size + 1);
      let offset = 0;
      while (offset < raw.length) {
        const { bytesRead } = await handle.read(raw, offset, raw.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      const after = await handle.stat();
      if (offset !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) {
        return null; // The automation is still writing. Keep the last accepted track.
      }
      buffer = raw.subarray(0, offset);
    } finally {
      await handle.close();
    }
    if (sources.get(id) !== file) return null;
    const existing = lastRead.get(id);
    // Allow radio encodings; the UI already has an XML/TXT parser and normalizer.
    const bytes = new Uint8Array(buffer);
    const head = buffer.subarray(0, 256).toString("latin1");
    const declared = head.match(/<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i)?.[1];
    let content;
    if (bytes[0] === 0xff && bytes[1] === 0xfe) content = new TextDecoder("utf-16le").decode(bytes);
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) content = new TextDecoder("utf-16be").decode(bytes);
    else {
      try { content = new TextDecoder(declared || "utf-8", { fatal: true }).decode(bytes); }
      catch { content = new TextDecoder("windows-1252").decode(bytes); }
    }
    if (existing?.content === content) {
      return { name: source.name, content, changed: false, lastModified: stat.mtimeMs };
    }
    lastRead.set(id, { content });
    return { name: source.name, content, lastModified: stat.mtimeMs, changed: true };
  }
  function close() {
    for (const id of [...watchers.keys()]) closeWatcher(id);
  }
  return { getSource, savePickedSource, read, close };
}
module.exports = { createLocalMusicSourceManager, validStation, validLocalMusicPath };
