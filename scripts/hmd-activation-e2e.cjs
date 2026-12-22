// Mandatory 1.0.116 end-to-end test, no simulation of the chain:
// packaged House Mix Desktop.exe (ELECTRON_RUN_AS_NODE, its own app.asar code) -> packaged Provisioner.exe
// -> packaged node -> packaged API host -> real PostgreSQL 17 created by the packaged Provisioner.
// The cloud is a local test server with fake data only (never the real cloud). Only change to the packaged
// runtime copy: the two cloud bundles also accept that local http origin (reported in the output).
// Mandatory before publishing a House Mix Desktop release. Run on Windows, on a computer WITHOUT House Mix local
// data (it refuses otherwise), with ports 55433 and 8787 free:
//   set ELECTRON_RUN_AS_NODE=1
//   "<win-unpacked>\House Mix Desktop.exe" scripts\hmd-activation-e2e.cjs "<win-unpacked>" "<new empty work folder>"
// Exit code 0 only when every step passes. Afterwards the test station folder is moved into the work folder.
"use strict";
const fs = require("node:fs"), path = require("node:path"), http = require("node:http"), crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const [packaged, work] = process.argv.slice(1).filter(a => !/e2e\.cjs$/.test(a));
const asar = path.join(packaged, "resources", "app.asar", "desktop");
const { createActivation, executeWorker } = require(path.join(asar, "station-activation.cjs"));
const { startLocalApiHost } = require(path.join(asar, "local-api-host.cjs"));
const { getDesktopDeviceIdentity } = require(path.join(asar, "device-identity.cjs"));
const root = path.join(process.env.LOCALAPPDATA, "HouseMix", "OfflineFirst");
const out = { steps: [] }, step = (name, ok, extra = {}) => { out.steps.push({ name, ok, ...extra }); console.log((ok ? "PASS " : "FAIL ") + name, JSON.stringify(extra)); };
if (fs.existsSync(root) && fs.readdirSync(root).length) throw new Error("this computer already has local House Mix data: refusing");
if (fs.existsSync(work)) throw new Error("work folder exists: use a new one");
fs.mkdirSync(work, { recursive: true });
// 1. Copy of the packaged runtime; the only edit is the test cloud origin.
const runtime = path.join(work, "runtime");
try { execFileSync("robocopy", [path.join(packaged, "resources", "runtime"), runtime, "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"], { stdio: "ignore" }); } catch (e) { if (e.status >= 8) throw e; }
const server = http.createServer(), requests = [];
let delayMs = 0;
const owner = crypto.randomUUID(), station = crypto.randomUUID();
const userData = path.join(work, "userData"), device = getDesktopDeviceIdentity(userData);
const data = {
  housemix_station_primary: [{ device_id: device.deviceId }],
  empresa_config: [{ id: station, user_id: owner, nome: "Rádio Teste E2E", ativo: true }],
  user_settings: [{ user_id: owner, infomusic_excecoes: null, music_source_mode: null, music_xml_url: null }],
  programas: [{ id: crypto.randomUUID(), user_id: owner, nome: "Programa de Teste", ativo: true, selo: "data:image/png;base64,YQ==", variavel: false, dias_semana: ["Segunda"], estudio: "FM", horario_inicio: "08:00", horario_fim: "09:00", apresentadores_ids: [], created_at: "2026-01-01T00:00:00Z" },
    { id: crypto.randomUUID(), user_id: owner, nome: "Segundo Programa", ativo: true, selo: null, variavel: false, dias_semana: ["Terça"], estudio: "FM", horario_inicio: "10:00", horario_fim: "11:00", apresentadores_ids: [], created_at: "2026-01-02T00:00:00Z" }],
};
server.on("request", (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  requests.push(req.method + " " + url.pathname);
  if (req.method !== "GET") { res.writeHead(405).end(); return; }
  setTimeout(() => {
    if (url.pathname === "/auth/v1/user") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: owner, email: "operador@example.invalid", email_confirmed_at: "2026-01-01T00:00:00Z" }));
    const rows = data[url.pathname.split("/").pop()] ?? [];
    const offset = Number(url.searchParams.get("offset") ?? 0), limit = Number(url.searchParams.get("limit") ?? 1000);
    res.writeHead(200, { "content-type": "application/json", "content-range": `${offset}-${offset + limit}/${rows.length}` }).end(JSON.stringify(rows.slice(offset, offset + limit)));
  }, delayMs);
});
let host = null, hostReady = false;
const start = async () => {
  if (host) return;
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.HOUSEMIX_LOCAL_API_ENABLED;
  host = startLocalApiHost({ executablePath: path.join(runtime, "local-api-host", "HouseMix.OfflineFirst.Host.exe"), env, onLog: l => log("host " + l) });
  if (!host.configured) { host = null; return; }
  host.ready.then(() => { hostReady = true; }, e => { log("host failed " + e.code); host = null; });
};
const stop = async () => { hostReady = false; const h = host; host = null; await h?.stop(); };
const logLines = [], log = l => logLines.push(l);
const PASSWORD = "senha-nova-local-e2e";
let token = "";
const main = async () => {
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  // The three places that only accept https://<project>.supabase.co also accept this one local test origin.
  let patched = 0;
  const widen = (f, from, to) => {
    const file = path.join(runtime, "tools", f), text = fs.readFileSync(file, "utf8"), n = text.split(from).length - 1;
    if (!n) throw new Error(`test setup: guard not found in ${f}: ${from.slice(0, 60)}`);
    patched += n; fs.writeFileSync(file, text.split(from).join(to));
  };
  const guard = "/^https:\\/\\/[a-z0-9]+\\.supabase\\.co$/.test(origin)";
  widen("activate-station.mjs", guard, `(${guard}||origin===${JSON.stringify(origin)})`);
  widen("activation-cloud.cjs", guard, `(${guard}||origin===${JSON.stringify(origin)})`);
  widen("activate-station.mjs", "function storageOrigin(value) {", `function storageOrigin(value) {\n  if (value === ${JSON.stringify(origin)} || value === ${JSON.stringify(origin + "/")}) return ${JSON.stringify(origin)};`);
  fs.writeFileSync(path.join(runtime, "tools", "cloud.json"), JSON.stringify({ origin, apiKey: "sb_publishable_chave_de_teste" }));
  // Session token shaped like a Supabase one (claims only; the test cloud does not check signatures, nothing real).
  const b64 = v => Buffer.from(JSON.stringify(v)).toString("base64url");
  token = [b64({ alg: "HS256", typ: "JWT" }), b64({ sub: owner, role: "authenticated", iss: `${origin}/auth/v1`, exp: Math.floor(Date.now() / 1000) + 6 * 3600 }), "assinatura-de-teste"].join(".");
  out.runtimePatch = { originGuardsWidened: patched, cloud: "local test server, fake data" };
  // The station's chosen folders, as the wizard writes them.
  fs.mkdirSync(root, { recursive: true });
  const database = path.join(work, "HouseMix-Dados"), media = path.join(work, "HouseMix-Midias");
  fs.mkdirSync(database); fs.mkdirSync(media);
  fs.writeFileSync(path.join(root, "activation-path.json"), JSON.stringify({ owner, station, deviceId: device.deviceId, database, media }), { flag: "wx" });
  const safeStorage = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s, "utf8"), decryptString: b => b.toString("utf8") };
  const service = createActivation({ root, runtime, app: { getPath: () => userData }, dialog: { showMessageBox: async () => ({ response: 1 }) }, safeStorage,
    ready: () => hostReady, start, stop, paired: () => false, log });
  const exe = path.join(runtime, "provisioner", "HouseMix.OfflineFirst.Provisioner.exe");
  const counts = async () => (await executeWorker(exe, { action: "inventory" }, () => {}, 120000)).counts;
  const run = async password => { await service.handle(null, "start", { owner, token, password }); return (await service.status(owner)).progress; };
  const total = c => Object.values(c).reduce((a, b) => a + b, 0);

  let s = await service.status(owner);
  step("status inicial: banco novo, sem senha", s.state === "new" && s.password === false && s.activationAllowed === true && s.switchAllowed === false, { state: s.state, password: s.password, switchAllowed: s.switchAllowed });
  let p = await run(PASSWORD);
  step("senha nova + cópia completa (prepara o banco, liga, copia, confere)", p.phase === "verified", { phase: p.phase, reason: p.reason, rows: p.rows, files: p.files, ms: p.finishedAt - p.startedAt });
  // The local API writes this computer's presence and daily-usage rows by itself once it is up. Wait for that,
  // then for two identical full counts in a row, so the baseline does not race the API (every table still compared).
  const settle = async () => {
    for (let i = 0; i < 240 && !hostReady; i++) await new Promise(r => setTimeout(r, 500));
    let prev = null;
    for (let i = 0; i < 120; i++) {
      const c = await counts();
      if (hostReady && c.housemix_device_presence > 0 && c.housemix_usage_daily > 0 && JSON.stringify(c) === JSON.stringify(prev)) return c;
      prev = c; await new Promise(r => setTimeout(r, 2000));
    }
    throw new Error("test setup: local API not ready or counts not stable after the copy");
  };
  const afterCopy = await settle();
  out.baseline = { apiReady: hostReady, presence: afterCopy.housemix_device_presence, usageDaily: afterCopy.housemix_usage_daily };
  step("contagem do banco após a cópia", afterCopy.housemix_local_programs === 2 && afterCopy.local_operator_accounts === 1 && afterCopy.tenants === 1, { programas: afterCopy.housemix_local_programs, contas: afterCopy.local_operator_accounts, tenants: afterCopy.tenants, total: total(afterCopy) });
  await new Promise(r => setTimeout(r, 1500));
  s = await service.status(owner);
  step("status depois: senha existe (um campo)", s.state === "prepared" && s.password === true, { state: s.state, password: s.password });
  const before = requests.length;
  p = await run("senha-errada-e2e");
  const wrong = await counts();
  // Before the password, the app only confirms the account (user, principal computer, station): nothing is copied.
  const identityOnly = requests.slice(before).every(r => /^GET \/(auth\/v1\/user|rest\/v1\/(housemix_station_primary|empresa_config))$/.test(r));
  step("senha errada: recusada antes de copiar, banco igual", p.phase === "failed" && p.reason === "password" && identityOnly && JSON.stringify(wrong) === JSON.stringify(afterCopy), { phase: p.phase, reason: p.reason, cloudReads: requests.slice(before), sameCounts: JSON.stringify(wrong) === JSON.stringify(afterCopy) });
  p = await run(PASSWORD);
  const right = await counts();
  step("senha certa: copia e confere de novo, sem duplicar", p.phase === "verified" && right.housemix_local_programs === 2 && right.local_operator_accounts === 1, { phase: p.phase, reason: p.reason, programas: right.housemix_local_programs, total: total(right) });
  delayMs = 1500;
  const cancelled = run(PASSWORD);
  for (let i = 0; i < 120; i++) { await new Promise(r => setTimeout(r, 500)); const x = await service.status(owner); if (x.cancellable && x.progress?.phase === "source") break; }
  await service.handle(null, "cancel", { owner });
  p = await cancelled;
  delayMs = 0;
  const afterCancel = await counts();
  step("cancelamento: para a cópia, nada apagado", p.phase === "cancelled" && afterCancel.housemix_local_programs === 2 && afterCancel.local_operator_accounts === 1, { phase: p.phase, reason: p.reason, programas: afterCancel.housemix_local_programs, total: total(afterCancel) });
  p = await run(PASSWORD);
  const final = await counts();
  step("depois do cancelamento: recomeça e confere", p.phase === "verified" && JSON.stringify(final) === JSON.stringify(right), { phase: p.phase, reason: p.reason, total: total(final) });
  step("nuvem de teste: só leituras (GET)", requests.every(r => r.startsWith("GET ")), { requests: requests.length });
  const leaked = logLines.join("\n");
  step("log sem senha nem token", !leaked.includes(PASSWORD) && !leaked.includes(token) && !leaked.includes(token.split(".")[1]), { lines: logLines.length });
};
main().catch(e => step("erro inesperado", false, { error: String(e?.message ?? e), diagnostics: e?.diagnostics })).finally(async () => {
  await stop().catch(() => {});
  const pgctl = path.join(runtime, "postgres", "bin", "pg_ctl.exe"), dataDir = path.join(work, "HouseMix-Dados", "managed-postgres", "data");
  if (fs.existsSync(path.join(dataDir, "postmaster.pid"))) try { execFileSync(pgctl, ["-D", dataDir, "-m", "fast", "-w", "stop"], { stdio: "ignore" }); } catch {}
  server.close();
  // Leave this computer as it was: the test's station folder is moved into the work folder (nothing deleted).
  // Across drives (work folder on another disk than LOCALAPPDATA) a rename is impossible: copy, compare every file, then remove the source.
  if (fs.existsSync(root)) {
    const dest = path.join(work, "OfflineFirst-do-teste");
    try { fs.renameSync(root, dest); } catch (e) {
      if (e.code !== "EXDEV") throw e;
      fs.cpSync(root, dest, { recursive: true, errorOnExist: true, force: false });
      const list = d => fs.readdirSync(d, { recursive: true }).map(String).sort();
      const same = list(root).every(f => { const s = path.join(root, f), t = path.join(dest, f);
        return fs.statSync(s).isDirectory() ? fs.statSync(t).isDirectory() : fs.readFileSync(s).equals(fs.readFileSync(t)); });
      if (!same || list(root).join() !== list(dest).join()) throw new Error("copy of the test station folder differs: source kept");
      fs.rmSync(root, { recursive: true });
    }
  }
  fs.writeFileSync(path.join(work, "log.txt"), logLines.join("\n"));
  fs.writeFileSync(path.join(work, "result.json"), JSON.stringify(out, null, 1));
  console.log(out.steps.every(s => s.ok) ? "E2E: TODOS PASSARAM" : "E2E: FALHOU");
  process.exit(out.steps.every(s => s.ok) ? 0 : 1);
});
