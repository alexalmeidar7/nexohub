"use strict";
// The video editor of the House Mix: the channel and its playlists, the cuts of a video and the queue that renders them
// in this computer. Everything stays here: settings, queue and history in one file, videos in the folder of the person.
const fs = require("node:fs"), path = require("node:path"), http = require("node:http"), crypto = require("node:crypto");
const { youtubeProblem } = require("./video-tools.cjs");
const VIDEO = /^[\w-]{11}$/, LIST = /^[\w-]{10,60}$/, MAX_CUT = 3600;
const KINDS = new Set([".mp4", ".mov", ".mkv", ".avi", ".wmv", ".mts", ".m2ts", ".ts", ".webm", ".m4v", ".mpg", ".mpeg"]);
const uuid = () => crypto.randomUUID();
const text = (value, max) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";

/** Any address of the YouTube: a video, a playlist or a channel. */
function readAddress(raw) {
  let url; const typed = String(raw ?? "").trim();
  if (/^@[\w.-]{3,40}$/.test(typed)) return { kind: "channel", url: "https://www.youtube.com/" + typed };
  try { url = new URL(/^https?:\/\//i.test(typed) ? typed : "https://" + typed); } catch { return null; }
  const host = url.hostname.replace(/^(?:www|m|music)\./, "");
  if (host === "youtu.be" && VIDEO.test(url.pathname.slice(1))) return { kind: "video", id: url.pathname.slice(1) };
  if (host !== "youtube.com") return null;
  const video = url.searchParams.get("v") ?? /^\/(?:live|shorts|embed)\/([\w-]{11})/.exec(url.pathname)?.[1];
  if (video && VIDEO.test(video)) return { kind: "video", id: video };
  const list = url.searchParams.get("list");
  if (list && LIST.test(list)) return { kind: "playlist", id: list };
  const channel = /^\/(@[\w.%-]{3,120}|channel\/UC[\w-]{22}|c\/[\w.%-]{1,100}|user\/[\w.-]{1,100})/.exec(url.pathname)?.[1];
  return channel ? { kind: "channel", url: "https://www.youtube.com/" + channel } : null;
}
function readCut(value) {
  const start = Math.round(Number(value?.start) * 10) / 10, end = Math.round(Number(value?.end) * 10) / 10, x = Number(value?.x ?? .5);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < .5 || end - start > MAX_CUT || end > 86_400) throw new Error("invalid_cut");
  const formats = ["9:16", "16:9"].filter(name => value.formats?.includes?.(name));
  if (!formats.length) throw new Error("invalid_format");
  return { name: text(value.name, 90) || "Corte", start, end, formats, x: Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : .5 };
}
const fileName = name => name.normalize("NFC").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").replace(/\s+/g, " ").replace(/[. ]+$/, "").slice(0, 80) || "Corte";
/** 9:16 takes a slice of the picture where the person chose; 16:9 keeps the whole picture. */
const picture = (format, x) => format === "9:16"
  ? `crop=w='min(iw,ih*9/16)':h=ih:x='(iw-min(iw,ih*9/16))*${x.toFixed(4)}':y=0,scale=1080:1920:flags=lanczos:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1`
  : "scale=1920:1080:flags=lanczos:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1";

function createVideoEditor({ directory, videos, tools, dialogs = {}, publish = () => {}, request = fetch, log = () => {}, now = Date.now, every = 1_800_000 }) {
  const file = path.join(directory, "editor.json"), temp = path.join(directory, "temporarios"), ready = path.join(directory, "prontos");
  const state = { channel: null, folder: path.join(videos, "House Mix", "Cortes"), auto: true, seen: null, queue: [], history: [], ...load() };
  for (const job of state.queue) if (job.state !== "failed") { job.state = "queued"; job.percent = 0; }
  fs.rmSync(temp, { recursive: true, force: true });
  let listing = null, working = false, stopped = false, cancel = null, timer = null, channelError = null;
  const locals = new Map(), sources = new Map(), lists = new Map();
  function load() { try { const value = JSON.parse(fs.readFileSync(file, "utf8")); return { ...value, queue: Array.isArray(value.queue) ? value.queue : [], history: Array.isArray(value.history) ? value.history : [] }; } catch { return {}; } }
  function save() { fs.mkdirSync(directory, { recursive: true }); fs.writeFileSync(file + ".tmp", JSON.stringify(state)); fs.renameSync(file + ".tmp", file); }
  const view = () => ({ ready: tools.ready(), channel: state.channel, folder: state.folder, auto: state.auto, channelError, loading: Boolean(listing), queue: state.queue.map(({ source, ...job }) => ({ ...job, title: source.title, thumb: source.thumb })),
    history: state.history.map(item => ({ ...item, missing: !fs.existsSync(item.file) })) });
  let quiet = 0;
  const tell = (often = false) => { if (often && now() - quiet < 300) return; quiet = now(); publish(view()); };

  // ---- the channel -------------------------------------------------------------------------------------------------
  const entries = raw => { const value = JSON.parse(raw); return { name: text(value.channel ?? value.uploader ?? value.title, 120), id: value.channel_id ?? value.uploader_id ?? "", title: text(value.title, 160), items: Array.isArray(value.entries) ? value.entries.filter(Boolean) : [] }; };
  const thumb = id => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  const day = item => { if (/^\d{8}$/.test(item.upload_date ?? "")) return `${item.upload_date.slice(0, 4)}-${item.upload_date.slice(4, 6)}-${item.upload_date.slice(6)}`; const at = item.timestamp ?? item.release_timestamp; return at ? new Date(at * 1000).toISOString().slice(0, 10) : null; };
  // The list of the channel only says about when; the feed of the YouTube has the right day of the newest ones.
  async function feed(kind, id) {
    const dates = new Map();
    try {
      const response = await request(`https://www.youtube.com/feeds/videos.xml?${kind}=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(12_000) });
      if (response.ok) for (const [, body] of (await response.text()).matchAll(/<entry>([\s\S]*?)<\/entry>/g)) { const video = /<yt:videoId>([\w-]{11})</.exec(body)?.[1], at = /<published>([^<]+)</.exec(body)?.[1]; if (video && at) dates.set(video, at.slice(0, 10)); }
    } catch { /* the approximate day stays */ }
    return dates;
  }
  const flat = (url, limit) => tools.youtube(["--flat-playlist", "-J", "--playlist-end", String(limit), "--extractor-args", "youtubetab:approximate_date", "--", url], { keep: true, limit: 180_000, idle: 90_000 });
  function rows(items, dates) {
    return items.filter(item => VIDEO.test(item.id ?? "") && item.live_status !== "is_upcoming").map(item => ({ id: item.id, title: text(item.title, 200) || "Vídeo", duration: Number(item.duration) || null, day: dates.get(item.id) ?? day(item), live: item.live_status === "is_live", thumb: thumb(item.id) }));
  }
  async function channel(address) {
    const found = readAddress(address);
    if (!found || found.kind === "video") throw new Error("invalid_channel");
    if (found.kind === "playlist") { const list = entries(await flat("https://www.youtube.com/playlist?list=" + found.id, 1)); state.channel = { url: null, name: list.name || list.title, id: list.id, playlists: [{ id: found.id, title: list.title }], playlist: found.id }; }
    else {
      const [uploads, playlists] = await Promise.all([flat(found.url + "/videos", 1).catch(() => flat(found.url, 1)), flat(found.url + "/playlists", 100).catch(() => null)]);
      const about = entries(uploads);
      state.channel = { url: found.url, name: about.name.replace(/ - Videos$/, "") || found.url.split("/").pop(), id: about.id, playlist: null,
        playlists: playlists ? entries(playlists).items.filter(item => LIST.test(item.id ?? "")).map(item => ({ id: item.id, title: text(item.title, 160) })) : [] };
    }
    state.seen = null; lists.clear(); save();
    return refresh();
  }
  /** The videos of the chosen playlist, or of the channel: uploads and the recorded lives together, newest first. */
  const refresh = () => listing ??= (async () => {
    const { channel: from } = state;
    if (!from) return [];
    tell();
    try {
      let found;
      if (from.playlist) { const [list, dates] = await Promise.all([flat("https://www.youtube.com/playlist?list=" + from.playlist, 60), feed("playlist_id", from.playlist)]); found = rows(entries(list).items, dates); }
      else {
        const [uploads, lives, dates] = await Promise.all([flat(from.url + "/videos", 40).catch(error => error), flat(from.url + "/streams", 40).catch(error => error), feed("channel_id", from.id)]);
        if (uploads instanceof Error && lives instanceof Error) throw uploads;
        const all = [uploads, lives].flatMap(raw => raw instanceof Error ? [] : rows(entries(raw).items, dates));
        found = [...new Map(all.map(item => [item.id, item])).values()].sort((a, b) => String(b.day ?? "").localeCompare(String(a.day ?? "")));
      }
      // The first look at a channel is not news; after it, what was not there before is.
      const key = from.playlist ?? "channel", seen = new Set(state.seen?.[key] ?? found.map(item => item.id));
      state.seen = { ...state.seen, [key]: [...new Set([...(state.seen?.[key] ?? []), ...(state.seen?.[key] ? [] : found.map(item => item.id))])].slice(-400) };
      lists.set(key, found.map(item => ({ ...item, fresh: !seen.has(item.id) })));
      channelError = null; save();
    } catch (error) { channelError = youtubeProblem(error); log("channel: " + (error.detail || error.message).slice(0, 200)); }
    return lists.get(from.playlist ?? "channel") ?? [];
  })().finally(() => { listing = null; tell(); });
  const current = () => lists.get(state.channel?.playlist ?? "channel") ?? null;
  function look(id) { const key = state.channel?.playlist ?? "channel"; if (!state.seen) return; state.seen[key] = [...new Set([...(state.seen[key] ?? []), id])].slice(-400); const list = lists.get(key); if (list) lists.set(key, list.map(item => item.id === id ? { ...item, fresh: false } : item)); save(); }
  function watch() { clearInterval(timer); timer = setInterval(() => { if (state.channel) void refresh(); }, every); timer.unref?.(); }

  // ---- the video being cut -----------------------------------------------------------------------------------------
  const remote = id => ({ kind: "youtube", id, url: "https://www.youtube.com/watch?v=" + id });
  async function openVideo(value) {
    if (value?.id) {
      if (!VIDEO.test(value.id)) throw new Error("invalid_video");
      look(value.id);
      const known = [...lists.values()].flat().find(item => item.id === value.id) ?? value;
      const source = { ...remote(value.id), title: text(known.title, 200) || "Vídeo do YouTube", thumb: thumb(value.id), duration: Number(known.duration) || null };
      return keep(source, { player: `${await address()}/youtube?v=${value.id}` });
    }
    const found = readAddress(value?.address);
    if (found?.kind !== "video") throw new Error("invalid_video");
    let about = {};
    try { about = await (await request("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + found.id), { signal: AbortSignal.timeout(8000) })).json(); } catch { /* the title is not needed to cut */ }
    return openVideo({ id: found.id, title: about.title });
  }
  async function openFile(chosen) {
    const picked = chosen ?? await dialogs.open?.();
    if (!picked) return null;
    if (!KINDS.has(path.extname(picked).toLowerCase()) || !fs.statSync(picked).isFile()) throw new Error("invalid_file");
    const about = JSON.parse(await tools.ffprobe(["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height", "-of", "json", picked]).catch(() => { throw new Error("invalid_file"); }));
    const video = about.streams?.find(item => item.codec_type === "video"), sound = about.streams?.find(item => item.codec_type === "audio");
    if (!video) throw new Error("invalid_file");
    const source = { kind: "file", file: picked, title: path.basename(picked, path.extname(picked)), thumb: null, duration: Number(about.format?.duration) || null, sound: Boolean(sound) };
    // The screen plays these; the others get a light copy, only to watch. The cut always comes from the original.
    const plays = /^\.(?:mp4|m4v|mov|webm)$/i.test(path.extname(picked)) && /^(?:h264|vp8|vp9|av1)$/.test(video.codec_name) && (!sound || /^(?:aac|mp3|opus|vorbis)$/.test(sound.codec_name));
    return keep(source, plays ? { video: await serve(picked) } : { needsCopy: true });
  }
  function keep(source, more) { const key = uuid(); sources.set(key, source); if (sources.size > 40) sources.delete(sources.keys().next().value); return { key, kind: source.kind, title: source.title, duration: source.duration, thumb: source.thumb, ...more }; }
  const sourceOf = key => { const source = sources.get(key); if (!source) throw new Error("invalid_source"); return source; };
  /** A light copy to watch: when the YouTube does not let the video play here, or for a file the screen cannot play. */
  async function copy(key) {
    const source = sourceOf(key), target = path.join(temp, uuid() + ".mp4"); fs.mkdirSync(temp, { recursive: true });
    const say = percent => publish({ copy: { key, percent } });
    try {
      if (source.kind === "youtube") await tools.youtube(["--no-playlist", "--newline", "--progress", "-f", "b[height<=480][ext=mp4]/bv*[height<=480][vcodec^=avc1]+ba[ext=m4a]/b[height<=480]", "--merge-output-format", "mp4", "-o", target, "--", source.url], { onLine: line => { const at = /\[download\]\s+(\d+(?:\.\d+)?)%/.exec(line)?.[1]; if (at) say(Math.round(at)); } });
      else await tools.ffmpeg(["-v", "error", "-progress", "pipe:1", "-nostats", "-y", "-i", source.file, "-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale=-2:480", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28", "-g", "30", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", target], { limit: 4 * 3600_000, onLine: progress(source.duration, say) });
    } catch (error) { throw new Error("copy_" + youtubeProblem(error)); }
    return { video: await serve(target) };
  }
  const progress = (seconds, say) => line => { const at = /^out_time_(?:us|ms)=(\d+)/.exec(line)?.[1]; if (at && seconds) say(Math.min(99, Math.round(at / 10_000 / seconds))); };
  /** The drawing of the sound, 4 values for each second. */
  async function wave(key) {
    const source = sourceOf(key); if (source.wave) return source.wave; if (source.sound === false) return null;
    let input = source.file, own = null; fs.mkdirSync(temp, { recursive: true });
    if (source.kind === "youtube") { own = path.join(temp, uuid()); await tools.youtube(["--no-playlist", "-f", "wa[ext=m4a]/wa/ba", "-o", own, "--", source.url], {}); input = own; }
    const raw = path.join(temp, uuid() + ".pcm");
    try {
      await tools.ffmpeg(["-v", "error", "-y", "-i", input, "-map", "0:a:0", "-ac", "1", "-ar", "2000", "-f", "s8", raw], { limit: 1_800_000 });
      const bytes = await fs.promises.readFile(raw), size = 500, peaks = [];
      for (let at = 0; at < bytes.length; at += size) { let top = 0; for (let n = at; n < Math.min(at + size, bytes.length); n++) { const value = Math.abs(bytes.readInt8(n)); if (value > top) top = value; } peaks.push(top); }
      const loud = Math.max(1, ...[...peaks].sort((a, b) => a - b).slice(-Math.ceil(peaks.length / 50)).slice(0, 1));
      return source.wave = peaks.map(value => Math.min(100, Math.round(value / loud * 100)));
    } finally { fs.rmSync(raw, { force: true }); if (own) fs.rmSync(own, { force: true }); }
  }
  /** One picture of the video at that moment, to choose the frame of the 9:16. */
  async function frame(key, at) {
    const source = sourceOf(key), second = Math.max(0, Number(at) || 0), target = path.join(temp, uuid() + ".jpg"); fs.mkdirSync(temp, { recursive: true });
    if (source.kind === "youtube" && (!source.direct || now() - source.directAt > 3_600_000)) { source.direct = (await tools.youtube(["--no-playlist", "-g", "-f", "bv*[height<=720][vcodec^=avc1]/bv*[height<=720]/b", "--", source.url], { keep: true, limit: 90_000 })).trim().split("\n")[0]; source.directAt = now(); }
    try { await tools.ffmpeg(["-v", "error", "-y", "-ss", String(second), "-i", source.direct ?? source.file, "-frames:v", "1", "-vf", "scale=-2:540", "-q:v", "4", target], { limit: 60_000 }); return "data:image/jpeg;base64," + (await fs.promises.readFile(target)).toString("base64"); }
    finally { fs.rmSync(target, { force: true }); }
  }

  // ---- the page that plays, only inside this computer ----------------------------------------------------------------
  let server = null, where = null; const secret = crypto.randomBytes(18).toString("base64url");
  const PAGE = id => `<!doctype html><meta charset="utf-8"><meta name="referrer" content="strict-origin-when-cross-origin"><style>html,body,#p{margin:0;width:100%;height:100%;background:#000;overflow:hidden}iframe{width:100%;height:100%;border:0}</style><div id="p"></div><script src="https://www.youtube.com/iframe_api"></script><script>
let p,ok=false;const say=v=>parent.postMessage({hmVideo:v},"*");setTimeout(()=>{if(!ok)say({error:"timeout"})},15000);
function onYouTubeIframeAPIReady(){p=new YT.Player("p",{videoId:"${id}",playerVars:{controls:0,disablekb:1,modestbranding:1,rel:0,playsinline:1,fs:0,iv_load_policy:3,origin:location.origin},events:{onReady(){ok=true;say({ready:true,duration:p.getDuration()});setInterval(()=>say({time:p.getCurrentTime(),duration:p.getDuration(),playing:p.getPlayerState()===1}),100)},onError(e){ok=true;say({error:String(e.data)})}}})}
addEventListener("message",e=>{const c=e.data&&e.data.hmVideo;if(!c||!p||!p.seekTo)return;if(c.seek!=null)p.seekTo(c.seek,true);if(c.play===true)p.playVideo();if(c.play===false)p.pauseVideo()});</script>`;
  async function address() {
    if (where) return where;
    server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://x"), [, key, name] = url.pathname.split("/");
      if (key !== secret || !["GET", "HEAD"].includes(req.method)) { res.writeHead(404).end(); return; }
      if (name === "youtube" && VIDEO.test(url.searchParams.get("v") ?? "")) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "strict-origin-when-cross-origin" }); res.end(PAGE(url.searchParams.get("v"))); return; }
      const target = locals.get(name); let size;
      try { size = fs.statSync(target).size; } catch { res.writeHead(404).end(); return; }
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? ""), from = range ? range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2])) : 0, to = range?.[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
      if (from > to) { res.writeHead(416, { "Content-Range": `bytes */${size}` }).end(); return; }
      res.writeHead(range ? 206 : 200, { "Content-Type": /\.webm$/i.test(target) ? "video/webm" : "video/mp4", "Accept-Ranges": "bytes", "Content-Length": to - from + 1, ...(range ? { "Content-Range": `bytes ${from}-${to}/${size}` } : {}) });
      if (req.method === "HEAD") { res.end(); return; }
      const stream = fs.createReadStream(target, { start: from, end: to }); stream.on("error", () => res.destroy()); res.on("close", () => stream.destroy()); stream.pipe(res);
    });
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    return where = `http://127.0.0.1:${server.address().port}/${secret}`;
  }
  async function serve(target) { const base = await address(), key = uuid(); locals.set(key, target); return `${base}/${key}`; }

  // ---- the queue -----------------------------------------------------------------------------------------------------
  function add(value) {
    const { wave: _wave, direct: _direct, directAt: _at, ...source } = sourceOf(value?.key), cuts = value.cuts;
    if (!Array.isArray(cuts) || !cuts.length || cuts.length > 60) throw new Error("invalid_cut");
    const jobs = cuts.map(readCut).flatMap(cut => { const group = uuid(); return cut.formats.map(format => ({ id: uuid(), group, name: cut.name, start: cut.start, end: cut.end, x: cut.x, format, state: "queued", percent: 0, step: "", created: now(), source })); });
    if (state.queue.length + jobs.length > 300) throw new Error("queue_full");
    state.queue.push(...jobs); save(); tell(); void work();
    return jobs.length;
  }
  const pieces = new Map();
  /** Only the piece of the cut comes from the YouTube, once for the two formats. Without it, the whole video. */
  async function piece(job, say) {
    if (job.source.kind === "file") { if (!fs.existsSync(job.source.file)) throw new Error("file_missing"); return { file: job.source.file, at: job.start }; }
    const kept = pieces.get(job.group); if (kept && fs.existsSync(kept.file)) return kept;
    const whole = pieces.get(job.source.id); if (whole && fs.existsSync(whole.file)) return { file: whole.file, at: job.start };
    fs.mkdirSync(temp, { recursive: true });
    const args = ["--no-playlist", "--newline", "--progress", "-f", "bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b", "--merge-output-format", "mkv"], length = job.end - job.start;
    const lines = line => { const at = /\[download\]\s+(\d+(?:\.\d+)?)%/.exec(line)?.[1], clock = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line); if (at) say(Number(at)); else if (clock) say(Math.min(99, (clock[1] * 3600 + clock[2] * 60 + Number(clock[3])) / length * 100)); };
    const options = { onLine: lines, onStart: stop => { cancel = stop; } }, part = path.join(temp, uuid() + ".mkv");
    try {
      await tools.youtube([...args, "--download-sections", `*${job.start}-${job.end}`, "--force-keyframes-at-cuts", "-o", part, "--", job.source.url], options);
      if (!(await sound(part, length))) throw new Error("piece_incomplete");
      const result = { file: part, at: 0 }; pieces.set(job.group, result); return result;
    } catch (error) {
      fs.rmSync(part, { force: true });
      if (error.message === "cancelled" || ["private", "tools", "offline", "disk", "live"].includes(youtubeProblem(error))) throw error;
      log("piece: " + (error.detail || error.message).slice(0, 200));
    }
    const full = path.join(temp, uuid() + ".mkv");
    await tools.youtube([...args, "-o", full, "--", job.source.url], { ...options, limit: 4 * 3600_000 });
    pieces.set(job.source.id, { file: full, at: 0 });
    return { file: full, at: job.start };
  }
  /** Picture and sound are really there, with the length of the cut. */
  async function sound(target, length) {
    try { const about = JSON.parse(await tools.ffprobe(["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", target])), kinds = about.streams.map(item => item.codec_type);
      return kinds.includes("video") && kinds.includes("audio") && Math.abs(Number(about.format.duration) - length) < Math.max(3, length * .05); } catch { return false; }
  }
  function destination(job) {
    const folder = state.auto ? state.folder : ready; fs.mkdirSync(folder, { recursive: true });
    const name = `${fileName(job.name)} ${job.format.replace(":", "x")}`;
    for (let n = 1; ; n++) { const target = path.join(folder, `${name}${n > 1 ? ` (${n})` : ""}.mp4`); if (!fs.existsSync(target)) return target; }
  }
  async function render(job) {
    const youtube = job.source.kind === "youtube", share = youtube ? 50 : 0;
    const say = (step, percent) => { job.step = step; job.percent = Math.min(99, Math.round(percent)); tell(true); };
    say(youtube ? "download" : "render", 0);
    const from = await piece(job, percent => say("download", percent / 100 * share)), length = job.end - job.start, part = path.join(temp, uuid() + ".mp4"); fs.mkdirSync(temp, { recursive: true });
    await tools.ffmpeg(["-v", "error", "-progress", "pipe:1", "-nostats", "-y", "-ss", String(from.at), "-i", from.file, "-t", String(length), "-map", "0:v:0", "-map", "0:a:0?", "-vf", picture(job.format, job.x), "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-af", "aresample=async=1:first_pts=0", "-movflags", "+faststart", part], { limit: 6 * 3600_000, onStart: stop => { cancel = stop; }, onLine: progress(length, percent => say("render", share + percent * (100 - share) / 100)) });
    const size = (await fs.promises.stat(part)).size;
    if (!size || youtube && !await sound(part, length)) throw new Error("render_incomplete");
    const target = destination(job);
    await fs.promises.rename(part, target).catch(async error => { if (error.code !== "EXDEV") throw error; await fs.promises.copyFile(part, target); await fs.promises.rm(part); });
    state.history.unshift({ id: job.id, name: job.name, format: job.format, title: job.source.title, thumb: job.source.thumb, seconds: Math.round(length), size, at: now(), file: target });
    state.history = state.history.slice(0, 300);
  }
  async function work() {
    if (working || stopped) return;
    working = true;
    try {
      for (let job; !stopped && (job = state.queue.find(item => item.state === "queued"));) {
        job.state = "working"; cancel = null; tell();
        try { await render(job); state.queue = state.queue.filter(item => item !== job); }
        catch (error) {
          if (stopped) return;
          if (error.message === "cancelled") state.queue = state.queue.filter(item => item !== job);
          else { job.state = "failed"; job.reason = ["file_missing", "render_incomplete"].includes(error.message) ? error.message : youtubeProblem(error); job.percent = 0; log("render: " + (error.detail || error.message).slice(0, 300)); }
        }
        if (!state.queue.some(item => item.state === "queued" && item.group === job.group)) { const own = pieces.get(job.group); if (own) { pieces.delete(job.group); fs.rmSync(own.file, { force: true }); } }
        if (!state.queue.some(item => item.state === "queued" && item.source.id === job.source.id)) { const own = pieces.get(job.source.id); if (own) { pieces.delete(job.source.id); fs.rmSync(own.file, { force: true }); } }
        save(); tell();
      }
    } finally { working = false; }
  }
  const done = id => { const item = state.history.find(entry => entry.id === id); if (!item) throw new Error("not_found"); return item; };
  return {
    start() { watch(); if (state.channel) void refresh(); void work(); },
    async run(operation, value) {
      switch (operation) {
        case "state": return view();
        case "channel": await channel(value); return { state: view(), videos: current() };
        case "forget-channel": state.channel = null; state.seen = null; lists.clear(); channelError = null; save(); return view();
        case "playlist": { if (!state.channel) throw new Error("invalid_channel"); if (value !== null && !state.channel.playlists.some(item => item.id === value)) throw new Error("invalid_channel"); state.channel.playlist = value; save(); if (listing) await listing; return { state: view(), videos: current() ?? await refresh() }; }
        case "videos": return { state: view(), videos: value === "refresh" || !current() ? await refresh() : current() };
        case "open": return openVideo(value);
        case "open-file": return openFile();
        case "copy": return copy(value);
        case "wave": return wave(value).catch(() => null);
        case "frame": return frame(value?.key, value?.at).catch(() => null);
        case "render": return add(value);
        case "retry": { const job = state.queue.find(item => item.id === value); if (job?.state === "failed") { job.state = "queued"; job.reason = undefined; save(); tell(); void work(); } return true; }
        case "cancel": { const job = state.queue.find(item => item.id === value); if (!job) return false; if (job.state === "working") { if (!cancel) return false; cancel(); } else { state.queue = state.queue.filter(item => item !== job); save(); tell(); } return true; }
        case "folder": { const picked = await dialogs.folder?.(state.folder); if (picked) { state.folder = picked; save(); tell(); } return view(); }
        case "auto": state.auto = value === true; save(); tell(); return view();
        case "show": dialogs.show?.(done(value).file); return true;
        case "save": { const item = done(value), target = await dialogs.save?.(path.basename(item.file)); if (!target) return false; await fs.promises.copyFile(item.file, target); return true; }
        // Only leaves the list: the video of the person stays in the folder.
        case "forget": state.history = state.history.filter(item => item.id !== value); save(); tell(); return true;
        default: throw new Error("invalid_video_operation");
      }
    },
    openFile, stop() { stopped = true; clearInterval(timer); tools.stop(); server?.close(); server?.closeAllConnections?.(); save(); fs.rmSync(temp, { recursive: true, force: true }); },
  };
}
module.exports = { createVideoEditor, readAddress, readCut, fileName, picture };
