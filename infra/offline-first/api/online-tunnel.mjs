// House Mix Online: when the owner turns it on, the station asks Nexo's site for its own tunnel (made there, once, in
// Nexo's Cloudflare account), runs the official Cloudflare program and opens the entrance of online-access.mjs.
// Only the principal runs this. The key of the tunnel stays in memory: it is never written, logged or shown.
import { spawn as spawnProcess, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { askMaster } from "./master-sync.mjs";
import { startOnlineAccess } from "./online-access.mjs";
import { teamEmail } from "./team-access.mjs";

const sha = value => createHash("sha256").update(value).digest("hex");
const HOST = /^[a-z0-9-]{3,60}\.[a-z0-9.-]{3,80}$/;
const program = () => process.env.HOUSEMIX_TUNNEL_PATH || join(dirname(fileURLToPath(import.meta.url)), "..", "tunnel", "housemix-tunel.exe");

export function createOnlineStation(db, app, { url, request, exe = program(), port = Number(process.env.HOUSEMIX_ONLINE_PORT || 8793), spawn = spawnProcess,
  attach, onError = () => {}, retry = 60_000, quick = 5_000, settle = 45_000 } = {}) {
  let wanted = null, state = "off", reason = null, host = null, child = null, access = null, timer = null, turn = 0, stopped = false;
  const fail = why => { state = "error"; if (reason !== why) onError(why); reason = why; };
  function kill() { const old = child; child = null; if (old) { try { old.kill(); } catch { /* already gone */ } } }
  function again(ms) { clearTimeout(timer); if (stopped || !wanted) return; timer = setTimeout(() => void open(), ms); timer.unref?.(); }
  async function open() {
    const mine = ++turn, tenant = wanted;
    clearTimeout(timer); kill();
    if (!tenant || stopped) return;
    if (state !== "error") state = "starting";
    if (!existsSync(exe)) return fail("program_missing");
    let answer;
    try {
      const [station] = await db`SELECT slug FROM tenants WHERE id=${tenant}`;
      const accounts = await db`SELECT email,user_subject FROM local_operator_accounts WHERE tenant_id=${tenant} AND status='active' ORDER BY created_at LIMIT 100`;
      // The entrance page finds the station by the e-mail: the site receives only their fingerprints.
      answer = await askMaster(db, tenant, "tunel", { slug: station?.slug ?? "", emails: [...new Set(accounts.flatMap(row => [row.email, ...(String(row.user_subject).startsWith("equipe:") ? [teamEmail(row.user_subject.slice(7), station?.slug ?? "")] : [])]).map(email => sha(String(email).trim().toLowerCase())))] },
        { ...(url ? { url } : {}), ...(request ? { request } : {}), timeoutMs: 40_000 });
    } catch { answer = undefined; }
    if (mine !== turn || stopped || wanted !== tenant) return;
    const token = answer?.value?.chave;
    if (answer?.status !== 200 || typeof token !== "string" || !/^[A-Za-z0-9+/=_-]{40,2000}$/.test(token) || !HOST.test(answer.value.endereco ?? "")) {
      fail(answer === undefined ? "offline" : answer === null || answer.status === 401 || answer.status === 403 ? "station" : answer.value?.erro === "tunel_sem_chave" ? "site_key" : "site");
      return again(retry);
    }
    host = answer.value.endereco;
    // The key goes by the environment: it does not appear in the list of programs of Windows.
    const { TUNNEL_TOKEN: _old, ...env } = process.env;
    let opened = false, began = Date.now(), line = "";
    const running = spawn(exe, ["tunnel", "--no-autoupdate", "--loglevel", "info", "run"], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"], env: { ...env, TUNNEL_TOKEN: token } });
    child = running;
    const slow = setTimeout(() => { if (child === running && !opened) fail("network"); }, settle); slow.unref?.();
    running.stderr?.on("data", part => {
      line = (line + part).slice(-8192);
      if (child !== running) return;
      if (/Registered tunnel connection/.test(line)) { opened = true; state = "on"; reason = null; line = ""; }
      else if (/Unregistered tunnel connection|Lost connection/i.test(line)) line = "";
    });
    const gone = () => {
      clearTimeout(slow);
      if (child !== running) return;
      child = null;
      fail(opened ? "closed" : "network");
      again(opened && Date.now() - began > 60_000 ? quick : retry);
    };
    running.once("error", gone); running.once("exit", gone);
  }
  function begin(tenant) {
    if (wanted === tenant) return;
    wanted = tenant; state = "starting"; reason = null;
    access ??= startOnlineAccess(db, app, { port, ...(attach ? { attach } : {}), onError: error => { onError("listener_" + (error?.code ?? "error")); fail("listener"); } });
    void open();
  }
  async function end() {
    wanted = null; turn++; clearTimeout(timer); kill(); state = "off"; reason = null;
    const old = access; access = null; await old?.stop();
  }
  return {
    async start() {
      // One left running by a House Mix that was closed by force.
      if (process.platform === "win32") spawnSync("taskkill", ["/IM", "housemix-tunel.exe", "/F"], { windowsHide: true, stdio: "ignore", timeout: 10_000 });
      const [row] = await db`SELECT m.tenant_id FROM housemix_local_music_master m JOIN tenants t ON t.id=m.tenant_id WHERE m.online_enabled AND t.status='active' LIMIT 1`;
      if (row && !stopped) begin(row.tenant_id);
    },
    async status(tenant) {
      const on = wanted === tenant;
      return { enabled: on, state: on ? state : "off", reason: on ? reason : null, host: on && state === "on" ? host : null };
    },
    async set(tenant, enabled) {
      await db`INSERT INTO housemix_local_music_master(tenant_id,secret,online_enabled) VALUES(${tenant},${randomBytes(32).toString("base64url")},${enabled})
        ON CONFLICT(tenant_id) DO UPDATE SET online_enabled=excluded.online_enabled`;
      if (enabled) begin(tenant); else await end();
      return this.status(tenant);
    },
    async stop() { stopped = true; await end(); },
  };
}
