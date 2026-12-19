import { createHash } from "node:crypto";
import { lstat, open, readdir, realpath, statfs } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { sealDatabaseBackup, verifyDatabaseBackup } from "./database-backup.mjs";

const stationSlug = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const utf8Line = value => Buffer.from(JSON.stringify(value) + "\n");
const sameFile = (before, after) => before.dev === after.dev && before.ino === after.ino &&
  before.size === after.size && before.mtimeMs === after.mtimeMs && before.ctimeMs === after.ctimeMs;

async function* stationFiles(root, folder = root, depth = 0, inventory = { files: 0 }) {
  if (depth > 32) throw new Error("station_files_depth_limit");
  if (await realpath(folder) !== folder) throw new Error("station_files_path_changed");
  const entries = await readdir(folder, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
  for (const entry of entries) {
    const path = join(folder, entry.name);
    const expected = await lstat(path);
    if (expected.isSymbolicLink()) continue;
    if (expected.isDirectory()) {
      yield* stationFiles(root, path, depth + 1, inventory);
      continue;
    }
    if (!expected.isFile()) continue;
    if (++inventory.files > 20_000) throw new Error("station_files_count_limit");
    if (await realpath(path) !== path) throw new Error("station_files_path_changed");
    const file = await open(path, "r");
    try {
      const start = await file.stat();
      if (!start.isFile() || !sameFile(expected, start)) throw new Error("station_file_changed");
      yield utf8Line({ path: relative(root, path).split(sep).join("/"), bytes: start.size });
      const digest = createHash("sha256");
      let bytes = 0;
      for await (const chunk of file.createReadStream({ autoClose: false })) {
        bytes += chunk.length;
        if (bytes > start.size) throw new Error("station_file_changed");
        digest.update(chunk);
        yield chunk;
      }
      if (bytes !== start.size || !sameFile(start, await file.stat()) || await realpath(path) !== path) {
        throw new Error("station_file_changed");
      }
      yield utf8Line({ sha256: digest.digest("hex") });
    } finally {
      await file.close();
    }
  }
}

export async function backupStationFiles({ mediaDirectory, slug, directory, key, tenantId, backupId, maxBytes }) {
  if (!stationSlug.test(slug ?? "") || !isAbsolute(mediaDirectory) || !isAbsolute(directory)) {
    throw new Error("invalid_station_files_configuration");
  }
  const path = join(directory, tenantId, `${backupId}.files.gcm`);
  const options = { path, key, tenantId, backupId, maxBytes, kind: "files" };
  const archived = await verifyDatabaseBackup(options).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (archived) return archived;
  const source = join(mediaDirectory, slug);
  const root = await realpath(source).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!root) return null;
  if (root !== join(await realpath(mediaDirectory), slug) || !(await lstat(source)).isDirectory()) {
    throw new Error("invalid_station_files_root");
  }
  const disk = await statfs(join(directory, tenantId), { bigint: true });
  if (disk.bavail * disk.bsize < BigInt(maxBytes) + 64n * 1024n * 1024n) throw new Error("station_files_disk_low");
  async function* stream() {
    yield utf8Line({ format: "housemix-station-files-v1", slug });
    yield* stationFiles(root);
    yield utf8Line({ end: true });
  }
  try {
    return await sealDatabaseBackup({ ...options, directory, stream: stream() });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    return verifyDatabaseBackup(options);
  }
}
