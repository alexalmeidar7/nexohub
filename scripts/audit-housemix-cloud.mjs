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
