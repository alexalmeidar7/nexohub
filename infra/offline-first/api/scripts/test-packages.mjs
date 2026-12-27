// Loads every station package of a folder into a disposable PostgreSQL on this computer, exactly as the station's
// computer does (copy, check and switch to the local mode), and says which ones pass. Nothing is changed, nothing
// leaves the computer, and no key, e-mail or password is printed.
//   node test-packages.mjs --packages <folder> --pgbin <PostgreSQL bin> [--port 55473] [--only <start of the file name>] [--skip <start of the file name>]
import postgres from "postgres";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readPackageIdentity } from "../emergency-package.mjs";
import { activateFromPackage } from "../emergency-activate.mjs";

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
const folder = path.resolve(args.packages), port = Number(args.port || 55473), suffix = process.platform === "win32" ? ".exe" : "";
const schema = fileURLToPath(new URL("../../schema/", import.meta.url));
const files = fs.readdirSync(folder).filter(name => name.endsWith(".hmpkg") && (!args.only || name.startsWith(args.only)) && (!args.skip || !name.startsWith(args.skip))).sort();
if (!files.length) { console.log("Nenhum pacote em " + folder); process.exit(3); }

// The keys stay in the text files next to the packages; each package itself says which one opens it.
const keys = new Set();
for (const dir of [folder, path.dirname(folder), ...fs.readdirSync(folder, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(folder, e.name))])
  for (const name of fs.readdirSync(dir)) {
    if (!/\.txt$/i.test(name)) continue;
    try { for (const key of fs.readFileSync(path.join(dir, name), "utf8").match(/\b[A-Za-z0-9]{5}(?:-[A-Za-z0-9]{5}){4}\b/g) ?? []) keys.add(key); } catch { /* unreadable file */ }
  }

const work = fs.mkdtempSync(path.join(os.tmpdir(), "hmd-teste-")), data = path.join(work, "pg");
const pg = (exe, list, options) => execFileSync(path.join(args.pgbin, exe + suffix), list, { stdio: "ignore", ...options });
const quiet = console.warn; console.warn = () => {};
let failures = 0;
try {
  pg("initdb", ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C"]);
  pg("pg_ctl", ["-D", data, "-o", `-p ${port} -h 127.0.0.1`, "-l", path.join(work, "pg.log"), "-w", "start"]);
  const connect = database => postgres({ host: "127.0.0.1", port, user: "postgres", database, max: 1, onnotice() {} });
  for (const [index, name] of files.entries()) {
    const file = path.join(folder, name), started = Date.now();
    let identity, key, step = "abrir";
    for (const candidate of keys) try { identity = await readPackageIdentity(file, candidate); key = candidate; break; } catch { /* another station's key */ }
    if (!identity) { failures++; console.log(`  ERRO   ${name}   nao achei a chave deste pacote`); continue; }
    const database = "teste_" + index, admin = connect("postgres");
    await admin.unsafe(`CREATE DATABASE ${database}`); await admin.end();
    const db = connect(database);
    try {
      step = "preparar";
      // Same files, in the same order, as the installer (015 and 016 belong to the reserve server).
      for (const sql of fs.readdirSync(schema).filter(n => /^\d{3}_.*\.sql$/.test(n) && !/^01[56]_/.test(n)).sort()) await db.unsafe(fs.readFileSync(path.join(schema, sql), "utf8")).simple();
      const [tenant] = await db`INSERT INTO tenants(slug,display_name,status) VALUES('radio-teste',${identity.name},'active') RETURNING id`;
      const input = { owner: identity.owner, station: identity.station, deviceId: randomUUID(), label: "teste", deviceKey: randomBytes(32).toString("base64url"),
        password: "senha-de-teste-local", media: path.join(work, "media" + index), package: { path: file, key } };
      fs.mkdirSync(input.media);
      step = "carregar";
      const copied = await activateFromPackage(db, { ...input, action: "import" }, () => {});
      step = "abrir no modo local";
      await activateFromPackage(db, { ...input, action: "activate", fingerprint: copied.fingerprint }, () => {});
      const [n] = await db`SELECT (SELECT count(*) FROM housemix_local_programs WHERE tenant_id=${tenant.id})::int AS programs,
        (SELECT count(*) FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND domain='clients')::int AS clients,
        (SELECT count(*) FROM housemix_station_media WHERE tenant_id=${tenant.id})::int AS media,
        (SELECT count(*) FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND domain='studio-images' AND NOT inactive)::int AS scenes,
        (SELECT count(*) FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND domain='studio-images' AND NOT inactive AND data->'tvs'->0->>'imagem_url' LIKE '/__housemix_program_media/%')::int AS art`;
      console.log(`  OK     ${identity.name}   ${n.programs} programas, ${n.clients} clientes, ${n.media} imagens, ${copied.deferredMedia} imagens faltando, cenarios com imagem: ${n.art} de ${n.scenes}   ${Math.round((Date.now() - started) / 1000)}s`);
    } catch (error) {
      failures++;
      const cause = [error?.message, error?.detail, error?.code, error?.constraint_name].filter(Boolean).join(" | ").replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "***").replace(/\s+/g, " ").slice(0, 300);
      console.log(`  ERRO   ${identity.name}   em ${step}: ${cause}`);
      const line = String(error?.stack ?? "").split("\n").find(text => /offline-first/.test(text)); if (line) console.log("         " + line.trim().replace(/^.*offline-first/, "offline-first").slice(0, 160));
    } finally { await db.end({ timeout: 3 }); fs.rmSync(path.join(work, "media" + index), { recursive: true, force: true }); }
  }
} finally {
  console.warn = quiet;
  try { pg("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]); } catch { /* it did not start */ }
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch { /* temporary folder left for Windows to clean */ }
}
console.log(failures ? `RESULTADO: ${failures} de ${files.length} com erro` : `RESULTADO: todos os ${files.length} pacotes carregaram`);
process.exitCode = failures ? 1 : 0;
