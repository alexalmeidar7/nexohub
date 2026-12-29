"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { createVideoEditor, readAddress, readCut, fileName } = require("./video-editor.cjs");
const { createVideoTools, youtubeProblem } = require("./video-tools.cjs");
const wait = ms => new Promise(done => setTimeout(done, ms));
const which = name => { try { return execFileSync("which", [name], { encoding: "utf8" }).trim(); } catch { return null; } };
const ffmpeg = process.platform === "win32" ? null : which("ffmpeg"), ffprobe = ffmpeg && which("ffprobe");

test("addresses of the YouTube", () => {
  assert.deepEqual(readAddress("https://youtu.be/dQw4w9WgXcQ?t=3"), { kind: "video", id: "dQw4w9WgXcQ" });
  assert.deepEqual(readAddress("https://www.youtube.com/live/dQw4w9WgXcQ"), { kind: "video", id: "dQw4w9WgXcQ" });
  assert.deepEqual(readAddress("youtube.com/watch?v=dQw4w9WgXcQ&list=PL8q7JnTfyGVb11iaNE1nQkriHf1S"), { kind: "video", id: "dQw4w9WgXcQ" });
  assert.deepEqual(readAddress("https://www.youtube.com/playlist?list=PL8q7JnTfyGVb11iaNE1nQkriHf1S"), { kind: "playlist", id: "PL8q7JnTfyGVb11iaNE1nQkriHf1S" });
  assert.deepEqual(readAddress("@positivafm"), { kind: "channel", url: "https://www.youtube.com/@positivafm" });
  assert.deepEqual(readAddress("https://www.youtube.com/@positivafm/videos"), { kind: "channel", url: "https://www.youtube.com/@positivafm" });
  for (const bad of ["", "https://evil.com/watch?v=dQw4w9WgXcQ", "https://youtube.com.evil.com/@x", "--exec=calc", "https://www.youtube.com/"]) assert.equal(readAddress(bad), null, bad);
});
test("cuts and names", () => {
  assert.deepEqual(readCut({ name: " A ", start: 1.26, end: 9, formats: ["16:9", "9:16"], x: 3 }), { name: "A", start: 1.3, end: 9, formats: ["9:16", "16:9"], x: 1 });
  for (const bad of [{ start: 5, end: 5, formats: ["9:16"] }, { start: -1, end: 5, formats: ["9:16"] }, { start: 0, end: 4000, formats: ["9:16"] }, { start: 0, end: 4, formats: [] }, { start: "x", end: 4, formats: ["9:16"] }]) assert.throws(() => readCut(bad));
  assert.equal(fileName('Dica: "sair" das dívidas?.'), "Dica sair das dívidas"); assert.equal(fileName("../..\\x"), "....x");
});
test("what the YouTube refused", () => {
  assert.equal(youtubeProblem({ message: "program_failed", detail: "ERROR: Sign in to confirm you’re not a bot" }), "blocked"); assert.equal(youtubeProblem({ message: "x", detail: "Private video" }), "private");
  assert.equal(youtubeProblem({ message: "tools_missing" }), "tools"); assert.equal(youtubeProblem({ message: "x", detail: "getaddrinfo failed" }), "offline");
});

test("channel, new videos, cut in two formats with picture and sound, history and restart", { skip: !ffmpeg || !ffprobe, timeout: 120_000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "corte-")), bin = root + "/bin", calls = root + "/calls"; fs.mkdirSync(bin); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.symlinkSync(ffmpeg, bin + "/ffmpeg"); fs.symlinkSync(ffprobe, bin + "/ffprobe");
  fs.writeFileSync(root + "/videos.json", JSON.stringify([{ id: "aaaaaaaaaa1", title: "Primeiro", duration: 60 }]));
  // The YouTube of the test: the lists, and a piece with left red, right blue and a tone.
  fs.writeFileSync(bin + "/yt-dlp", `#!/usr/bin/env node
const fs=require("fs"),{execFileSync}=require("child_process"),a=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify(a)+"\\n");
if(a[0]==="-U"){console.log("yt-dlp is up to date");process.exit(0)}
const url=a.at(-1);
if(a.includes("-J")){if(url.endsWith("/playlists"))console.log(JSON.stringify({channel:"Rádio",entries:[{id:"PLaaaaaaaaaaaa",title:"Família"}]}));else if(url.endsWith("/streams"))process.exit(1);else console.log(JSON.stringify({channel:"Rádio",channel_id:"UCaaaaaaaaaaaaaaaaaaaaaa",entries:JSON.parse(fs.readFileSync(${JSON.stringify(root + "/videos.json")}))}));process.exit(0)}
if(fs.existsSync(${JSON.stringify(root + "/recusa")})){console.error("ERROR: Private video");process.exit(1)}
const s=a[a.indexOf("--download-sections")+1].slice(1).split("-").map(Number);console.log("[download]  50.0% of");
execFileSync(${JSON.stringify(ffmpeg)},["-v","error","-y","-f","lavfi","-i","color=red:s=960x1080:d="+(s[1]-s[0]),"-f","lavfi","-i","color=blue:s=960x1080:d="+(s[1]-s[0]),"-f","lavfi","-i","sine=440:d="+(s[1]-s[0]),"-filter_complex","[0][1]hstack","-c:v","libx264","-preset","ultrafast","-c:a","aac",a[a.indexOf("-o")+1]]);`, { mode: 0o755 });
  const make = () => createVideoEditor({ directory: root + "/dados", videos: root + "/Vídeos", tools: createVideoTools({ bundled: bin, writable: root + "/ferramentas", node: process.execPath }), publish: () => {}, request: async () => ({ ok: false }), dialogs: {}, every: 1e9 });
  let editor = make(); editor.start();
  let { state, videos } = await editor.run("channel", "https://www.youtube.com/@radio"); assert.equal(state.channel.name, "Rádio"); assert.equal(state.channel.playlists[0].title, "Família"); assert.equal(videos[0].fresh, false);
  fs.writeFileSync(root + "/videos.json", JSON.stringify([{ id: "aaaaaaaaaa2", title: "Novo", duration: 90 }, { id: "aaaaaaaaaa1", title: "Primeiro", duration: 60 }]));
  ({ videos } = await editor.run("videos", "refresh")); assert.equal(videos.find(item => item.id === "aaaaaaaaaa2").fresh, true);
  const open = await editor.run("open", { id: "aaaaaaaaaa2" }); assert.match(open.player, /^http:\/\/127\.0\.0\.1:\d+\//); assert.equal((await fetch(open.player)).status, 200); assert.equal((await fetch(open.player.replace(/\/[\w-]{20,}\//, "/errado/"))).status, 404);
  ({ videos } = await editor.run("videos")); assert.equal(videos.find(item => item.id === "aaaaaaaaaa2").fresh, false);
  assert.equal(await editor.run("render", { key: open.key, cuts: [{ name: "Dica: dívidas", start: 10, end: 13, formats: ["9:16", "16:9"], x: 1 }] }), 2);
  const finish = async () => { for (let n = 0; n < 400; n++) { const now = await editor.run("state"); if (!now.queue.some(job => job.state !== "failed")) return now; await wait(100); } assert.fail("render did not finish"); };
  state = await finish(); assert.equal(state.queue.length, 0, JSON.stringify(state.queue)); assert.equal(state.history.length, 2);
  const [wide, tall] = state.history; assert.match(tall.file, /House Mix.Cortes.Dica dívidas 9x16\.mp4$/); assert.match(wide.file, /16x9\.mp4$/);
  for (const [item, size] of [[tall, "1080x1920"], [wide, "1920x1080"]]) { const about = JSON.parse(execFileSync(ffprobe, ["-v", "error", "-show_entries", "format=duration:stream=codec_name,width,height", "-of", "json", item.file])); const video = about.streams.find(s => s.width); assert.equal(`${video.width}x${video.height}`, size); assert.equal(video.codec_name, "h264"); assert.ok(about.streams.some(s => s.codec_name === "aac"), "has sound"); assert.ok(Math.abs(about.format.duration - 3) < .3, about.format.duration); }
  // Framed at the right: only blue in the 9:16.
  const pixel = spawnSync(ffmpeg, ["-v", "error", "-ss", "1", "-i", tall.file, "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]).stdout; assert.ok(pixel[2] > 180 && pixel[0] < 60, [...pixel].join());
  assert.equal(fs.readFileSync(calls, "utf8").split("\n").filter(line => line.includes("--download-sections")).length, 1, "one download for the two formats");
  assert.ok(!fs.existsSync(root + "/dados/temporarios") || !fs.readdirSync(root + "/dados/temporarios").length);
  // A file of the computer, with its sound drawn and one picture; the range is what lets the screen jump in the video.
  const local = await editor.openFile(wide.file); assert.equal(Math.round(local.duration), 3); const part = await fetch(local.video, { headers: { range: "bytes=100-199" } }); assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 100);
  assert.ok((await editor.run("wave", local.key)).length >= 11); assert.match(await editor.run("frame", { key: local.key, at: 1 }), /^data:image\/jpeg/);
  await editor.run("render", { key: local.key, cuts: [{ name: "Local", start: .5, end: 2, formats: ["16:9"] }] }); state = await finish(); assert.equal(state.history[0].name, "Local");
  // The video was refused: it says why, stays in the queue and can be tried again.
  fs.writeFileSync(root + "/recusa", ""); await editor.run("render", { key: open.key, cuts: [{ name: "X", start: 1, end: 3, formats: ["9:16"] }] }); state = await finish(); assert.equal(state.queue[0].state, "failed"); assert.equal(state.queue[0].reason, "private");
  editor.stop(); fs.rmSync(root + "/recusa"); editor = make(); state = await editor.run("state"); assert.equal(state.history.length, 3); assert.equal(state.channel.name, "Rádio"); editor.start();
  await editor.run("retry", state.queue[0].id); state = await finish(); assert.equal(state.queue.length, 0); assert.equal(state.history.length, 4);
  await editor.run("forget", state.history[0].id); assert.ok(fs.existsSync(state.history[0].file), "the video stays"); assert.equal((await editor.run("state")).history.length, 3);
  editor.stop();
});
test("the real reader accepts every option used here", { skip: !which("yt-dlp") }, () => {
  const answer = spawnSync("yt-dlp", ["--ignore-config", "--no-warnings", "--no-js-runtimes", "--js-runtimes", "node:" + process.execPath, "--ffmpeg-location", "/usr/bin", "--retries", "0", "--socket-timeout", "1", "--no-playlist", "--newline", "--progress", "--flat-playlist", "--playlist-end", "1", "--extractor-args", "youtubetab:approximate_date", "-f", "bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b", "--merge-output-format", "mkv", "--download-sections", "*1.5-3", "--force-keyframes-at-cuts", "--simulate", "-o", "/tmp/x.mkv", "--", "http://127.0.0.1:9/nada"], { encoding: "utf8" });
  assert.doesNotMatch(answer.stderr, /Usage:|no such option|invalid/i, answer.stderr); assert.match(answer.stderr, /127\.0\.0\.1|refused|Unable/i);
});
