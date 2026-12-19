// Static candidates only. A shared import does not establish a runtime call.
import { readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import ts from "typescript";

const sources = new Map();
function scan(dir) {
  for (const file of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, file.name).replaceAll("\\", "/");
    if (file.isDirectory() && !/^(node_modules|dist|build|runtime|tests|__tests__|out|release|\.gradle|bin|obj)$/.test(file.name)) scan(path);
    if (!file.isFile() || !/\.(?:[cm]?[jt]sx?|kt|java|cs|html)$/.test(path) || /\.(test|spec|d)\./.test(path)) continue;
    sources.set(path, readFileSync(path, "utf8"));
  }
}
for (const dir of ["src", "desktop", "infra/offline-first", "supabase/functions", "firetv/native-tv",
  "firetv/app/src", "nexo-preview", "tools/NexoHubBridge", "products", "vite-plugins", "public"]) scan(dir);
const rules = {
  client: /supabase|createClient\s*[<(]/i,
  snapshot: /supabase_local_db|supabaseDatabaseSnapshot|stationParticipantesData|clientAuthAccounts/,
  auth: /\.auth\b|\/auth\/v1/,
  storage: /\.storage\b|\/storage\/v1/,
  realtime: /\.(?:channel|removeChannel|realtime)\b|postgres_changes|\/realtime\/v1/,
  functions: /\.functions\b|\/functions\/v1/,
  rpc: /\.rpc\s*\(|\/rpc\//,
  database: /(?<!Array)\.from\s*\(\s*["'`]|\/rest\/v1/,
};
const edges = new Map(), hits = new Map();
for (const [path, code] of sources) {
  const deps = new Set();
  for (const {fileName: name} of ts.preProcessFile(code, true, true).importedFiles) {
    const base = name.startsWith("@/") ? "src/" + name.slice(2) : posix.join(posix.dirname(path), name);
    for (const ext of ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", "/index.ts", "/index.tsx"]) {
      if (sources.has(base + ext)) { deps.add(base + ext); break; }
    }
  }
  edges.set(path, deps);
  const matches = {};
  code.split(/\r?\n/).forEach((line,i) => {
    if (/^\s*(?:\/\/|\*)/.test(line)) return;
    for (const [kind, rule] of Object.entries(rules)) if (rule.test(line)) (matches[kind] ??= []).push(i+1);
  });
  if (Object.keys(matches).length) hits.set(path, matches);
}
if (process.argv.includes("--modules")) {
  // Per-module aggregation. Membership is static reachability from each
  // module's entries (path ownership outside src). HMO stops at the other
  // modules' entries so a route to a Player page is not counted as HMO use.
  const modules = {
    "HMO web": {entries: ["src/main.tsx"]},
    "HMD Desktop": {entries: ["src/components/LocalHouseMixWorkspace.tsx", "src/offline-pilot.tsx", "desktop/main.cjs", "nexo-preview/main.cjs"],
      owns: p => /^(desktop|nexo-preview)\//.test(p) || (p.startsWith("infra/offline-first/") && !/gateway/i.test(p))},
    "Locutor": {entries: ["src/locutor-entry.tsx", "src/pages/Promocoes.tsx"]},
    "Player Web": {entries: ["src/pages/player/PlayerHub.tsx", "src/pages/Player.tsx", "src/pages/player/PlayerTvWelcome.tsx",
      "src/pages/PlayerApp.tsx", "src/pages/player/PlayerCatalog.tsx"]},
    "Fire TV nativa": {entries: [], owns: p => p.startsWith("firetv/")},
    "Mobile": {entries: ["src/pages/PairPage.tsx", "src/pages/mobileLivePlaylist.ts"], owns: p => p.startsWith("products/")},
    "Gateway": {entries: ["src/lib/houseMixGateway.ts"], owns: p => (p.startsWith("infra/offline-first/") && /gateway/i.test(p)) || p.startsWith("tools/")},
    "Edge functions": {entries: [], owns: p => p.startsWith("supabase/functions/")},
  };
  const boundaries = new Set(Object.entries(modules).filter(([name]) => name !== "HMO web").flatMap(([, m]) => m.entries));
  const reach = (entries, stop) => {
    const seen = new Set(entries.filter(e => { if (!sources.has(e)) throw Error("Missing entry " + e); return true; }));
    for (const path of seen) for (const dep of edges.get(path)) if (!seen.has(dep) && !stop.has(dep)) seen.add(dep);
    return seen;
  };
  const patterns = {
    tables: /(?<!(?:storage|Buffer|Array|Object|Uint8Array)\s*)\.from\s*\(\s*["'`]([A-Za-z_][\w]*)["'`]|\/rest\/v1\/([A-Za-z_]\w*)/g,
    buckets: /\.storage\s*\.from\s*\(\s*["'`]([\w-]+)["'`]|\/storage\/v1\/object\/(?:public\/|sign\/|authenticated\/|list\/)?([\w-]+)/g,
    functions: /functions\s*\.invoke\s*\(\s*["'`]([\w-]+)["'`]|\/functions\/v1\/([\w-]+)/g,
    rpcs: /\.rpc\s*\(\s*["'`]([\w]+)["'`]|\/rest\/v1\/rpc\/([\w]+)/g,
    realtime: /postgres_changes[\s\S]{0,240}?table\s*:\s*["'`]([\w]+)["'`]/g,
    auth: /\.auth\s*\.\s*(\w+)|\/auth\/v1\/(\w+)/g,
  };
  const found = new Map();
  for (const [path, code] of sources) {
    const out = {};
    for (const [kind, rule] of Object.entries(patterns)) for (const m of code.matchAll(rule)) {
      const name = m[1] ?? m[2];
      if (kind === "tables" && name === "rpc") continue;
      if (kind === "buckets" && /^(public|sign|authenticated|list)$/.test(name)) continue;
      (out[kind] ??= new Set()).add(name);
    }
    if (Object.keys(out).length) found.set(path, out);
  }
  const local = new Set();
  for (const file of readdirSync("infra/offline-first/schema")) if (file.endsWith(".sql"))
    for (const m of readFileSync(join("infra/offline-first/schema", file), "utf8").matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+(?:public\.)?(\w+)/gi)) local.add(m[1]);
  // Remote tables the station importer already copies into the local schema.
  const importer = readFileSync("infra/offline-first/api/activation-cloud.mjs", "utf8");
  const {commercialDomains, operationsDomains} = await import("../infra/offline-first/api/commercial-data.mjs");
  const imported = new Set([...importer.matchAll(/read\("(\w+)"|"[a-z-]+":"([a-z_]+)"/g)].map(m => m[1] ?? m[2])
    .concat(Object.values(commercialDomains), Object.values(operationsDomains)).filter(t => t !== "source"));
  const api = readdirSync("infra/offline-first/api").filter(f => f.endsWith(".mjs"))
    .map(f => readFileSync(join("infra/offline-first/api", f), "utf8")).join("\n");
  const routes = [...new Set([...api.matchAll(/\.(?:get|post|put|patch|delete)\(\s*["'`](\/v1\/[\w-]+)/g)].map(m => m[1]))].sort();
  const report = {};
  for (const [name, m] of Object.entries(modules)) {
    const files = new Set([...reach(m.entries, name === "HMO web" ? boundaries : new Set()), ...[...sources.keys()].filter(p => m.owns?.(p))]);
    const agg = {}, perFile = [];
    for (const path of files) {
      const hit = found.get(path);
      if (!hit) continue;
      perFile.push(path);
      for (const [kind, set] of Object.entries(hit)) for (const v of set) (agg[kind] ??= new Set()).add(v);
    }
    report[name] = {files: files.size, filesWithCloud: perFile.length,
      ...Object.fromEntries(Object.entries(agg).map(([k, v]) => [k, [...v].sort()])),
      tablesImportedLocally: [...(agg.tables ?? [])].filter(t => imported.has(t)).sort(),
      tablesRemoteOnly: [...(agg.tables ?? [])].filter(t => !imported.has(t)).sort()};
  }
  console.log(JSON.stringify({scanned: sources.size, localTables: [...local].sort(), imported: [...imported].sort(), localRoutes: routes, modules: report}, null, 2));
  process.exit(0);
}
const roots = ["src/components/LocalHouseMixWorkspace.tsx","desktop/main.cjs","infra/offline-first/api/server.mjs",
  "src/components/VmixPage.tsx","src/pages/PairPage.tsx","src/pages/player/AudioPlayerScreen.tsx","src/components/player/tv/OttInteractivity.tsx",
  "src/lib/nexoTvPairClient.ts","nexo-preview/main.cjs","src/components/CustomizableDashboard.tsx"];
const paths = {};
for (const root of roots) {
  if (!edges.has(root)) throw Error("Missing entry " + root);
  const queue = new Map([[root,[root]]]);
  for (const [path, chain] of queue) {
    for (const dep of edges.get(path)) if (!queue.has(dep)) queue.set(dep, [...chain,dep]);
  }
  paths[root] = Object.fromEntries([...queue].filter(([path]) => hits.has(path)));
}
const counts = Object.fromEntries(Object.keys(rules).map(kind => [kind,[...hits.values()].filter(hit=>hit[kind]).length]));
console.log(JSON.stringify({scanned:sources.size,counts,candidates:Object.fromEntries(hits),paths},null,2));
