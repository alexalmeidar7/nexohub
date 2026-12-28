const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http");
const { createSceneServer, allowedCall, BRIDGE } = require("./scene-server.cjs");
const get = (port, pathname, options = {}, body) => new Promise((resolve, reject) => { const r = http.request({ host: "127.0.0.1", port, path: pathname, ...options }, res => { let text = ""; res.on("data", d => { text += d; }); res.on("end", () => resolve({ status: res.statusCode, text, headers: res.headers })); }); r.on("error", reject); r.end(body); });
test("the page only reads, and never receives a password login", () => {
  for (const args of [["list"], ["media", "a"], ["login", { station: true }]]) assert.equal(allowedCall("localPrograms", args), true);
  for (const args of [["commercial-save", {}], ["login", { station: true, email: "x" }], ["login", { password: "x" }], ["__proto__"]]) assert.equal(allowedCall("localPrograms", args), false);
  assert.equal(allowedCall("sitePublish", []), false); assert.equal(allowedCall("constructor", []), false);
  new Function(BRIDGE);
});
test("serves the scene to this computer only", async t => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "dist-")), port = 18792, calls = []; let push;
  fs.writeFileSync(path.join(dist, "index.html"), '<script type="module" src="/a.js"></script>'); fs.writeFileSync(path.join(dist, "a.js"), "1"); fs.writeFileSync(path.join(dist, "segredo.txt"), "x");
  const server = createSceneServer({ dist, port, media: { image: async () => ({ mime: "image/png", bytes: Buffer.from("png") }), local: async () => null },
    relay: { onMessage: f => { push = f; }, call: async (method, args) => { calls.push([method, args]); return { foto: "housemix-local://asset/radio/a.webp" }; } } });
  t.after(() => { server.stop(); fs.rmSync(dist, { recursive: true, force: true }); });
  await new Promise(resolve => setTimeout(resolve, 200));
  const page = await get(port, "/cenario"); assert.match(page.text, /ponte\.js"><\/script>\s+<script type="module"/); assert.doesNotMatch(page.headers["content-security-policy"], /supabase/);
  assert.equal((await get(port, "/cenario", { headers: { Host: "mal.com" } })).status, 403);
  assert.equal((await get(port, "/segredo.txt")).status, 404); assert.equal((await get(port, "/a.js")).status, 200);
  const headers = { "X-House-Mix": "cenario" }, ask = (route, body, extra) => get(port, route, { method: "POST", headers: { ...headers, ...extra } }, JSON.stringify({ id: "pagina-um", ...body }));
  assert.deepEqual(JSON.parse((await ask("/ponte/chamar", { method: "localPrograms", args: ["list"] })).text), { value: { foto: "/__local/radio/a.webp" } });
  assert.equal((await ask("/ponte/chamar", { method: "localPrograms", args: ["commercial-save"] })).status, 403);
  assert.equal((await ask("/ponte/chamar", { method: "localPrograms", args: ["list"] }, { Origin: "https://mal.com" })).status, 403);
  assert.equal((await ask("/ponte/canal", { nome: "sb-x-auth-token" })).status, 400);
  assert.equal((await ask("/ponte/canal", { nome: "cenario-interativo" })).status, 200);
  const heard = await new Promise((resolve, reject) => { const r = http.get({ host: "127.0.0.1", port, path: "/ponte/eventos?id=pagina-um" }, res => { let text = ""; res.on("data", d => { text += d; if (/"canal"/.test(text)) { r.destroy(); resolve(text); } }); setTimeout(() => { push({ tipo: "canal", nome: "outro", data: 1 }); push({ tipo: "canal", nome: "cenario-interativo", data: 2 }); }, 50); }); r.on("error", () => {}); setTimeout(() => reject(new Error("silencio")), 3000).unref(); });
  assert.doesNotMatch(heard, /outro/);
});
