// The separate vMix Control, inside or outside the station: the principal sends its commands to the vMix. Only to an
// address registered in the station and only to the vMix API; a command is sent once and never repeated here.
import vmix from "../../../desktop/vmix-api.cjs";
import { stationComputer } from "./station-writers.mjs";

const origin = value => { try { return new URL(/^https?:\/\//i.test(String(value).trim()) ? String(value).trim() : "http://" + String(value).trim()).origin; } catch { return null; } };
export async function vmixTarget(db, tenant, base) {
  const wanted = origin(base);
  if (!wanted) return null;
  const rows = await db`SELECT domain,data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain IN ('vmix-connections','station-settings') AND NOT inactive`;
  const known = rows.map(({ domain, data }) => domain === "vmix-connections" ? { base: data.url, username: data.username, password: data.password } : { base: data.vmix_url, username: data.vmix_user, password: data.vmix_pass });
  const found = known.find(item => item.base && origin(item.base) === wanted);
  return found ? { base: wanted, username: found.username || "", password: found.password || "" } : null;
}
export function registerVmixCommand(app, db, authenticateDevice, resolveSession, { read = vmix.fetchVmixApi, runner = vmix.createVmixRunner() } = {}) {
  app.post("/v1/programs/vmix-command", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const account = await resolveSession(req);
      if (!account) return res.status(401).json({ error: "invalid_local_session" });
      const team = String(account.user_subject ?? "").startsWith("equipe:");
      if (!stationComputer(req.device) || !["owner", "admin", "operator"].includes(account.role) || team && !req.teamModules?.includes("vmix")) return res.status(403).json({ error: "vmix_command_forbidden" });
      const { base, path, paths } = req.body ?? {}, target = await vmixTarget(db, req.device.tenant_id, base);
      if (!target) return res.status(404).json({ error: "vmix_not_registered" });
      try {
        if (Array.isArray(paths)) return res.json({ results: await runner.run(target.base, paths, target.username, target.password) });
        return res.json({ body: await read(target.base, path, target.username, target.password) });
      } catch (error) { return res.status(502).json({ error: "vmix_unreachable", message: String(error?.message ?? "").slice(0, 200) }); }
    } catch { if (!res.headersSent) return res.status(503).json({ error: "vmix_command_unavailable" }); }
  });
}
