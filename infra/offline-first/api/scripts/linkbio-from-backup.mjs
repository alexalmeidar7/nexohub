// The Link Bio pages of the old cloud, read from the backup on this computer and sent to Nexo's own site.
// The backup is restored into a disposable local PostgreSQL. Only what the public page shows leaves the computer.
//   HOUSEMIX_ADMIN_KEY=... node linkbio-from-backup.mjs --backup <folder> --storage <folder> --out <new folder> --pgbin <bin> [--url ...] [--port 55472]
import postgres from "postgres";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const argv = process.argv.slice(2), args = {};
for (let n = 0; n < argv.length; n += 2) args[argv[n].replace(/^--/, "")] = argv[n + 1];
for (const k of ["backup", "storage", "out", "pgbin"]) if (!args[k]) throw Error("missing --" + k);
const key = process.env.HOUSEMIX_ADMIN_KEY ?? "", url = args.url ?? "https://housemix.nexobrasil.net/nexo-master/index.php";
if (key.length < 40) throw Error("missing HOUSEMIX_ADMIN_KEY");
const out = path.resolve(args.out), port = String(args.port ?? 55472), data = path.join(out, "_staging"), exe = name => path.join(args.pgbin, name + (process.platform === "win32" ? ".exe" : ""));
if (fs.existsSync(out)) throw Error("--out must be a new folder");
fs.mkdirSync(out, { recursive: true });
const manage = async body => {
  const response = await fetch(url + "?r=admin", { method: "POST", headers: { "X-Admin": key }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw Error(`site ${response.status} ${value?.erro ?? ""}`);
  return value;
};
await manage({ acao: "lista" });
let db;
try {
  execFileSync(exe("initdb"), ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C"], { stdio: "ignore" });
  execFileSync(exe("pg_ctl"), ["-D", data, "-o", `-p ${port} -h 127.0.0.1`, "-l", path.join(out, "_log.txt"), "-w", "start"], { stdio: "ignore" });
  const psql = (base, extra) => spawnSync(exe("psql"), ["-X", "-q", "-h", "127.0.0.1", "-p", port, "-U", "postgres", "-d", base, "-v", "ON_ERROR_STOP=0", ...extra], { stdio: "ignore" });
  psql("postgres", ["-c", "CREATE DATABASE staging"]);
  const folder = path.join(path.resolve(args.backup), "database"), roles = path.join(folder, "roles.sql"), names = path.join(out, "_roles.sql");
  fs.writeFileSync(names, fs.existsSync(roles) ? fs.readFileSync(roles, "utf8").split(/\r?\n/).filter(l => /^(CREATE|ALTER) ROLE /.test(l)).map(l => l.replace(/PASSWORD '[^']*'/g, "")).join("\n") : "");
  psql("staging", ["-f", names]); psql("staging", ["-f", path.join(folder, "schema.sql")]);
  psql("staging", ["-c", "SET session_replication_role=replica", "-f", path.join(folder, "data.sql")]);
  db = postgres({ host: "127.0.0.1", port: Number(port), user: "postgres", database: "staging", max: 1, onnotice: () => {} });
  const has = async table => (await db`SELECT to_regclass(${"public." + table}) AS r`)[0].r !== null;
  // The driver turns dates into Date objects; the page needs the text the online tables gave.
  const rows = async (table, owner) => await has(table) ? (await db.unsafe(`SELECT to_jsonb(t) AS row FROM public."${table}" t WHERE t.user_id=$1`, [owner])).map(r => r.row) : [];
  if (!await has("link_bio_pages")) throw Error("link_bio_pages not found in the backup");
  const pages = (await db`SELECT to_jsonb(t) AS row FROM public.link_bio_pages t`).map(r => r.row);
  const root = path.resolve(args.storage), sent = new Map(), missing = [];
  const image = async (value, para) => {
    // Some records carried the whole image inside the text: it becomes a file of the site, like the others.
    const inside = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\s]+)$/.exec(typeof value === "string" ? value : "")?.[1];
    if (inside) {
      if (sent.has(value)) return sent.get(value);
      let link = "";
      if (inside.length < 5_600_000) try { link = (await manage({ acao: "imagem", base64: inside.replace(/\s/g, ""), ...(para ? { para } : {}) })).url; } catch (error) { if (!/site 400/.test(error.message)) throw error; }
      if (!link) missing.push("imagem dentro do cadastro");
      sent.set(value, link); return link;
    }
    const m = /^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/(?:public|authenticated|sign)\/([^/?#]+)\/([^?#]+)/.exec(typeof value === "string" ? value : "");
    if (!m) return value;
    const file = path.join(root, decodeURIComponent(m[1]), ...decodeURIComponent(m[2]).split("/"));
    const once = file + "|" + (para ?? "");
    if (sent.has(once)) return sent.get(once);
    let link = "";
    if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).size <= 4_000_000) try { link = (await manage({ acao: "imagem", base64: fs.readFileSync(file).toString("base64"), ...(para ? { para } : {}) })).url; } catch (error) { if (!/site 400/.test(error.message)) throw error; }
    if (!link) missing.push(path.basename(file));
    sent.set(once, link); return link;
  };
  const walk = async v => { if (typeof v === "string") return image(v); if (Array.isArray(v)) { const r = []; for (const i of v) r.push(await walk(i)); return r; } if (v && typeof v === "object") { const r = {}; for (const [k, i] of Object.entries(v)) r[k] = await walk(i); return r; } return v; };
  const only = (row, fields) => Object.fromEntries(fields.map(f => [f, row[f] ?? null])), today = new Date().toISOString().slice(0, 10);
  let good = 0;
  for (const { id: _id, created_at: _c, updated_at: _u, ...config } of pages) {
    if (!config.slug || !config.user_id) continue;
    const programas = (await rows("programas", config.user_id)).filter(p => p.ativo).map(p => only(p, ["id", "nome", "horario_inicio", "horario_fim", "dias_semana", "variavel", "data_variavel", "ativo", "apresentador_id", "apresentadores_ids", "selo"]));
    const used = new Set(programas.flatMap(p => [...(p.apresentadores_ids ?? []), p.apresentador_id]).filter(Boolean));
    const apresentadores = (await rows("apresentadores", config.user_id)).filter(p => used.has(p.id)).map(p => only(p, ["id", "nome", "foto"]));
    const patrocinadores = (await rows("logos_patrocinadores", config.user_id)).filter(p => p.programa_id && p.ativo && !p.excluido && (!p.data_final || String(p.data_final).slice(0, 10) >= today)).map(p => only(p, ["id", "nome", "logo_url", "programa_id", "data_final"]));
    const anuncios = (await rows("link_bio_ads", config.user_id)).filter(a => a.active && String(a.end_date).slice(0, 10) >= today).map(a => ({ ...only(a, ["id", "image_url", "link_url", "start_date", "end_date"]), program_ids: a.program_ids?.length ? a.program_ids : a.program_id ? [a.program_id] : [] }));
    const [company] = await rows("empresa_config", config.user_id);
    try {
      const body = await walk({ slug: config.slug, config, dados: { programas, apresentadores, patrocinadores, anuncios, empresa: { timezone: company?.timezone ?? null, telefone_participacao: company?.telefone_participacao ?? null } } });
      const answer = await manage({ acao: "linkbio", dono: config.user_id, ...body });
      console.log(`  OK      /b/${config.slug}   ${config.station_name ?? ""}${config.published ? "" : "   (nao publicada na epoca)"}${answer.mantido ? "   ja estava no ar, mantida" : ""}`);
      good++;
    } catch (error) { console.log(`  FALTOU  /b/${config.slug}   motivo: ${error.message}`); process.exitCode = 2; }
  }
  // Player channels (video, audio and catalogs) of every radio.
  if (await has("streaming_channels")) {
    const owners = (await db`SELECT user_id::text AS id,count(*)::int AS n FROM public.streaming_channels WHERE user_id IS NOT NULL GROUP BY 1 ORDER BY 1`), fields = ["id", "name", "url", "type", "active", "cover_url", "background_url", "logo_url", "numero_canal", "catalog_name", "is_hd", "is_stereo", "classificacao_etaria", "horario_inicio", "horario_fim", "descricao", "estudio", "sort_order"];
    console.log("  Canais do player:");
    for (const { id, n } of owners) {
      const [company] = await rows("empresa_config", id), nome = company?.nome ?? "radio " + id.slice(0, 8);
      try {
        const canais = [];
        for (const row of await rows("streaming_channels", id)) {
          const channel = only(row, fields);
          for (const field of ["cover_url", "background_url", "logo_url"]) channel[field] = await image(channel[field], "tv") || "";
          if (/^https?:\/\/\S+$/i.test(channel.url ?? "") && channel.name) canais.push(channel);
        }
        await manage({ acao: "canais", dono: id, nome, canais });
        const how = type => canais.filter(c => String(c.type).startsWith(type)).length;
        console.log(`  OK      ${nome}: ${how("video")} de video, ${how("audio")} de audio, ${how("catalog")} de catalogo${canais.length < n ? `   (${n - canais.length} sem endereco no backup)` : ""}`);
      } catch (error) { console.log(`  FALTOU  ${nome}   motivo: ${error.message}`); process.exitCode = 2; }
    }
  } else { console.log("  Canais do player: nao estao no backup."); process.exitCode = 2; }
  console.log(`  Paginas: ${good} de ${pages.length}. Imagens enviadas: ${[...sent.values()].filter(Boolean).length}. Imagens que faltam no backup: ${missing.length}.`);
} finally {
  await db?.end();
  try { execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { stdio: "ignore" }); } catch { /* not started */ }
  fs.rmSync(out, { recursive: true, force: true, maxRetries: 5 });
}
