"use strict";
// Diagnoses and fixes the usual reasons the station's local server does not start, without ever
// deleting or recreating the database: a port held by an old House Mix process, House Mix server
// processes left behind (crash, power loss), and a PostgreSQL that is stuck or left a stale lock.
// Foreign processes are never stopped: they are only named so the operator can act.
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const powershell = (script, timeout = 8000) => new Promise(resolve => {
  execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
    { windowsHide: true, timeout, maxBuffer: 1024 * 1024 }, (error, stdout) => resolve(error && !stdout ? "" : String(stdout)));
});
const run = (file, args, timeout = 25000) => new Promise(resolve => {
  execFile(file, args, { windowsHide: true, timeout }, (error, stdout, stderr) =>
    resolve({ code: error ? (typeof error.code === "number" ? error.code : -1) : 0, output: String(stdout) + String(stderr) }));
});
const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
const json = text => { try { const value = JSON.parse(text || "null"); return value == null ? [] : [].concat(value); } catch { return []; } };
const inside = (file, folder) => {
  if (!file || !folder) return false;
  const relative = path.relative(path.resolve(folder).toLowerCase(), path.resolve(file).toLowerCase());
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
};

function databaseFolder(root) {
  try {
    const chosen = JSON.parse(fs.readFileSync(path.join(root, "activation-path.json"), "utf8")).database;
    if (typeof chosen === "string" && path.isAbsolute(chosen)) return path.join(chosen, "managed-postgres", "data");
  } catch {}
  return path.join(root, "managed-postgres", "data");
}

// Same window the host uses: a log quiet for 30 s means PostgreSQL is no longer making progress.
const RECOVERY_QUIET_MS = 30000;

// A line that shows PostgreSQL working (redo progress, checkpoints, state changes). Refused connections
// (our own readiness checks cause them every second) and a standby's idle "waiting for WAL" are not progress.
// Same rule as ManagedPostgres.IsProgressLine (the cluster is created with --no-locale: messages in English).
const isProgressLine = line => / LOG: /.test(line) && !/waiting for WAL to become available|connection received|connection authorized/.test(line);
// Time of the last progress line in the server log (its own timestamp), or null.
function lastLogProgress(file) {
  try {
    const fd = fs.openSync(file, "r");
    try {
      const size = fs.fstatSync(fd).size, length = Math.min(size, 256 * 1024), buffer = Buffer.alloc(length);
      fs.readSync(fd, buffer, 0, length, size - length);
      const lines = buffer.toString("utf8").split(/\r?\n/).reverse();
      const line = lines.find(isProgressLine);
      const stamp = line && /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?) ([+-]\d{2})(\d{2})?\b/.exec(line);
      if (!stamp) return null;
      const at = Date.parse(`${stamp[1]}T${stamp[2]}${stamp[3]}:${stamp[4] ?? "00"}`);
      return Number.isFinite(at) ? at : null;
    } finally { fs.closeSync(fd); }
  } catch { return null; }
}

function createRuntimeRepair({ runtimeDir, root, port = 8787, postgresPort = 55433, system = {}, log = () => {}, sleep = ms => new Promise(r => setTimeout(r, ms)) }) {
  const processes = system.processes ?? (async () => json(await powershell(
    "Get-CimInstance Win32_Process -Filter \"Name='HouseMix.OfflineFirst.Host.exe' OR Name='node.exe' OR Name='postgres.exe'\" | " +
    "Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine | ConvertTo-Json -Compress")));
  const listener = system.listener ?? (async number => {
    const [owner] = json(await powershell(`$c=Get-NetTCPConnection -LocalPort ${Number(number)} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; ` +
      "if($c){Get-CimInstance Win32_Process -Filter \"ProcessId=$($c.OwningProcess)\" | Select-Object ProcessId,Name,ExecutablePath | ConvertTo-Json -Compress}"));
    return owner ?? null;
  });
  const kill = system.kill ?? (pid => run("taskkill.exe", ["/PID", String(pid), "/T", "/F"], 10000));
  const pgCtl = system.pgCtl ?? (args => run(path.join(runtimeDir, "postgres", "bin", "pg_ctl.exe"), args));
  const pgReady = system.pgReady ?? (() => run(path.join(runtimeDir, "postgres", "bin", "pg_isready.exe"), ["-h", "127.0.0.1", "-p", String(postgresPort), "-t", "3"], 6000));
  const rename = system.rename ?? ((from, to) => fs.renameSync(from, to));
  const exists = system.exists ?? (file => fs.existsSync(file));
  const readText = system.readText ?? (file => fs.readFileSync(file, "utf8"));
  const lastProgressAt = system.lastProgressAt ?? lastLogProgress;
  const now = system.now ?? (() => Date.now());

  const ours = item => {
    const exe = item.ExecutablePath ?? "";
    if (!inside(exe, runtimeDir)) return false;
    if (/HouseMix\.OfflineFirst\.Host\.exe$/i.test(exe)) return true;
    // Only the runtime's own API script: another project's server.mjs run with this node is not ours.
    const script = path.join(runtimeDir, "api", "server.mjs").replaceAll("/", "\\").toLowerCase();
    return /node\.exe$/i.test(exe) && String(item.CommandLine ?? "").replaceAll("/", "\\").toLowerCase().includes(script);
  };

  async function diagnose() {
    const list = await processes();
    const stale = list.filter(ours);
    const owner = await listener(port);
    const data = databaseFolder(root);
    const lock = path.join(data, "postmaster.pid");
    let postgres = { lock: exists(lock), running: false, responding: false, lockOwner: null };
    if (postgres.lock) {
      const pid = Number(String(readText(lock)).split(/\r?\n/)[0]);
      const process = list.find(item => Number(item.ProcessId) === pid);
      postgres.lockOwner = process?.Name ?? null;
      postgres.running = /^postgres\.exe$/i.test(process?.Name ?? "");
      postgres.responding = postgres.running && (await pgReady()).code === 0;
    }
    return { stale, portOwner: owner ? { pid: Number(owner.ProcessId), name: owner.Name, ours: ours(owner) || stale.some(item => Number(item.ProcessId) === Number(owner.ProcessId)) } : null, postgres, data };
  }

  // The server log is written next to the data folder (managed-postgres/postgres.log).
  const recovering = data => {
    const changed = lastProgressAt(path.join(path.dirname(data), "postgres.log"));
    return typeof changed === "number" && now() - changed < RECOVERY_QUIET_MS;
  };

  // Each action is reported in plain language (what the screen shows) and kept in the log.
  async function repair(report = () => {}) {
    const actions = [];
    const say = (kind, message) => { actions.push({ kind, message }); report(message); log(`repair ${kind}: ${message}`); };
    const found = await diagnose();
    for (const item of found.stale) {
      say("stale_process", "Encerrando um processo antigo do servidor que estava preso.");
      await kill(item.ProcessId);
    }
    if (found.portOwner && !found.portOwner.ours) {
      say("port_in_use", `A porta ${port} está sendo usada por outro programa (${found.portOwner.name || "desconhecido"}). Feche esse programa e tente de novo.`);
      return { ok: false, blocked: "port_in_use", owner: found.portOwner.name, actions };
    }
    const lock = path.join(found.data, "postmaster.pid");
    if (found.postgres.lock && !found.postgres.running) {
      // Power loss or crash: the lock points to a process that is gone (or to another program that
      // reused its number). It is set aside, never deleted; the data folder is not touched.
      const parked = lock + ".antigo-" + new Date().toISOString().replace(/[:.]/g, "-");
      say("stale_lock", "Liberando a trava deixada pelo desligamento inesperado do banco.");
      rename(lock, parked);
    } else if (found.postgres.running && !found.postgres.responding && recovering(found.data)) {
      // Running, not answering yet, but its log moved recently: it is replaying its journal. Stopping it now
      // would only restart that work, so it is left alone and the start is tried again later.
      say("postgres_recovering", "O banco está se recuperando; o House Mix espera ele terminar.");
      return { ok: false, blocked: "recovering", actions };
    } else if (found.postgres.running && !found.postgres.responding) {
      say("postgres_stuck", "Reiniciando o banco, que estava ligado mas sem responder.");
      const fast = await pgCtl(["-D", found.data, "-m", "fast", "-w", "-t", "15", "stop"]);
      // "immediate" is a crash-like stop: PostgreSQL replays its journal on the next start, nothing is lost.
      if (fast.code !== 0) await pgCtl(["-D", found.data, "-m", "immediate", "-w", "-t", "10", "stop"]);
    }
    if (found.stale.length) await sleep(500);
    if (!actions.length) say("retry", "Tentando ligar o banco novamente.");
    return { ok: true, actions };
  }

  return { diagnose, repair, databaseFolder: () => databaseFolder(root) };
}

module.exports = { createRuntimeRepair, databaseFolder, inside, RECOVERY_QUIET_MS, lastLogProgress, isProgressLine };
