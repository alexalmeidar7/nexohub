"use strict";
// Keeps the station's local server running and tells the screen, in plain words, what is happening:
// silent for the first 2 s, "Ligando o banco…" after that, an automatic repair at the first failure (or if the
// host is still stuck after 160 s: PostgreSQL itself is given up to 90 s to start or recover, and is never
// stopped while it does), then a simple failure message with the real cause kept in the log. One host at a time.

const messages = {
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
const simpleMessage = code => messages[code] ?? "O servidor local parou inesperadamente.";
// The original channel only knows these values; the detail channel carries the rest.
const legacyStatus = phase => ({ slow: "starting", recovering: "starting", repairing: "retrying", failed: "retrying" })[phase] ?? phase;
// PostgreSQL replaying its journal after an abrupt shutdown: never stopped, only waited for.
const recoveringMessage = "O banco está se recuperando de um desligamento. Isso pode levar alguns minutos.";

function createLocalRuntimeSupervisor({ startHost, repair, log = () => {}, publish = () => {}, now = () => Date.now(),
  setTimer = setTimeout, clearTimer = clearTimeout, random = () => Math.floor(Math.random() * 1000),
  slowAfterMs = 2000, repairAfterMs = 160000, recoveringRetryMs = 10000 }) {
  let host = null;
  let paused = false;
  let quitting = false;
  let failures = 0;
  let restart = null;
  let attempt = 0;
  let detail = { phase: "inactive", message: null, code: null, stages: null, actions: [], at: now() };

  const settled = new Set();
  const set = (phase, extra = {}) => {
    detail = { ...detail, phase, message: null, code: null, ...extra, at: now() };
    publish(legacyStatus(phase), { ...detail });
    if (["ready", "failed", "inactive", "stopped"].includes(phase)) for (const done of [...settled]) done();
  };
  // Resolves when the current attempt ends (ready or failed), not when the server later exits.
  const outcome = limitMs => new Promise(resolve => {
    const done = () => { settled.delete(done); clearTimer(timer); resolve(); };
    const timer = setTimer(done, limitMs);
    settled.add(done);
  });

  async function runRepair(reason) {
    set("repairing", { message: "Corrigindo o servidor local…", code: reason, actions: [] });
    log(`repair start reason=${reason}`);
    try {
      const result = await repair(message => set("repairing", { message, code: reason, actions: [...detail.actions, message] }));
      log(`repair end ok=${result.ok}${result.blocked ? ` blocked=${result.blocked}` : ""}`);
      return result;
    } catch (error) {
      log(`repair error ${error?.message ?? error}`);
      return { ok: false, actions: [] };
    }
  }

  // One start cycle: starts the host, repairs once (at the first failure, or if still stuck after 160 s) and tries again.
  async function run({ repaired = false } = {}) {
    if (quitting || paused || host) return;
    const mine = ++attempt;
    let current;
    let stuck = null;
    const armStuck = () => {
      clearTimer(stuck);
      stuck = repaired ? null : setTimer(() => {
        if (host !== current || attempt !== mine) return;
        log(`start still not ready after ${Math.round(repairAfterMs / 1000)} s`);
        void recover(current, "health_check_timeout");
      }, repairAfterMs);
    };
    let reported = false;
    try {
      current = startHost({
        onStage: (name, ms) => log(`stage ${name} ${ms}ms`),
        // The database log is still advancing: show it and give the wait a fresh window instead of repairing.
        onProgress: name => {
          if (host !== current || attempt !== mine) return;
          if (!reported) { reported = true; log(`${name} still recovering, waiting`); }
          armStuck();
          if (detail.phase !== "recovering") set("recovering", { message: recoveringMessage, code: "recovering" });
        },
        onLog: line => log(`host ${line}`),
      });
    } catch (error) {
      log(`start error ${error?.message ?? error}`);
      return fail("runtime_file_missing", repaired);
    }
    if (!current.configured) { set("inactive"); return; }
    host = current;
    const began = now();
    set("starting");
    let slow = setTimer(() => { if (host === current && detail.phase === "starting") set("slow", { message: "Ligando o banco…" }); }, slowAfterMs);
    armStuck();
    try {
      await current.ready;
      clearTimer(slow); clearTimer(stuck);
      if (host !== current) return;
      const stages = current.stages?.() ?? null;
      log(`ready ${Object.entries(stages ?? {}).map(([k, v]) => `${k}=${v}ms`).join(" ")}`);
      set("ready", { stages, actions: [] });
      const readyAt = now();
      await current.exited;
      if (host !== current) return;
      host = null;
      log("host exited after ready");
      if (now() - readyAt > 120_000) failures = 0;
      return retry("host_startup_error");
    } catch (error) {
      clearTimer(slow); clearTimer(stuck);
      if (host !== current) return; // a repair or a stop took over this attempt
      host = null;
      const code = error?.code ?? "host_startup_error";
      log(`start failed code=${code} after ${error?.elapsedMs ?? now() - began}ms${error?.reason ? ` reason=${error.reason}` : ""}`);
      for (const line of (error?.diagnostics ?? []).slice(-10)) log(`cause ${line}`);
      await current.stop?.().catch(() => {});
      return fail(code, repaired);
    }
  }

  async function recover(current, code) {
    if (host !== current) return;
    host = null;
    await current.stop?.().catch(() => {});
    return fail(code, false);
  }

  async function fail(code, repaired) {
    if (quitting || paused) return;
    if (!repaired && code !== "database_not_provisioned" && !/^runtime_/.test(code)) {
      const result = await runRepair(code);
      if (quitting || paused) return;
      if (result.ok) return run({ repaired: true });
      if (result.blocked === "recovering") return waitRecovering();
      return failed(result.blocked ?? code, result);
    }
    return failed(code);
  }

  function failed(code, result) {
    const actions = result?.actions?.map(action => action.message) ?? detail.actions;
    set("failed", { code, message: "O banco deste computador não ligou.", cause: simpleMessage(code), actions });
    schedule();
  }

  // Not a failure: the database is still working. Look again shortly, with no repair and no backoff growth.
  function waitRecovering() {
    set("recovering", { message: recoveringMessage, code: "recovering" });
    if (quitting || paused) return;
    clearTimer(restart);
    restart = setTimer(() => void run(), recoveringRetryMs);
    restart?.unref?.();
  }

  function retry() { set("retrying", { message: "Ligando o banco de novo…" }); schedule(); }

  function schedule() {
    if (quitting || paused) return;
    failures = Math.min(failures + 1, 6);
    clearTimer(restart);
    restart = setTimer(() => void run(), 1000 * 2 ** failures + random());
    restart?.unref?.();
  }

  return {
    start: () => run(),
    // "Corrigir agora": stops what is running, repairs and starts at once, with a fresh backoff.
    async repairNow() {
      clearTimer(restart);
      failures = 0;
      paused = false;
      const current = host;
      host = null;
      await current?.stop?.().catch(() => {});
      const result = await runRepair("manual");
      if (!result.ok) {
        if (result.blocked === "recovering") waitRecovering();
        else failed(result.blocked ?? "host_startup_error", result);
        return { ...detail };
      }
      const finished = outcome(20000);
      void run({ repaired: true });
      await finished;
      return { ...detail };
    },
    async stop() {
      paused = true;
      clearTimer(restart);
      const current = host;
      host = null;
      await current?.stop?.();
      set("stopped");
    },
    resume() { paused = false; return run(); },
    async quit() {
      quitting = true;
      clearTimer(restart);
      const current = host;
      host = null;
      await current?.stop?.();
    },
    active: () => Boolean(host),
    status: () => legacyStatus(detail.phase),
    detail: () => ({ ...detail }),
  };
}

module.exports = { createLocalRuntimeSupervisor, simpleMessage, legacyStatus, recoveringMessage };
