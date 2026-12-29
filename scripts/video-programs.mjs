// The programs of the video editor for Windows: yt-dlp (reads the YouTube) and FFmpeg (cuts and converts), from their
// official releases on GitHub, checked against the fingerprints they publish.
//   node scripts/video-programs.mjs --out C:/NexoBuild/video [--test https://www.youtube.com/watch?v=...]
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(item => item.isDirectory() ? walk(join(dir, item.name)) : [join(dir, item.name)]);
const LIST = "CONFERIDO.json";
/** The folder is complete and every file is the one that was checked when it arrived. */
export function programsReady(dir) {
  try { const list = JSON.parse(readFileSync(join(dir, LIST), "utf8")); return ["yt-dlp.exe", "ffmpeg.exe", "ffprobe.exe"].every(name => list[name]) && Object.entries(list).every(([name, sha]) => sha256(readFileSync(join(dir, name))) === sha); } catch { return false; }
}
export async function downloadPrograms(dir) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const ask = async (url, ms) => { const response = await fetch(url, { headers: { "user-agent": "housemix-build" }, signal: AbortSignal.timeout(ms) }); assert(response.ok, "HTTP " + response.status); return response; };
  // Straight from the page of downloads, with the list of fingerprints that each project publishes beside its files.
  const official = async (repo, folder, sums, name) => {
    let last;
    for (let turn = 1; turn <= 4; turn++) try {
      const base = `https://github.com/${repo}/releases/${folder}/`, list = (await (await ask(base + sums, 60_000)).text()).split(/\r?\n/).map(line => /^([0-9a-f]{64}) [ *](\S+)$/i.exec(line.trim())).filter(Boolean);
      const [, sha, file] = list.filter(item => name.test(item[2])).sort((x, y) => y[2].localeCompare(x[2], "en", { numeric: true }))[0] ?? assert.fail("arquivo nao encontrado na lista de " + repo);
      const bytes = Buffer.from(await (await ask(base + file, 1_200_000)).arrayBuffer());
      assert(sha256(bytes) === sha.toLowerCase(), "o arquivo chegou diferente do original");
      console.log("   " + file, Math.round(bytes.length / 1048576) + " MB: conferido"); return bytes;
    } catch (error) { last = error; console.log(`   ${repo}, tentativa ${turn}: ${error.message}`); if (turn < 4) await new Promise(done => setTimeout(done, 5000 * turn)); }
    throw new Error("could not download " + repo + ": " + last?.message);
  };
  writeFileSync(join(dir, "yt-dlp.exe"), await official("yt-dlp/yt-dlp", "latest/download", "SHA2-256SUMS", /^yt-dlp\.exe$/));
  // The version with shared libraries: the two programs use the same files, half the size of the other one.
  const zip = join(dir, "ffmpeg.zip"), open = join(dir, "ffmpeg"), builds = ["BtbN/FFmpeg-Builds", "download/latest", "checksums.sha256"];
  writeFileSync(zip, await official(...builds, /^ffmpeg-n[\d.]+-latest-win64-gpl-shared-[\d.]+\.zip$/).catch(() => official(...builds, /^ffmpeg-master-latest-win64-gpl\.zip$/))); mkdirSync(open);
  execFileSync("powershell", ["-NoProfile", "-Command", `$ProgressPreference='SilentlyContinue';Expand-Archive -LiteralPath '${zip}' -DestinationPath '${open}' -Force`], { stdio: "inherit" });
  const files = walk(open);
  for (const file of files) if (/bin[\\/](?:ffmpeg\.exe|ffprobe\.exe|[\w.-]+\.dll)$/.test(file)) cpSync(file, join(dir, file.split(/[\\/]/).pop()));
  const license = files.find(file => /LICENSE(?:\.txt)?$/.test(file)); if (license) cpSync(license, join(dir, "FFMPEG-LICENSE.txt"));
  rmSync(open, { recursive: true, force: true }); rmSync(zip);
  // Both really run in this Windows before going into the installer.
  assert(/^\d{4}\.\d{2}\.\d{2}/.test(execFileSync(join(dir, "yt-dlp.exe"), ["--version"], { encoding: "utf8", timeout: 120_000 })), "yt-dlp does not run");
  assert(/libx264/.test(execFileSync(join(dir, "ffmpeg.exe"), ["-hide_banner", "-encoders"], { encoding: "utf8", timeout: 120_000 })), "FFmpeg without H.264"); execFileSync(join(dir, "ffprobe.exe"), ["-version"], { timeout: 120_000 });
  writeFileSync(join(dir, LIST), JSON.stringify(Object.fromEntries(readdirSync(dir).map(name => [name, sha256(readFileSync(join(dir, name)))])), null, 1));
}
/** A real cut of a real video, with the same engine of the House Mix, in the two formats. */
export async function testCut(dir, address, work) {
  const require = createRequire(import.meta.url), { createVideoTools } = require("../desktop/video-tools.cjs"), { createVideoEditor } = require("../desktop/video-editor.cjs");
  const notes = [], tools = createVideoTools({ bundled: dir, writable: join(work, "programas"), node: process.execPath, log: text => notes.push(text) });
  const editor = createVideoEditor({ directory: join(work, "dados"), videos: work, tools, log: text => notes.push(text) });
  try {
    const video = await editor.run("open", { address });
    console.log("   Video: " + video.title.normalize("NFD").replace(/[^\x20-\x7e]/g, ""));
    await editor.run("render", { key: video.key, cuts: [{ name: "Teste do corte", start: 60, end: 75, formats: ["9:16", "16:9"], x: .5 }] });
    for (let n = 0, before = ""; n < 1200; n++) {
      const { queue, history } = await editor.run("state"), going = queue.find(job => job.state === "working"), failed = queue.find(job => job.state === "failed"), line = going ? `   ${going.format} ${going.step === "download" ? "baixando" : "renderizando"} ${Math.floor(going.percent / 20) * 20}%` : "";
      if (line && line !== before) console.log(before = line);
      if (failed) throw new Error(failed.reason + (notes.length ? " | " + notes.at(-1) : ""));
      if (history.length === 2 && !queue.length) return history.map(item => item.file);
      await new Promise(done => setTimeout(done, 500));
    }
    throw new Error("timeout");
  } finally { editor.stop(); }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const option = name => { const at = process.argv.indexOf("--" + name); return at > 0 ? process.argv[at + 1] : undefined; }, out = resolve(option("out") ?? "");
  assert(option("out"), "--out DIR");
  if (programsReady(out)) console.log("   Programas de video: ja conferidos"); else await downloadPrograms(out);
  if (option("test")) {
    const work = resolve(option("work") ?? out + "-teste"); rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
    try { const files = await testCut(out, option("test"), work); console.log("   CORTE DO YOUTUBE: OK, com imagem e som"); for (const file of files) console.log("   " + file); }
    catch (error) { console.log("   CORTE DO YOUTUBE: NAO SAIU (" + String(error.message).replace(/[^\x20-\x7e]/g, "").slice(0, 300) + ")"); process.exitCode = 3; }
  }
}
