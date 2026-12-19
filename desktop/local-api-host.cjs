const { spawn } = require("node:child_process");
const { statSync } = require("node:fs");
const path = require("node:path");

function hasProvisionedDatabase(env) {
  if (!env.LOCALAPPDATA || !path.isAbsolute(env.LOCALAPPDATA)) return false;
  const credential = path.join(env.LOCALAPPDATA, "HouseMix", "OfflineFirst", "database-credential.bin");
  const file = statSync(credential, { throwIfNoEntry: false });
  return Boolean(file?.isFile() && file.size > 0);
}

function startLocalApiHost({ executablePath, env = process.env, spawnProcess = spawn, startupTimeoutMs = 55000 }) {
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
  let stdoutBuffer = "";
  let timeout;
  let resolveReady;
  let rejectReady;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  const fail = (error) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    rejectReady(error);
  };
  timeout = setTimeout(() => fail(new Error("Local API host startup timed out.")), startupTimeoutMs);
  child.once("error", () => fail(new Error("Local API host process could not be started.")));
  child.once("exit", (code) => {
    if (!settled) fail(new Error(`Local API host exited before readiness (code ${code ?? "unknown"}).`));
  });
  child.stdout?.on("data", (chunk) => {
    stdoutBuffer += chunk.toString("utf8");
    if (stdoutBuffer.length > 4096) stdoutBuffer = stdoutBuffer.slice(-4096);
    if (stdoutBuffer.split(/\r?\n/).includes("HOUSEMIX_LOCAL_API_READY") && !settled) {
      settled = true;
      clearTimeout(timeout);
      resolveReady(true);
    }
  });
  child.stderr?.on("data", () => {});

  return {
    configured: true,
    ready,
    exited,
    stop: async () => {
      clearTimeout(timeout);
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
module.exports = { startLocalApiHost, hasProvisionedDatabase };
