"use strict";
// The Cenário Interativo as a page of this computer, for the vMix "Web Browser" input. It is the same screen of the
// House Mix: a hidden window of the program (the relay) answers what the page asks, so the data, the live channels
// and the song are the same. Only this computer can open it, and it only reads.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const PORT = 8792;
const PAGES = { "/cenario": "/cenario-tela", "/cenario-horizontal": "/cenario-tela-full" };
const READS = {
  localPrograms: new Set(["status", "list", "commercial-list", "commercial-watch", "commercial-unwatch", "watch", "unwatch", "media", "studio-scene", "studio-xml", "script-full", "script-ticker"]),
  localMusic: new Set(["status", "list", "last"]), tickerFeed: new Set(["rss", "page", "weather"]), getLocalServerStatus: null, getLocalServerDetail: null,
};
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".wasm": "application/wasm" };
/** What the page may ask the relay. Station login is always the station's own, never a password. */
function allowedCall(method, args) {
  if (method === "localPrograms" && args[0] === "login") return args.length === 2 && args[1]?.station === true && Object.keys(args[1]).length === 1;
  if (!Object.hasOwn(READS, method)) return false;
  return READS[method] === null ? args.length === 0 : READS[method].has(args[0]);
}
// Runs in the page before the House Mix code: the same bridge, by HTTP and one event stream.
const BRIDGE = String.raw`(() => {
  const id = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now(), base = location.origin;
  const post = (path, body) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", "X-House-Mix": "cenario" }, body: JSON.stringify(body) }).then(async r => { const v = await r.json(); if (!r.ok) throw new Error(v.error || "scene_unavailable"); return v.value; });
  const call = (method, ...args) => post("/ponte/chamar", { id, method, args });
  const events = new Map(), canais = new Map(); let nativo = window.BroadcastChannel;
  const ouvir = nome => cb => { let s = events.get(nome); if (!s) { events.set(nome, s = new Set()); void post("/ponte/ouvir", { id, nome }).catch(() => {}); } s.add(cb); return () => s.delete(cb); };
  window.__houseMixScene = true;
  const desktop = { isDesktop: true, localPrograms: (...a) => call("localPrograms", ...a), localMusic: (...a) => call("localMusic", ...a), tickerFeed: (...a) => call("tickerFeed", ...a), getLocalServerStatus: () => call("getLocalServerStatus"), getLocalServerDetail: () => call("getLocalServerDetail"),
    onLocalPrograms: ouvir("onLocalPrograms"), onLocalCommercial: ouvir("onLocalCommercial"), onLocalMusic: ouvir("onLocalMusic"), onLocalServerStatus: ouvir("onLocalServerStatus"), onLocalServerDetail: ouvir("onLocalServerDetail"), openExternal: async () => false };
  Object.defineProperty(window, "houseMixDesktop", { value: Object.freeze(desktop) });
  // Live channels between the windows of the House Mix reach this page too.
  window.BroadcastChannel = class extends EventTarget {
    constructor(name) { super(); this.name = String(name); this.onmessage = null; let s = canais.get(this.name); if (!s) { canais.set(this.name, s = new Set()); void post("/ponte/canal", { id, nome: this.name }).catch(() => {}); } s.add(this); }
    postMessage(data) { void post("/ponte/enviar", { id, nome: this.name, data }).catch(() => {}); for (const c of canais.get(this.name) || []) if (c !== this) setTimeout(() => c.receber(data)); }
    receber(data) { const e = new MessageEvent("message", { data }); if (this.onmessage) this.onmessage(e); this.dispatchEvent(e); }
    close() { canais.get(this.name)?.delete(this); }
  };
  const guardar = (key, value) => { const old = localStorage.getItem(key); if (old === value) return; if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); window.dispatchEvent(new StorageEvent("storage", { key, oldValue: old, newValue: value, storageArea: localStorage, url: location.href })); };
  let primeira = true;
  const ligar = () => { const s = new EventSource(base + "/ponte/eventos?id=" + id);
    s.onmessage = e => { const m = JSON.parse(e.data);
      if (m.tipo === "evento") for (const cb of events.get(m.nome) || []) try { cb(m.value); } catch (x) { console.error(x); }
      if (m.tipo === "canal") for (const c of canais.get(m.nome) || []) c.receber(m.data);
      if (m.tipo === "guardado") for (const [k, v] of Object.entries(m.itens)) guardar(k, v); };
    // The House Mix was closed and opened again: the page starts over by itself.
    s.addEventListener("ola", e => { if (primeira) { primeira = false; window.__ponte = e.data; } else if (window.__ponte !== e.data) location.reload(); }); };
  ligar();
})();`;

function createSceneServer({ dist, relay, media, port = PORT, log = () => {}, retry = 5000 }) {
  const token = randomUUID(), clients = new Map();
  let server = null, stopped = false, timer = null, index = null;
  const absolute = text => text.replace(/housemix-local:\/\/asset\//g, "/__local/").replace(/housemix:\/\/desktop\//g, "/");
  const send = (client, message, event) => { try { client.res?.write((event ? `event: ${event}\n` : "") + "data: " + (typeof message === "string" ? message : absolute(JSON.stringify(message))) + "\n\n"); } catch { /* closed */ } };
  const client = id => { if (!/^[a-zA-Z0-9-]{8,64}$/.test(id ?? "")) throw new Error("invalid_client"); let c = clients.get(id); if (!c) { if (clients.size >= 40) throw new Error("too_many_pages"); clients.set(id, c = { events: new Set(), channels: new Set(), res: null, seen: Date.now() }); } c.seen = Date.now(); return c; };
  relay.onMessage(message => { for (const c of clients.values()) {
    if (message.tipo === "guardado" || (message.tipo === "evento" && c.events.has(message.nome)) || (message.tipo === "canal" && c.channels.has(message.nome))) send(c, message);
  } });
  const body = req => new Promise((resolve, reject) => { let text = ""; req.setEncoding("utf8"); req.on("data", part => { text += part; if (text.length > 1_000_000) { reject(new Error("too_large")); req.destroy(); } }); req.on("end", () => { try { resolve(JSON.parse(text)); } catch { reject(new Error("invalid_json")); } }); req.on("error", reject); });
  async function handle(req, res) {
    const host = String(req.headers.host ?? "");
    // Another site cannot reach this page through the browser: only this address, and only our own requests.
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) { res.writeHead(403); return res.end(); }
    const url = new URL(req.url, "http://" + host), answer = (status, value) => { res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(absolute(JSON.stringify(value))); };
    if (req.method === "POST") {
      if (req.headers["x-house-mix"] !== "cenario" || (req.headers.origin && ![`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(req.headers.origin))) return answer(403, { error: "forbidden" });
      const input = await body(req), page = client(input.id);
      if (url.pathname === "/ponte/chamar") {
        if (typeof input.method !== "string" || !Array.isArray(input.args) || !allowedCall(input.method, input.args)) return answer(403, { error: "not_allowed" });
        try { return answer(200, { value: await relay.call(input.method, input.args) }); } catch (error) { return answer(503, { error: String(error?.message ?? "scene_unavailable").slice(0, 200) }); }
      }
      if (typeof input.nome !== "string" || !/^(?!sb-)[\w:.-]{1,200}$/.test(input.nome)) return answer(400, { error: "invalid_name" });
      if (url.pathname === "/ponte/ouvir" && /^onLocal[A-Za-z]+$/.test(input.nome)) { page.events.add(input.nome); await relay.call("__ouvir", [input.nome]); return answer(200, { value: true }); }
      if (url.pathname === "/ponte/canal") { page.channels.add(input.nome); await relay.call("__canal", [input.nome]); return answer(200, { value: true }); }
      if (url.pathname === "/ponte/enviar") { await relay.call("__enviar", [input.nome, input.data]); return answer(200, { value: true }); }
      return answer(404, { error: "not_found" });
    }
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }
    if (url.pathname === "/ponte/eventos") {
      const page = client(url.searchParams.get("id"));
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
      page.res = res; send(page, token, "ola");
      relay.call("__guardado", []).then(itens => send(page, { tipo: "guardado", itens }), () => {});
      const alive = setInterval(() => { try { res.write(": \n\n"); } catch { /* closed */ } }, 15_000);
      req.on("close", () => { clearInterval(alive); if (page.res === res) { page.res = null; page.seen = Date.now(); } });
      for (const [id, c] of clients) if (!c.res && Date.now() - c.seen > 600_000) clients.delete(id);
      return;
    }
    if (url.pathname === "/ponte.js") { res.writeHead(200, { "Content-Type": TYPES[".js"], "Cache-Control": "no-store" }); return res.end(BRIDGE); }
    const image = /^\/__housemix_program_media\/([a-f0-9]{64})$/.exec(url.pathname)?.[1];
    if (image || url.pathname.startsWith("/__local/")) {
      const file = await (image ? media.image(image) : media.local(decodeURIComponent(url.pathname.slice(9)))).catch(() => null);
      if (!file) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": file.mime, "Cache-Control": "private, max-age=3600" }); return res.end(file.bytes);
    }
    const page = Object.keys(PAGES).find(name => url.pathname === name || url.pathname === name + "/") ?? (Object.values(PAGES).includes(url.pathname) ? url.pathname : null);
    if (page) {
      index ??= fs.readFileSync(path.join(dist, "index.html"), "utf8").replace(/<script type="module"/, '<script src="/ponte.js"></script>\n    <script type="module"');
      res.writeHead(200, { "Content-Type": TYPES[".html"], "Cache-Control": "no-store", "Content-Security-Policy": "connect-src 'self' data: blob: https://itunes.apple.com https://api.deezer.com https://*.mzstatic.com https://*.dzcdn.net https://api.open-meteo.com https://geocoding-api.open-meteo.com https://economia.awesomeapi.com.br https://servicodados.ibge.gov.br; frame-ancestors 'none'" }); return res.end(index);
    }
    const name = decodeURIComponent(url.pathname), file = path.join(dist, name), type = TYPES[path.extname(file).toLowerCase()];
    if (!type || name.includes("\\") || name.split("/").some(part => part === ".." || part === ".") || !file.startsWith(path.join(dist, path.sep)) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": type, "Cache-Control": name.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" });
    fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
  }
  function listen() {
    if (stopped) return;
    server = http.createServer((req, res) => { handle(req, res).catch(error => { if (!res.headersSent) { res.writeHead(400, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: String(error?.message ?? "error").slice(0, 80) })); } else res.end(); }); });
    server.on("error", error => { log("scene page unavailable reason=" + (error?.code ?? "error")); server = null; timer = setTimeout(listen, retry); timer.unref?.(); });
    server.listen(port, "127.0.0.1");
  }
  listen();
  return { port, stop() { stopped = true; clearTimeout(timer); for (const c of clients.values()) try { c.res?.end(); } catch { /* closed */ } server?.closeAllConnections?.(); server?.close(); } };
}
module.exports = { createSceneServer, allowedCall, BRIDGE, PORT };
