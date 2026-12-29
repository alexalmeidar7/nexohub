// Points of the presenters: each press of a vMix Control button. Kept in the station's database, so the scoreboard is
// the same in every computer. The month turns at midnight of Goiânia, and the earlier months stay for the reports.
import { createHash } from "node:crypto";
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
/** A programme with two presenters (or more) has the same points for them. Every press already counts for all; the points
 *  from before that are made equal once for each group, by the highest one. It stays in the reports as an adjustment. */
export async function equalizePresenters(db, tenant) {
  return db.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${"vmix-scores:" + tenant}))`;
    const programs = await tx`SELECT id::text,data FROM housemix_local_programs WHERE tenant_id=${tenant}`;
    const people = new Map((await tx`SELECT id::text,data->>'nome' AS name FROM housemix_presenter_catalog WHERE tenant_id=${tenant}`).map(row => [row.id, text(row.name, 120)]));
    const groups = programs.filter(({ data }) => data.ativo !== false && !data.deleted_at && Array.isArray(data.apresentadores_ids)).map(({ id, data }) => {
      const names = [...new Set(data.apresentadores_ids.map(person => people.get(person)).filter(Boolean))].sort();
      return { program: text(data.nome), names, key: createHash("sha256").update(JSON.stringify(["igualar", tenant, id, names])).digest("hex") };
    }).filter(group => group.names.length > 1);
    if (!groups.length) return 0;
    const uuid = (key, name) => { const hex = createHash("sha256").update(key + name).digest("hex"); return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`; };
    const marks = groups.map(group => uuid(group.key, "")), done = new Set((await tx`SELECT id::text FROM housemix_vmix_clicks WHERE tenant_id=${tenant} AND id=ANY(${tx.array(marks)}::uuid[])`).map(row => row.id));
    const waiting = groups.filter((_, index) => !done.has(marks[index]));
    if (!waiting.length) return 0;
    const points = new Map((await tx`SELECT p.name,sum(c.points)::float8 AS points FROM housemix_vmix_clicks c CROSS JOIN LATERAL unnest(c.presenters) AS p(name)
      WHERE c.tenant_id=${tenant} AND to_char(c.created_at AT TIME ZONE ${ZONE},'YYYY-MM')=to_char(now() AT TIME ZONE ${ZONE},'YYYY-MM') GROUP BY 1`).map(row => [row.name, row.points]));
    const before = new Map(points);
    // Who presents two programmes of these takes the highest to both.
    for (let changed = true; changed;) { changed = false; for (const { names } of waiting) { const top = Math.max(...names.map(name => points.get(name) ?? 0)); for (const name of names) if ((points.get(name) ?? 0) < top) { points.set(name, top); changed = true; } } }
    const add = (id, names, value, program) => tx`INSERT INTO housemix_vmix_clicks(tenant_id,id,created_at,presenters,points,data) VALUES(${tenant},${id},now(),${tx.array(names)}::text[],${value},
      ${tx.json({ locutor_nome: names[0] ?? null, button_id: "ajuste", button_name: "Pontos igualados", button_category: "AJUSTE", program_name: program || null })}) ON CONFLICT DO NOTHING`;
    let raised = 0; const given = new Set();
    for (const group of waiting) {
      for (const name of group.names) { let left = Math.round(((points.get(name) ?? 0) - (before.get(name) ?? 0)) * 100) / 100; if (left <= 0 || given.has(name)) continue; given.add(name); raised++;
        for (let part = 0; left > 0; part++) { const value = Math.min(9999, left); await add(uuid(group.key, name + part), [name], value, group.program); left = Math.round((left - value) * 100) / 100; } }
      await add(uuid(group.key, ""), [], 0, group.program);
    }
    return raised;
  });
}
export function registerVmixScores(app, db, authenticateDevice, resolveSession) {
  const equalized = new Map();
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
    const rows = await db`SELECT id,created_at,presenters,points::float8 AS points,data FROM housemix_vmix_clicks WHERE tenant_id=${tenant} AND cardinality(presenters)+points>0 AND created_at BETWEEN ${new Date(from)} AND ${new Date(to)} ORDER BY created_at DESC LIMIT 20000`;
    return res.json({ rows: rows.map(({ data, presenters, ...row }) => ({ ...data, ...row, locutores: presenters })) });
  });
  route("get", "/v1/programs/vmix-scores", async (_req, res, tenant) => {
    if (Date.now() - (equalized.get(tenant) ?? 0) > 60_000) { equalized.set(tenant, Date.now()); await equalizePresenters(db, tenant).catch(error => console.warn("House Mix presenters' points: " + (error?.code ?? "error"))); }
    const [{ month }] = await db`SELECT to_char(now() AT TIME ZONE ${ZONE},'YYYY-MM') AS month`;
    const rows = await db`SELECT to_char(c.created_at AT TIME ZONE ${ZONE},'YYYY-MM') AS month,p.name,sum(c.points)::float8 AS points,count(*)::int AS clicks
      FROM housemix_vmix_clicks c CROSS JOIN LATERAL unnest(c.presenters) AS p(name) WHERE c.tenant_id=${tenant} AND c.created_at>now()-interval '25 months' GROUP BY 1,2 ORDER BY 1 DESC,3 DESC,2`;
    return res.json({ month, rows });
  });
}
