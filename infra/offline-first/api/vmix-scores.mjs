// Points of the presenters: each press of a vMix Control button. Kept in the station's database, so the scoreboard is
// the same in every computer. The month turns at midnight of Goiânia, and the earlier months stay for the reports.
import { stationComputer } from "./station-writers.mjs";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i, ZONE = "America/Sao_Paulo";
const text = (value, max = 200) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
export function clickRow(value, now = Date.now()) {
  const at = Date.parse(value?.created_at), points = Number(value?.points ?? 1);
  if (!UUID.test(value?.id ?? "") || !Number.isFinite(at) || at > now + 86_400_000 || at < 1_577_836_800_000 || !Number.isFinite(points) || points < 0 || points > 9999) return null;
  const names = [...new Set([...(Array.isArray(value.locutores) ? value.locutores : []), value.locutor_nome].map(name => text(name, 120)).filter(Boolean))].slice(0, 12);
  return { id: value.id, created_at: new Date(at), presenters: names, points,
    data: { locutor_nome: names[0] ?? null, user_email: text(value.user_email) || null, studio_name: text(value.studio_name) || null, button_id: text(value.button_id), button_name: text(value.button_name) || "Botão",
      button_category: text(value.button_category) || "OUTROS", program_name: text(value.program_name) || null } };
}
export function registerVmixScores(app, db, authenticateDevice, resolveSession) {
  const route = (method, path, handler) => app[method](path, authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const account = await resolveSession(req);
      if (!account) return res.status(401).json({ error: "invalid_local_session" });
      return await handler(req, res, req.device.tenant_id, account);
    } catch { return res.status(503).json({ error: "vmix_scores_unavailable" }); }
  });
  route("post", "/v1/programs/vmix-clicks", async (req, res, tenant, account) => {
    if (!stationComputer(req.device) || !["owner", "admin", "operator"].includes(account.role)) return res.status(403).json({ error: "vmix_scores_forbidden" });
    const list = req.body?.rows;
    if (!Array.isArray(list) || list.length > 250) return res.status(400).json({ error: "invalid_vmix_clicks" });
    // A row that can never be saved is answered as received: it would hold the queue of that computer forever.
    for (const row of list.map(value => clickRow(value)).filter(Boolean)) await db`INSERT INTO housemix_vmix_clicks(tenant_id,id,created_at,presenters,points,data)
      VALUES(${tenant},${row.id},${row.created_at},${db.array(row.presenters)}::text[],${row.points},${db.json(row.data)}) ON CONFLICT DO NOTHING`;
    return res.json({ ok: true });
  });
  route("get", "/v1/programs/vmix-clicks", async (req, res, tenant) => {
    const from = Date.parse(req.query.from), to = Date.parse(req.query.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || to - from > 100 * 86_400_000) return res.status(400).json({ error: "invalid_vmix_period" });
    const rows = await db`SELECT id,created_at,presenters,points::float8 AS points,data FROM housemix_vmix_clicks WHERE tenant_id=${tenant} AND created_at BETWEEN ${new Date(from)} AND ${new Date(to)} ORDER BY created_at DESC LIMIT 20000`;
    return res.json({ rows: rows.map(({ data, presenters, ...row }) => ({ ...data, ...row, locutores: presenters })) });
  });
  route("get", "/v1/programs/vmix-scores", async (_req, res, tenant) => {
    const [{ month }] = await db`SELECT to_char(now() AT TIME ZONE ${ZONE},'YYYY-MM') AS month`;
    const rows = await db`SELECT to_char(c.created_at AT TIME ZONE ${ZONE},'YYYY-MM') AS month,p.name,sum(c.points)::float8 AS points,count(*)::int AS clicks
      FROM housemix_vmix_clicks c CROSS JOIN LATERAL unnest(c.presenters) AS p(name) WHERE c.tenant_id=${tenant} AND c.created_at>now()-interval '25 months' GROUP BY 1,2 ORDER BY 1 DESC,3 DESC,2`;
    return res.json({ month, rows });
  });
}
