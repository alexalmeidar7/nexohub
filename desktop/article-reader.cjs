"use strict";
// Reads a news page as a person would see it: opened in a hidden window of its own, without cookies, sound, videos or
// ads frames, one page at a time. Only public addresses. Returns the title, the text and the largest photo of the article.
const { pageUrl } = require("./ticker-feed.cjs");
const HEAVY = new Set(["media", "font", "ping", "webSocket", "object", "cspReport"]);
const TIMEOUT = 20_000;

/* Runs inside the page: self-contained, no outside names. */
function extractArticle() {
  const clean = value => String(value ?? "").replace(/\u00a0/g, " ").replace(/[ \t\r\f\v]+/g, " ").replace(/ *\n */g, "\n").trim();
  const meta = (...names) => { for (const name of names) { const value = clean(document.querySelector(`meta[property="${name}"],meta[name="${name}"],meta[itemprop="${name}"]`)?.getAttribute("content")); if (value) return value; } return ""; };
  const linked = [];
  const walk = value => { if (Array.isArray(value)) value.forEach(walk); else if (value && typeof value === "object") { if (/Article|BlogPosting|Report/i.test(String(value["@type"]))) linked.push(value); if (value["@graph"]) walk(value["@graph"]); if (value.mainEntity) walk(value.mainEntity); } };
  document.querySelectorAll('script[type="application/ld+json"]').forEach(node => { try { walk(JSON.parse(node.textContent)); } catch { /* not valid: ignored */ } });
  const plain = value => { const box = document.createElement("div"); box.innerHTML = String(value ?? "").replace(/<(?:script|style)[\s\S]*?<\/(?:script|style)>/gi, " ").replace(/<br\s*\/?>|<\/p>/gi, "\n"); return clean(box.textContent); };
  const outside = "nav,footer,header,aside,form,button,figcaption,script,style,noscript,[role=navigation],[role=complementary],[role=dialog],[class*=cookie i],[id*=cookie i],[class*=lgpd i],[class*=comment i],[id*=comment i],[class*=related i],[class*=relacionad i],[class*=newsletter i],[class*=breadcrumb i],[class*=share i],[class*=leia-mais i],[class*=saiba-mais i]";
  // Some systems put the whole page inside one form: that one does not count as outside.
  const useful = node => { const near = node.closest(outside); return !near || near.tagName === "FORM" && near.contains(document.querySelector("h1,article,main")) && !node.parentElement.closest(outside.replace("form,", "")); };
  const lines = root => { const out = []; root.querySelectorAll("p,h2,h3,li,blockquote").forEach(node => { if (!useful(node) || node.querySelector("p")) return; const text = clean(node.innerText ?? node.textContent); if (text.length > (node.tagName === "P" ? 1 : 24) && (node.tagName !== "LI" || !node.querySelector("a") || text.length > 90) && !out.includes(text)) out.push(text); }); return out; };
  const size = list => list.filter(text => text.length >= 40).reduce((sum, text) => sum + text.length, 0);
  let best = { root: document.body, list: [], score: 0 };
  document.querySelectorAll('[itemprop=articleBody],article,main,[role=main],#content,#conteudo,.content,.conteudo,[class*=article-body i],[class*=post-content i],[class*=entry-content i],[class*=materia i],[class*=noticia i],[class*=texto i],td').forEach(root => {
    const list = lines(root), score = size(list) * (root.matches("[itemprop=articleBody],article,[class*=content i],[class*=article-body i],[class*=materia i]") ? 1.15 : 1);
    if (score > best.score) best = { root, list, score };
  });
  if (best.score < 200) { const list = lines(document.body); if (size(list) > best.score) best = { root: document.body, list, score: size(list) }; }
  let body = best.list.join("\n\n");
  const structured = linked.map(row => plain(row.articleBody)).sort((a, b) => b.length - a.length)[0] ?? "";
  if (structured.length > 200 && best.score < 200) body = structured;
  // Old government pages keep the text loose, without paragraphs.
  if (body.length < 120) { const loose = clean((best.root ?? document.body).innerText).split("\n").map(clean).filter(text => text.length > 40); if (loose.join("").length > body.length) body = loose.join("\n\n"); }
  const heading = [...document.querySelectorAll("h1")].map(node => clean(node.innerText)).filter(text => text.length > 7).sort((a, b) => b.length - a.length)[0] ?? "";
  const title = clean(linked.map(row => row.headline).find(Boolean)) || heading || meta("og:title", "twitter:title") || clean(document.title);
  const photos = [];
  const add = (value, points) => { const raw = typeof value === "string" ? value : value?.url ?? value?.contentUrl ?? (Array.isArray(value) ? value[0]?.url ?? value[0] : ""); if (!raw || typeof raw !== "string") return; try { const url = new URL(raw, location.href); if (/^https?:$/.test(url.protocol) && !/(?:logo|favicon|sprite|placeholder|default|avatar|icone?|brasao)[^/]*$/i.test(url.pathname)) photos.push({ url: url.href, points }); } catch { /* not an address */ } };
  linked.forEach(row => add(Array.isArray(row.image) ? row.image[0] : row.image, 9e6));
  add(meta("og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"), 8e6);
  (best.root ?? document.body).querySelectorAll("img").forEach(img => { const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, ratio = w / (h || 1); if (w >= 320 && h >= 180 && ratio > .55 && ratio < 3.2 && useful(img)) add(img.currentSrc || img.src || img.dataset.src, Math.min(w * h, 7e6)); });
  photos.sort((a, b) => b.points - a.points);
  return { title, site: meta("og:site_name", "application-name"), description: meta("og:description", "twitter:description", "description"), text: body.slice(0, 40000), images: [...new Set(photos.map(photo => photo.url))].slice(0, 5) };
}

function createArticleReader({ BrowserWindow, session, timeoutMs = TIMEOUT, allows = value => pageUrl(value) !== null, settleMs = 1200 }) {
  let queue = Promise.resolve(), count = 0;
  async function read(value) {
    if (!allows(value)) return { ok: false, error: "invalid_page_url" };
    const own = session.fromPartition("article-" + ++count, { cache: false });
    own.webRequest.onBeforeRequest((details, callback) => {
      const page = /^(?:data|blob|about):/.test(details.url) || allows(details.url);
      callback({ cancel: !page || HEAVY.has(details.resourceType) || details.resourceType === "subFrame" });
    });
    own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    own.setPermissionCheckHandler?.(() => false);
    own.on("will-download", event => event.preventDefault());
    const win = new BrowserWindow({ show: false, width: 1280, height: 1600, skipTaskbar: true, focusable: false,
      webPreferences: { session: own, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false, autoplayPolicy: "document-user-activation-required" } });
    let late;
    try {
      win.webContents.setAudioMuted(true);
      win.webContents.setUserAgent(win.webContents.getUserAgent().replace(/\s(?:Electron|House[^/]*|housemix[^/]*|nexo[^/]*)\/\S+/gi, ""));
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      win.webContents.on("will-prevent-unload", event => event.preventDefault());
      let status = 0;
      win.webContents.on("did-navigate", (_event, _url, code) => { status = code; });
      const limit = new Promise(resolve => { late = setTimeout(() => resolve("late"), timeoutMs); });
      const loaded = await Promise.race([win.loadURL(value).then(() => "ok", error => (error?.code === "ERR_ABORTED" ? "ok" : "failed")), limit]);
      if (loaded === "failed" || status >= 400) return { ok: false, error: status >= 400 ? "http_" + status : "page_unavailable" };
      const run = () => win.webContents.executeJavaScriptInIsolatedWorld(991, [{ code: `(${extractArticle})()` }]);
      await new Promise(resolve => setTimeout(resolve, loaded === "late" ? 0 : settleMs));
      let found = await Promise.race([run(), new Promise(resolve => setTimeout(() => resolve(null), 5000))]);
      // Pages that write the text only after opening.
      if (found && found.text.length < 200 && loaded === "ok") { await new Promise(resolve => setTimeout(resolve, 2500)); found = await Promise.race([run(), new Promise(resolve => setTimeout(() => resolve(found), 5000))]) ?? found; }
      return found ? { ok: true, ...found } : { ok: false, error: "page_unavailable" };
    } catch (error) { return { ok: false, error: String(error?.message || error).slice(0, 120) }; }
    finally { clearTimeout(late); if (!win.isDestroyed()) win.destroy(); void own.clearStorageData().catch(() => {}); }
  }
  return value => { const work = queue.then(() => read(value)); queue = work.catch(() => {}); return work; };
}
module.exports = { createArticleReader, extractArticle };
