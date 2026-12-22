const { spawn } = require("node:child_process");
const { statSync } = require("node:fs");
const path = require("node:path");

function hasProvisionedDatabase(env) {
  if (!env.LOCALAPPDATA || !path.isAbsolute(env.LOCALAPPDATA)) return false;
  const credential = path.join(env.LOCALAPPDATA, "HouseMix", "OfflineFirst", "database-credential.bin");
  const file = statSync(credential, { throwIfNoEntry: false });
  return Boolean(file?.isFile() && file.size > 0);
}

// Never let a secret reach a log or the screen: connection strings, passwords, keys and tokens.
function sanitizeLogLine(value) {
  return String(value)
    .replace(/\b(?:postgres(?:ql)?|https?):\/\/[^\s'"]+/gi, m => /^https?:/i.test(m) ? m.replace(/\/\/[^/@\s]*@/, "//***@") : "postgres://***")
    .replace(/\b(password|passwd|pwd|secret|token|key|authorization|bearer)(\s*[=:]\s*|\s+)("[^"]*"|'[^']*'|[^\s,;]+)/gi, "$1$2***")
    .replace(/-----BEGIN [A-Z ]+-----[\s\S]*?(?:-----END [A-Z ]+-----|$)/g, "[chave omitida]")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .slice(0, 500);
}

// Host failure codes (HOUSEMIX_LOCAL_API_START_FAILED:<code>) and what a station operator can do about them.
const failureCodes = new Set(["windows_required", "runtime_file_missing", "runtime_directory_missing", "health_check_timeout",
  "credential_unavailable", "invalid_configuration", "database_not_provisioned", "host_startup_error",
  "postgres_start_failed", "schema_upgrade_failed", "port_in_use", "storage_unavailable"]);

function startLocalApiHost({ executablePath, env = process.env, spawnProcess = spawn, startupTimeoutMs = 150000,
  idleTimeoutMs = 100000, onStage = () => {}, onProgress = () => {}, onLog = () => {} }) {
  const setting = env.HOUSEMIX_LOCAL_API_ENABLED;
  const provisioned = process.platform === "win32" && setting === undefined && hasProvisionedDatabase(env);
  if (process.platform !== "win32" || (setting !== "true" && !provisioned)) {
    return { configured: false, ready: Promise.resolve(false), stop: async () => {} };
  }
  if (!executablePath || !path.isAbsolute(executablePath)) {
    throw new Error("The local API host executable path must be absolute.");
  }

  const runtimeRoot = path.resolve(path.dirname(executablePath), "..");
  const childEnv = {
    ...env,
    HOUSEMIX_LOCAL_API_NODE_PATH: path.join(runtimeRoot, "node", "node.exe"),
    HOUSEMIX_LOCAL_API_SCRIPT_PATH: path.join(runtimeRoot, "api", "server.mjs"),
    HOUSEMIX_LOCAL_API_WORKING_DIRECTORY: path.join(runtimeRoot, "api")
  };
  if (provisioned) {
    childEnv.HOUSEMIX_ENABLE_LOCAL_PROGRAMS ??= "true";
    childEnv.HOUSEMIX_ENABLE_LOCAL_MUSIC ??= "true";
  }
  delete childEnv.HOUSEMIX_WEATHER_DEVICE_KEY;
  const child = spawnProcess(executablePath, [], {
    windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"], env: childEnv
  });
  const exited = new Promise(resolve => {
    child.once("exit", resolve);
    child.once("error", () => resolve(null));
  });

  let settled = false;
  let timeout;
  let idle;
  let resolveReady;
  let rejectReady;
  let failure = null;
  let reason = null;
  const started = Date.now();
  const stages = {};
  const tail = [];
  const remember = line => {
    const clean = sanitizeLogLine(line).trim();
    if (!clean) return;
    tail.push(clean);
    if (tail.length > 40) tail.shift();
    onLog(clean);
  };
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  ready.catch(() => {});
  const fail = (code, message) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    clearTimeout(idle);
    const error = new Error(message);
    error.code = code;
    error.elapsedMs = Date.now() - started;
    error.diagnostics = [...tail];
    error.reason = reason;
    rejectReady(error);
  };
  // No blind wait: a reported failure or an exit ends the start at once. While the host keeps
  // reporting stages it may take its time (cold disk); silence for idleTimeoutMs is a failure.
  const touch = () => {
    clearTimeout(idle);
    idle = setTimeout(() => fail("health_check_timeout", "Local API host stopped reporting progress."), idleTimeoutMs);
  };
  touch();
  const arm = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => fail("health_check_timeout", "Local API host startup timed out."), startupTimeoutMs);
  };
  arm();
  child.once("error", () => fail("runtime_file_missing", "Local API host process could not be started."));
  child.once("exit", (code) => {
    if (!settled) fail(failure ?? (tail.some(line => /EADDRINUSE/.test(line)) ? "port_in_use" : "host_startup_error"),
      `Local API host exited before readiness (code ${code ?? "unknown"}).`);
  });
  const lines = (stream, handle) => {
    let buffer = "";
    stream?.on("data", chunk => {
      buffer += chunk.toString("utf8");
      if (buffer.length > 16384) buffer = buffer.slice(-16384);
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop();
      for (const line of parts) handle(line);
    });
  };
  lines(child.stdout, line => {
    const stage = /^HOUSEMIX_LOCAL_API_STAGE:([a-z_]+):(\d{1,7})$/.exec(line);
    if (stage) { stages[stage[1]] = Number(stage[2]); touch(); onStage(stage[1], Number(stage[2])); return; }
    // PostgreSQL still recovering: its log keeps advancing, so this is progress, not a hang. The host
    // itself gives up once the log goes quiet; until then neither timer may stop it.
    const progress = /^HOUSEMIX_LOCAL_API_PROGRESS:([a-z_]+)$/.exec(line);
    if (progress) { if (!settled) { touch(); arm(); onProgress(progress[1]); } return; }
    if (line === "HOUSEMIX_LOCAL_API_READY" && !settled) {
      settled = true;
      clearTimeout(timeout);
      clearTimeout(idle);
      resolveReady(true);
    }
  });
  lines(child.stderr, line => {
    const reported = /^HOUSEMIX_LOCAL_API_START_FAILED:([a-z_]+)$/.exec(line);
    if (reported) failure = failureCodes.has(reported[1]) ? reported[1] : "host_startup_error";
    const cause = /^HOUSEMIX_LOCAL_API_FAILURE_REASON:(.*)$/.exec(line);
    if (cause) reason = sanitizeLogLine(cause[1]).trim();
    remember(line);
    // The host reports the failure, then exits: wait only for the exit (immediate), not for a timer.
  });

  return {
    configured: true,
    ready,
    exited,
    pid: child.pid,
    stages: () => ({ ...stages, total: Date.now() - started }),
    diagnostics: () => [...tail],
    stop: async () => {
      clearTimeout(timeout);
      clearTimeout(idle);
      if (child.exitCode !== null || child.signalCode !== null) return;
      await new Promise((resolve) => {
        const forceTimer = setTimeout(() => { try { child.kill(); } catch {} resolve(); }, 5000);
        child.once("exit", () => { clearTimeout(forceTimer); resolve(); });
        try { child.stdin?.write("STOP\n"); }
        catch { try { child.kill(); } catch {} clearTimeout(forceTimer); resolve(); }
      });
    }
  };
}
// What the screen says for each failure code; the exact reason goes to the log.
const failureMessages = {
  port_in_use: "Outro programa está usando a porta do servidor local.",
  postgres_start_failed: "O banco de dados deste computador não iniciou.",
  credential_unavailable: "A senha local deste computador não pôde ser lida.",
  schema_upgrade_failed: "A atualização do banco não terminou.",
  storage_unavailable: "A pasta do banco não está acessível. Confira se o disco está conectado.",
  health_check_timeout: "O servidor local demorou demais para responder.",
  runtime_file_missing: "Faltam arquivos do servidor local. Reinstale o House Mix.",
  runtime_directory_missing: "Faltam arquivos do servidor local. Reinstale o House Mix.",
  database_not_provisioned: "O banco deste computador ainda não foi criado.",
};
const failureMessage = code => failureMessages[code] ?? "O servidor local parou inesperadamente.";
module.exports = { startLocalApiHost, hasProvisionedDatabase, sanitizeLogLine, failureMessage };
