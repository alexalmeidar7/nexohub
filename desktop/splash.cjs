"use strict";
const art = require("./splash-art.cjs");

// One short code per cause, so a photo of the screen is enough to know what happened. The full reason is in the log.
const CODES = { port_in_use: "BD-02", postgres_start_failed: "BD-03", credential_unavailable: "BD-04", schema_upgrade_failed: "BD-05", storage_unavailable: "BD-06",
  health_check_timeout: "BD-07", runtime_file_missing: "BD-08", runtime_directory_missing: "BD-08", database_not_provisioned: "BD-09" };
const shortCode = code => CODES[code] ?? "BD-01";

function splashHtml(kind) {
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>House Mix</title><style>
@font-face{font-family:M;src:url(data:font/woff2;base64,${art.font}) format("woff2");font-weight:100 900}
html,body{margin:0;overflow:hidden;background:transparent;user-select:none}body{width:750px;height:300px;position:relative;font-family:M,"Segoe UI",sans-serif;color:#fff;-webkit-app-region:drag}
img{position:absolute;inset:0;width:750px;height:300px;pointer-events:none}p{position:absolute;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#v{left:645px;top:32px;width:63px;height:27px;line-height:27px;text-align:center;font-size:12px;font-weight:500}
#k{left:54px;top:227px;max-width:640px;font-size:15px;font-weight:700;line-height:19px}#t{left:54px;top:245px;max-width:640px;font-size:14.5px;line-height:19px}
#h{left:53px;top:150px;max-width:430px;font-size:24px;font-weight:700;line-height:30px}#d{left:53px;top:181px;max-width:640px;font-size:24px;font-weight:300;line-height:30px;font-variant-numeric:tabular-nums}
#b{position:absolute;left:53px;top:216px;width:426px;height:4px;border-radius:4px;background:#ffffff26}#b i{display:block;height:4px;width:0;border-radius:4px;background:#0055ff;transition:width .25s linear}
#a{position:absolute;right:42px;bottom:32px;display:none;gap:8px;-webkit-app-region:no-drag}#a button{font:700 12.5px M,"Segoe UI",sans-serif;border:0;border-radius:999px;padding:9px 16px;background:#0055ff;color:#fff;cursor:pointer}#a button+button{background:#27304a}
#a button:focus-visible{outline:2px solid #fff;outline-offset:2px}.erro #a{display:flex}.erro #k{color:#ff9b9b}.erro #k,.erro #t{max-width:428px}.erro #t{white-space:normal;top:246px;font-size:12.5px;line-height:16px;max-height:32px}
</style><body class="${kind}"><img alt="" src="data:image/png;base64,${kind === "updating" ? art.updating : art.opening}">
${kind === "updating" ? '<p id="h"></p><p id="d" role="status"></p><div id="b"><i></i></div>' : '<p id="v"></p>'}<p id="k"></p><p id="t" role="status"></p>
<div id="a"><button id="r">Tentar de novo</button><button id="c">Fechar</button></div>
<script>const $=i=>document.getElementById(i),go=w=>{location.href="https://splash.invalid/"+w};$("r").onclick=()=>go("retry");$("c").onclick=()=>go("close");
window.show=s=>{for(const k of ["v","h","d","k","t"])if($(k)&&s[k]!==undefined)$(k).textContent=s[k];if($("b")&&s.p!==undefined)$("b").firstChild.style.width=Math.max(0,Math.min(100,s.p))+"%";document.body.classList.toggle("erro",!!s.erro)}</script></body></html>`;
}

/** A frameless 750x300 window. It only shows what it is told; nothing of the House Mix depends on it. */
function createSplash({ BrowserWindow, kind, icon, onRetry = () => {}, onClose = () => {}, onGone = () => {} }) {
  const win = new BrowserWindow({ width: 750, height: 300, useContentSize: true, frame: false, transparent: true, backgroundColor: "#00000000", hasShadow: false, resizable: false, maximizable: false, fullscreenable: false,
    show: false, center: true, title: "House Mix", icon, webPreferences: { partition: "splash", sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  let state = {}, loaded = false, closing = false;
  const paint = () => { if (loaded && !win.isDestroyed()) void win.webContents.executeJavaScript(`show(${JSON.stringify(state)})`).catch(() => {}); };
  win.webContents.on("will-navigate", (event, url) => {
    event.preventDefault();
    if (url === "https://splash.invalid/retry") onRetry(); else if (url === "https://splash.invalid/close") onClose();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("did-finish-load", () => { loaded = true; paint(); });
  win.webContents.on("render-process-gone", () => { closing = true; if (!win.isDestroyed()) win.destroy(); onGone(); });
  win.once("ready-to-show", () => { if (!win.isDestroyed()) win.show(); });
  win.on("closed", () => { if (!closing) onGone(); });
  void win.loadURL("data:text/html;charset=utf-8;base64," + Buffer.from(splashHtml(kind)).toString("base64")).catch(() => { closing = true; if (!win.isDestroyed()) win.destroy(); onGone(); });
  return {
    window: win,
    set(next) { state = { ...state, erro: false, ...next }; paint(); },
    close() { closing = true; if (!win.isDestroyed()) win.destroy(); },
  };
}

/**
 * What the opening screen says, from what is really happening. done() is called once, when the House Mix can be shown;
 * a problem keeps the screen open until it is solved, tried again or closed.
 */
function createOpening({ version, runtime = false, secondary = false, music = false, show, done, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const state = { runtime: !runtime, principal: !secondary, window: false, music: !music, problem: null, step: null };
  let finished = false, musicTimer = null, principalTimer = null, windowTimer = null;
  const finish = () => { if (finished) return; finished = true; for (const timer of [musicTimer, principalTimer, windowTimer]) clearTimer(timer); done(); };
  const problem = (k, reason, code) => { state.problem = { k, t: `${reason} Código ${code}`, code }; };
  function update() {
    if (finished) return;
    if (state.problem) return show({ v: "v. " + version, k: state.problem.k, t: state.problem.t, erro: true });
    if (state.runtime && state.principal && state.window && state.music) return finish();
    const t = !state.runtime ? state.step ?? "iniciando o banco de dados (PostgreSQL)..." : !state.principal ? "procurando o computador principal..."
      : !state.window ? "carregando as informações da rádio..." : "atualizando a música no ar...";
    if (state.runtime && state.principal && !state.window && !windowTimer) windowTimer = setTimer(() => { problem("não foi possível abrir a tela do House Mix", "A tela demorou demais para responder.", "TL-01"); update(); }, 90_000);
    // The song is the last step and never holds the opening: a station may be between songs.
    if (state.runtime && state.principal && state.window && !musicTimer) musicTimer = setTimer(() => { state.music = true; update(); }, 6000);
    show({ v: "v. " + version, k: "agora:", t, erro: false });
  }
  if (secondary) principalTimer = setTimer(() => { if (state.principal) return; problem("não encontrei o computador principal", "Confira se ele está ligado, com o House Mix aberto e na mesma rede.", "PC-01"); update(); }, 25_000);
  show({ v: "v. " + version, k: "agora:", t: "iniciando o House Mix...", erro: false });
  return {
    refresh: update,
    windowReady() { state.window = true; if (state.problem?.code === "TL-01") state.problem = null; update(); },
    principal() { state.principal = true; if (state.problem?.code === "PC-01") state.problem = null; update(); },
    song() { state.music = true; update(); },
    server(detail) {
      if (!runtime || finished) return;
      if (detail?.phase === "ready") { state.runtime = true; if (state.problem?.code.startsWith("BD-")) state.problem = null; }
      else if (detail?.phase === "failed") problem("não foi possível iniciar o banco de dados", detail.cause || "O banco parou inesperadamente.", shortCode(detail.code));
      else if (!state.runtime) {
        state.step = detail?.phase === "recovering" ? "recuperando o banco de dados depois de um desligamento..." : detail?.phase === "repairing" ? "corrigindo o banco de dados..." : null;
        // An attempt that follows a failure keeps the reason on the screen until the database really answers.
      }
      update();
    },
    retrying() { state.problem = null; update(); },
    finished: () => finished,
    finish,
  };
}

const mb = bytes => (bytes / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: bytes < 1e8 ? 1 : 0 });
/** Release notes (HTML or Markdown) in one short line. */
function notesLine(notes) {
  const text = Array.isArray(notes) ? notes.map(item => item?.note ?? "").join("\n") : String(notes ?? "");
  const lines = text.replace(/<li[^>]*>/gi, "\n- ").replace(/<[^>]+>/g, "\n").replace(/&amp;/g, "&").replace(/&(?:nbsp|#160);/g, " ").replace(/&quot;/g, '"').split(/\r?\n/).map(line => line.trim());
  const items = lines.filter(line => /^[-*•]\s+\S/.test(line)).map(line => line.replace(/^[-*•]\s+/, "").replace(/[.;]+$/, ""));
  return items.length ? items.join(", ") : "melhorias e correções";
}
const downloadState = (version, notes, progress) => ({ h: "nova versão V. " + version, p: progress?.percent ?? 0, k: "essa atualização contém:", t: notesLine(notes),
  d: progress ? `baixando ${mb(progress.transferred ?? 0)} de ${mb(progress.total ?? 0)} MB / ${Math.floor(progress.percent ?? 0)}%` : "preparando o download..." });
module.exports = { createSplash, createOpening, downloadState, notesLine, shortCode, splashHtml };
