"use strict";
// The two programs that cut a video, inside the installer: yt-dlp reads the YouTube and FFmpeg cuts and converts. They
// run outside the screen, with low priority, so the vMix and the House Mix never wait for a render.
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { spawn } = require("node:child_process");
const exe = name => process.platform === "win32" ? name + ".exe" : name;
const DAY = 86_400_000;

function createVideoTools({ bundled, writable, node, launch = spawn, now = Date.now, log = () => {} }) {
  const running = new Set();
  const inside = name => { const file = path.join(bundled, exe(name)); return fs.existsSync(file) ? file : null; };
  // yt-dlp updates itself, so it works from a folder of this user: a copy of the one that came in the installer.
  const own = path.join(writable, exe("yt-dlp")), mark = path.join(writable, "yt-dlp.json");
  const state = () => { try { return JSON.parse(fs.readFileSync(mark, "utf8")); } catch { return {}; } };
  function reader() {
    const original = inside("yt-dlp");
    if (!original) return fs.existsSync(own) ? own : null;
    const stamp = `${fs.statSync(original).size}:${Math.round(fs.statSync(original).mtimeMs)}`;
    if (state().from !== stamp || !fs.existsSync(own)) {
      try { fs.mkdirSync(writable, { recursive: true }); fs.copyFileSync(original, own); fs.chmodSync(own, 0o755); fs.writeFileSync(mark, JSON.stringify({ from: stamp, checked: 0 })); } catch { return original; }
    }
    return own;
  }
  function run(program, args, { cwd, onLine = () => {}, onStart = () => {}, limit = 60 * 60_000, idle = 240_000, keep = false } = {}) {
    return new Promise((resolve, reject) => {
      if (!program) return reject(new Error("tools_missing"));
      const child = launch(program, args, { cwd, windowsHide: true, shell: false, stdio: ["ignore", "pipe", "pipe"] });
      let problem = "", output = "", reason = null, quiet;
      const stop = why => { reason ??= why; try { if (process.platform === "win32" && child.pid) launch("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill()); else child.kill("SIGKILL"); } catch { /* gone */ } };
      const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => stop("timeout"), idle); };
      const end = setTimeout(() => stop("timeout"), limit); alive(); running.add(stop); onStart(() => stop("cancelled"));
      if (child.pid) try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* keeps the normal one */ }
      const lines = (stream, take) => { let rest = ""; stream.setEncoding("utf8"); stream.on("data", part => { alive(); take(part); rest += part; const list = rest.split(/[\r\n]+/); rest = list.pop().slice(-16_000); for (const line of list) if (line) onLine(line); }); };
      lines(child.stdout, part => { if (keep) { output += part; if (output.length > 40_000_000) stop("too_large"); } });
      lines(child.stderr, part => { problem = (problem + part).slice(-4000); });
      const close = () => { clearTimeout(end); clearTimeout(quiet); running.delete(stop); };
      child.once("error", error => { close(); reject(new Error(error.code === "ENOENT" ? "tools_missing" : error.message)); });
      child.once("close", code => { close(); if (code === 0 && !reason) resolve(output); else { const error = new Error(reason ?? "program_failed"); error.detail = problem.trim(); reject(error); } });
    });
  }
  let updating = null;
  /** Asks yt-dlp to update itself: once a day, or at once after a failure. */
  const update = force => updating ??= (async () => {
    const program = reader(), kept = state();
    if (!program || program !== own || !inside("yt-dlp") || !force && now() - (kept.checked ?? 0) < DAY || force && now() - (kept.checked ?? 0) < 600_000) return false;
    try { fs.writeFileSync(mark, JSON.stringify({ ...kept, checked: now() })); } catch { /* asked again later */ }
    try { const text = await run(own, ["-U"], { limit: 180_000, idle: 90_000, keep: true }); return /updated yt-dlp/i.test(text); } catch (error) { log("video reader update: " + (error.detail || error.message).slice(0, 160)); return false; }
  })().finally(() => { updating = null; });
  const base = () => ["--ignore-config", "--no-warnings", "--no-js-runtimes", "--js-runtimes", "node:" + node, "--ffmpeg-location", bundled, "--retries", "5", "--socket-timeout", "20"];
  return {
    ready: () => Boolean(inside("ffmpeg") && (inside("yt-dlp") || fs.existsSync(own))),
    /** One question to the YouTube. After a failure the reader updates itself and tries once more. */
    async youtube(args, options = {}) {
      void update(false);
      if (updating) await updating;
      try { return await run(reader(), [...base(), ...args], options); }
      catch (error) {
        if (["cancelled", "tools_missing", "too_large"].includes(error.message) || !await update(true)) throw error;
        return run(reader(), [...base(), ...args], options);
      }
    },
    ffmpeg: (args, options) => run(inside("ffmpeg"), ["-hide_banner", "-nostdin", ...args], options),
    ffprobe: args => run(inside("ffprobe"), args, { limit: 60_000, keep: true }),
    stop() { for (const stop of [...running]) stop("cancelled"); },
  };
}
/** What the person reads when the YouTube refuses. */
function youtubeProblem(error) {
  const text = `${error?.message ?? ""} ${error?.detail ?? ""}`;
  if (/tools_missing/.test(text)) return "tools";
  if (/cancelled/.test(text)) return "cancelled";
  if (/confirm you.?re not a bot|HTTP Error 429|Too Many Requests/i.test(text)) return "blocked";
  if (/Private video|members-only|Sign in to confirm your age|This video is (?:not available|private)|Video unavailable|has been removed/i.test(text)) return "private";
  if (/live event will begin|is live|Premieres in|not yet finished/i.test(text)) return "live";
  if (/getaddrinfo|resolve host|Unable to connect|timed out|Network is unreachable|Failed to establish|timeout/i.test(text)) return "offline";
  if (/No space left|ENOSPC/i.test(text)) return "disk";
  return "youtube";
}
module.exports = { createVideoTools, youtubeProblem };
