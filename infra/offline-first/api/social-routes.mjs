// Instagram of the station, through Nexo's site: connect, see the account, publish a photo. The permission of the
// account never comes to this computer.
import { askMaster } from "./master-sync.mjs";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i, IMAGE = /^(?:housemix:\/\/desktop)?\/__housemix_program_media\/([a-f0-9]{64})$/;
const allowed = (account, modules) => ["owner", "admin"].includes(account.role) || (modules ?? []).includes("redessociais");

export function registerSocial(app, db, authenticateDevice, resolveSession, { url, request } = {}) {
  const ask = (tenant, route, body, timeoutMs) => askMaster(db, tenant, route, body, { ...(url ? { url } : {}), ...(request ? { request } : {}), timeoutMs });
  app.post("/v1/programs/social", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const account = await resolveSession(req);
      if (!account) return res.status(401).json({ error: "invalid_local_session" });
      if (!allowed(account, req.teamModules)) return res.status(403).json({ error: "social_forbidden" });
      const { op, id, kind, caption, image } = req.body ?? {}, tenant = req.device.tenant_id;
      let answer;
      try {
        if (op === "state") answer = await ask(tenant, "ig-estado", {}, 40_000);
        else if (op === "connect") answer = await ask(tenant, "ig-conectar", {}, 20_000);
        else if (op === "disconnect") answer = await ask(tenant, "ig-desligar", {}, 20_000);
        else if (op === "publish") {
          const sha = IMAGE.exec(String(image ?? ""))?.[1];
          if (!UUID.test(id ?? "") || !["feed", "story"].includes(kind) || typeof caption !== "string" || caption.length > 2200 || !sha) return res.status(400).json({ error: "invalid_social_request" });
          const [file] = await db`SELECT content FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=${sha} AND mime LIKE 'image/%'`;
          if (!file) return res.status(404).json({ error: "social_image_missing" });
          answer = await ask(tenant, "ig-publicar", { id, tipo: kind, legenda: caption, imagem: Buffer.from(file.content).toString("base64") }, 85_000);
        } else return res.status(400).json({ error: "invalid_social_request" });
      } catch { return res.status(503).json({ error: "social_offline" }); }
      if (!answer || [401, 403].includes(answer.status)) return res.status(503).json({ error: "social_station" });
      if (answer.status !== 200 || !answer.value) return res.status(502).json({ error: "social_" + (/^[a-z_]{1,40}$/.test(answer.value?.erro ?? "") ? answer.value.erro : "site") });
      if (op === "connect" && !/^https:\/\/www\.instagram\.com\/oauth\/authorize\?/.test(answer.value.url ?? "")) return res.status(502).json({ error: "social_site" });
      return res.json(answer.value);
    } catch { if (!res.headersSent) return res.status(503).json({ error: "social_unavailable" }); }
  });
}
