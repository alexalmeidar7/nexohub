// Inventário estático do uso do Supabase no frontend do HMD (src/), por módulo.
// Só leitura: não conecta ao Supabase. Uma ocorrência no código não mede volume em execução.
//
//   node scripts/inventory-hmd-supabase.mjs > docs/HMD_SUPABASE_INVENTARIO.md
import {readFileSync, readdirSync} from "node:fs";
import {join} from "node:path";

const files = [];
(function scan(dir) {
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    const path = join(dir, entry.name).replaceAll("\\", "/");
    if (entry.isDirectory()) { if (!/^(__tests__|test)$/.test(entry.name)) scan(path); continue; }
    if (/\.(tsx?|jsx?)$/.test(path) && !/\.(test|spec|d)\./.test(path) && !path.endsWith("integrations/supabase/types.ts")) files.push(path);
  }
})("src");

const kinds = {
  from: /\.from\(\s*["'`]([a-z0-9_]+)["'`]/g,
  rpc: /\.rpc\(\s*["'`]([a-z0-9_]+)["'`]/g,
  storage: /\.storage\s*\.from\(\s*["'`]([a-z0-9_-]+)["'`]/g,
  auth: /\.auth\.([a-zA-Z]+)/g,
  realtime: /\.channel\(|postgres_changes|removeChannel/g,
  functions: /functions\.invoke\(\s*["'`]([a-z0-9-]+)["'`]|\/functions\/v1\/([a-z0-9-]+)/g,
};
// First match wins; the order puts specific modules before generic ones.
const modules = [
  ["Música no ar", /musica|music|nowplaying|curiosit|deezer|lyrics/i],
  ["Roteiro", /roteiro|teleprompter|script/i],
  ["Agenda", /agenda|calendar/i],
  ["Sorteios", /sorteio|draw|raffle/i],
  ["Blitz", /blitz/i],
  ["Enquetes", /enquete|poll/i],
  ["Batalhas", /batalha|battle/i],
  ["Quiz", /quiz/i],
  ["Promoções", /promo/i],
  ["Testemunhais", /testemunh/i],
  ["Logos/patrocinadores", /logo|patrocin|sponsor/i],
  ["Comercial/ADS", /comercial|cliente|ads|campaign|anunc/i],
  ["Redes sociais", /social|instagram|youtube|whatsapp|facebook/i],
  ["Site/Link Bio", /site|linkbio|link-bio|news|rss/i],
  ["vMix", /vmix|bridge|cenario|studio|tclock/i],
  ["Ticker", /ticker/i],
  ["Player/chat/audiência", /player|chat|audien|listener|ouvinte|tv/i],
  ["Relatórios", /relat|report/i],
  ["Programas/apresentadores", /programa|apresent|presenter|locutor|participante/i],
  ["Configurações", /config|settings|empresa/i],
  ["Login/sessão (parte 2)", /auth|login|session|pair/i],
];
const moduleOf = path => (modules.find(([, re]) => re.test(path)) ?? ["Outros/compartilhado"])[0];

const byModule = new Map();
for (const path of files) {
  const code = readFileSync(path, "utf8");
  const found = {};
  let total = 0;
  for (const [kind, re] of Object.entries(kinds)) {
    const names = new Set(); let count = 0;
    for (const m of code.matchAll(re)) { count++; const name = m[1] ?? m[2]; if (name) names.add(name); }
    if (count) { found[kind] = {count, names}; total += count; }
  }
  if (!total) continue;
  const name = moduleOf(path);
  if (!byModule.has(name)) byModule.set(name, []);
  byModule.get(name).push({path, found, total});
}

const order = [...modules.map(([n]) => n), "Outros/compartilhado"].filter(n => byModule.has(n));
const sum = (list, kind) => list.reduce((s, f) => s + (f.found[kind]?.count ?? 0), 0);
const names = (list, kind) => [...new Set(list.flatMap(f => [...(f.found[kind]?.names ?? [])]))].sort();
const out = [];
out.push("# Inventário do Supabase no HMD (frontend `src/`)", "",
  "Gerado por `node scripts/inventory-hmd-supabase.mjs`. Contagem estática de ocorrências no código, sem testes e sem `types.ts`; não mede chamadas em execução. O módulo é deduzido pelo caminho do arquivo.", "",
  "| Módulo | Arquivos | from | rpc | storage | auth | realtime | functions |", "|---|---:|---:|---:|---:|---:|---:|---:|");
for (const name of order) {
  const list = byModule.get(name);
  out.push(`| ${name} | ${list.length} | ${["from", "rpc", "storage", "auth", "realtime", "functions"].map(k => sum(list, k)).join(" | ")} |`);
}
const all = [...byModule.values()].flat();
out.push(`| **Total** | ${all.length} | ${["from", "rpc", "storage", "auth", "realtime", "functions"].map(k => sum(all, k)).join(" | ")} |`, "");
for (const name of order) {
  const list = byModule.get(name).sort((a, b) => b.total - a.total);
  out.push(`## ${name}`, "");
  for (const [kind, label] of [["from", "Tabelas"], ["rpc", "RPC"], ["storage", "Buckets"], ["functions", "Edge Functions"], ["auth", "Auth"]]) {
    const n = names(list, kind);
    if (n.length) out.push(`- **${label}:** ${n.map(x => "`" + x + "`").join(", ")}`);
  }
  out.push("", "| Arquivo | Ocorrências |", "|---|---:|", ...list.map(f => `| \`${f.path}\` | ${f.total} |`), "");
}
process.stdout.write(out.join("\n") + "\n");
