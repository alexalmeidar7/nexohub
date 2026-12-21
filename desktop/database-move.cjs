"use strict";
// Moves the local PostgreSQL cluster (managed-postgres) to another folder while
// Plan A is not active. Order, never skipped:
//   count the tables -> stop PostgreSQL -> copy -> compare every file by SHA-256
//   -> park the old folder (rename) -> point the configuration to the copy
//   -> start PostgreSQL there -> count again -> only then delete the old folder.
// Any failure before the switch removes only the incomplete copy; any failure
// after it restores the previous configuration and folder and keeps the copy.
const fs = require("node:fs"), fsp = require("node:fs/promises"), path = require("node:path"), crypto = require("node:crypto");
const { pipeline } = require("node:stream/promises");
const { Transform } = require("node:stream");

const MARGIN = 256 * 1024 * 1024;
function ensure(ok, code) { if (!ok) throw Error(code); }
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const inside = (child, parent) => path.resolve(child).toLowerCase().startsWith(path.resolve(parent).toLowerCase() + path.sep);

async function walk(root) {
  const dirs = [], files = [];
  async function visit(rel) {
    for (const entry of await fsp.readdir(path.join(root, rel), { withFileTypes: true })) {
      const item = path.join(rel, entry.name);
      // Junctions and links (tablespaces) are not part of a managed cluster.
      ensure(!entry.isSymbolicLink(), "path");
      if (entry.isDirectory()) { dirs.push(item); await visit(item); }
      else { ensure(entry.isFile(), "path"); files.push({ rel: item, size: (await fsp.stat(path.join(root, item))).size }); }
    }
  }
  await visit("");
  return { dirs, files, bytes: files.reduce((sum, file) => sum + file.size, 0) };
}

async function hashStream(source, onBytes, signal, destination) {
  const hash = crypto.createHash("sha256");
  const tap = new Transform({ transform(chunk, _encoding, done) { hash.update(chunk); onBytes(chunk.length); done(null, chunk); } });
  const stages = [fs.createReadStream(source), tap];
  if (destination) stages.push(fs.createWriteStream(destination, { flags: "wx" }));
  else stages.push(async function drain(input) { for await (const _chunk of input) { /* hashed by the tap */ } });
  await pipeline(...stages, { signal });
  if (destination) { const handle = await fsp.open(destination, "r+"); await handle.sync(); await handle.close(); }
  return hash.digest("hex");
}

function writeConfig(file, value) {
  const tmp = file + "." + crypto.randomUUID() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value), { flag: "wx", flush: true });
  fs.renameSync(tmp, file);
}

const sameCounts = (a, b) => JSON.stringify(Object.entries(a ?? {}).sort()) === JSON.stringify(Object.entries(b ?? {}).sort());

async function moveDatabase({ root, destination, stop, resume, inventory, freeBytes, report = () => {}, signal, now = Date.now }) {
  const marker = path.join(root, "activation-path.json");
  const config = JSON.parse(fs.readFileSync(marker, "utf8"));
  const base = config.database || root;
  const source = path.join(base, "managed-postgres");
  ensure(fs.existsSync(path.join(source, "data", "PG_VERSION")), "existing");
  ensure(typeof destination === "string" && /^[a-z]:\\/i.test(destination) && path.isAbsolute(destination), "path");
  ensure(!fs.existsSync(destination) && !same(destination, base) && !inside(destination, source) && !inside(source, destination), "existing");
  ensure(fs.existsSync(path.dirname(destination)), "path");
  const target = path.join(destination, "managed-postgres");

  report({ phase: "move-check" });
  const before = await inventory();
  ensure(before && Object.keys(before).length, "runtime");
  report({ phase: "move-stop" });
  await stop();
  let copying = true;
  try {
    ensure(!fs.existsSync(path.join(source, "data", "postmaster.pid")), "running");
    const tree = await walk(source);
    ensure((await freeBytes(destination)) >= tree.bytes * 1.1 + MARGIN, "space");
    fs.mkdirSync(destination);
    fs.mkdirSync(target);
    for (const dir of tree.dirs) fs.mkdirSync(path.join(target, dir));
    const hashes = new Map();
    let copied = 0;
    for (const [index, file] of tree.files.entries()) {
      hashes.set(file.rel, await hashStream(path.join(source, file.rel), n => {
        copied += n;
        report({ phase: "move-copy", done: copied, total: tree.bytes, step: index + 1, steps: tree.files.length });
      }, signal, path.join(target, file.rel)));
      report({ phase: "move-copy", done: copied, total: tree.bytes, step: index + 1, steps: tree.files.length });
    }
    const copy = await walk(target);
    ensure(copy.files.length === tree.files.length && copy.bytes === tree.bytes && copy.dirs.length === tree.dirs.length, "integrity");
    let checked = 0;
    for (const [index, file] of tree.files.entries()) {
      const digest = await hashStream(path.join(target, file.rel), n => {
        checked += n;
        report({ phase: "move-verify", done: checked, total: tree.bytes, step: index + 1, steps: tree.files.length });
      }, signal);
      ensure(digest === hashes.get(file.rel), "integrity");
    }
    // From here on the move is not cancellable: the switch is quick and reversible.
    copying = false;
    const parked = source + ".moved-" + now();
    const previous = { ...config };
    report({ phase: "move-switch" });
    fs.renameSync(source, parked);
    try {
      writeConfig(marker, { ...config, database: destination });
      report({ phase: "move-start" });
      await resume();
      const after = await inventory();
      ensure(sameCounts(before, after), "integrity");
    } catch (error) {
      await stop().catch(() => {});
      writeConfig(marker, previous);
      fs.renameSync(parked, source);
      await resume().catch(() => {});
      const failure = Error(error?.message === "integrity" ? "integrity" : "runtime");
      failure.keptCopy = destination;
      throw failure;
    }
    report({ phase: "move-cleanup" });
    await fsp.rm(parked, { recursive: true });
    if (!same(base, root)) { try { fs.rmdirSync(base); } catch { /* not empty: keep it */ } }
    return { database: destination, previous: base, bytes: tree.bytes, files: tree.files.length, tables: Object.keys(before).length,
      rows: Object.values(before).reduce((sum, n) => sum + Number(n), 0) };
  } catch (error) {
    if (copying) {
      // Only the incomplete copy made by this operation is removed; the original was never touched.
      await fsp.rm(destination, { recursive: true, force: true }).catch(() => {});
      await resume().catch(() => {});
      throw Error(signal?.aborted ? "cancelled" : error?.message || "runtime");
    }
    throw error;
  }
}

module.exports = { moveDatabase, walk };
