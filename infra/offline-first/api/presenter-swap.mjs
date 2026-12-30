// Presenters change places now and then. The swap is of one edition: it ends with the programme and the grid stays as it is.
// Everything the station shows (vMix files, player, Link Bio, screens and points) reads the programme through swapPresenters.
import { stationComputer } from "./station-writers.mjs";
import { stationZone } from "./station-zone.mjs";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i, DAY = 86_400_000;
const DAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];
const plain = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().slice(0, 3);
const minutes = value => { const found = /^(\d{1,2}):(\d{2})/.exec(String(value ?? "")); return found ? Number(found[1]) * 60 + Number(found[2]) : null; };

/** When the edition on air of this programme ends; null when it is not on air now. */
export function editionEnd(program, now, zone) {
  if (!program || program.ativo === false || program.deleted_at) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(now).map(part => [part.type, part.value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`, clock = Number(parts.hour) * 60 + Number(parts.minute), start = minutes(program.horario_inicio), last = minutes(program.horario_fim);
  if (start === null || last === null) return null;
  // "07:59" and "07:59:59" are the way of older registrations to say 8 o'clock.
  const end = last % 60 === 59 ? (last + 1) % 1440 : last;
  const noon = Date.parse(today + "T12:00:00Z"), runs = back => {
    const at = new Date(noon - back * DAY), date = at.toISOString().slice(0, 10);
    return program.variavel === true ? program.data_variavel === date : (Array.isArray(program.dias_semana) ? program.dias_semana : []).map(plain).includes(DAYS[at.getUTCDay()]);
  };
  // An end at the same or an earlier time is of the next day.
  const left = end > start ? clock >= start && clock < end && runs(0) ? end - clock : null : clock >= start && runs(0) ? 1440 - clock + end : clock < end && runs(1) ? end - clock : null;
  return left ? new Date(now.getTime() - now.getTime() % 60_000 + left * 60_000) : null;
}
export const readSwaps = async (db, tenant) => (await db`SELECT program_id::text AS program,presenters::text[] AS presenters,expires_at AS until,created_by AS by FROM housemix_presenter_swaps WHERE tenant_id=${tenant} AND expires_at>now()`);
const change = (data, ids) => ({ ...data, apresentador_id: ids[0], apresentadores_ids: [...ids] });
/** Rows as {id,data}: the ones of the programme on air come with who is really in the studio. */
export async function swapPresenters(db, tenant, rows) {
  const swaps = rows.length ? await readSwaps(db, tenant) : [];
  if (!swaps.length) return rows;
  const by = new Map(swaps.map(swap => [swap.program, swap.presenters]));
  return rows.map(row => by.has(String(row.id)) ? { ...row, data: change(row.data, by.get(String(row.id))) } : row);
}

export function registerPresenterSwap(app, db, authenticateDevice, resolveSession, { now = () => new Date(), changed = () => {} } = {}) {
  const route = (method, path, handler) => app[method](path, authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try { const account = await resolveSession(req); return account ? await handler(req, res, req.device.tenant_id, account) : res.status(401).json({ error: "invalid_local_session" }); }
    catch { return res.status(503).json({ error: "presenter_swap_unavailable" }); }
  });
  const list = async tenant => {
    const swaps = await readSwaps(db, tenant); if (!swaps.length) return [];
    const people = new Map((await db`SELECT id::text,data->>'nome' AS nome,data->>'foto' AS foto FROM housemix_presenter_catalog WHERE tenant_id=${tenant} AND id=ANY(${db.array([...new Set(swaps.flatMap(swap => swap.presenters))])}::uuid[])`).map(row => [row.id, row]));
    return swaps.map(swap => ({ program: swap.program, until: swap.until, presenters: swap.presenters.map(id => people.get(id)).filter(Boolean) })).filter(swap => swap.presenters.length);
  };
  route("get", "/v1/programs/presenter-swap", async (_req, res, tenant) => res.json({ swaps: await list(tenant) }));
  route("post", "/v1/programs/presenter-swap", async (req, res, tenant, account) => {
    if (!stationComputer(req.device) || !["owner", "admin", "operator"].includes(account.role)) return res.status(403).json({ error: "presenter_swap_forbidden" });
    const { program, presenters } = req.body ?? {};
    if (!UUID.test(program ?? "") || !Array.isArray(presenters) || presenters.length > 6 || presenters.some(id => !UUID.test(id ?? ""))) return res.status(400).json({ error: "invalid_presenter_swap" });
    const ids = [...new Set(presenters.map(id => id.toLowerCase()))], [row] = await db`SELECT id,data FROM housemix_local_programs WHERE tenant_id=${tenant} AND id=${program}`;
    const usual = row ? [...new Set([...(Array.isArray(row.data.apresentadores_ids) ? row.data.apresentadores_ids : []), row.data.apresentador_id].filter(Boolean).map(id => String(id).toLowerCase()))] : [];
    // Nobody chosen, or the ones of the grid: the programme is as always.
    if (!ids.length || ids.length === usual.length && ids.every(id => usual.includes(id))) { await db`DELETE FROM housemix_presenter_swaps WHERE tenant_id=${tenant} AND program_id=${program}`; changed(tenant); return res.json({ swaps: await list(tenant) }); }
    const end = editionEnd(row?.data, now(), await stationZone(db, tenant));
    if (!end) return res.status(409).json({ error: "program_not_on_air" });
    const known = await db`SELECT id::text FROM housemix_presenter_catalog WHERE tenant_id=${tenant} AND id=ANY(${db.array(ids)}::uuid[])`;
    if (known.length !== ids.length) return res.status(400).json({ error: "unknown_presenter" });
    await db`INSERT INTO housemix_presenter_swaps(tenant_id,program_id,presenters,created_at,expires_at,created_by) VALUES(${tenant},${program},${db.array(ids)}::uuid[],now(),${end},${String(account.email ?? "").slice(0, 200)})
      ON CONFLICT(tenant_id,program_id) DO UPDATE SET presenters=EXCLUDED.presenters,created_at=EXCLUDED.created_at,expires_at=EXCLUDED.expires_at,created_by=EXCLUDED.created_by`;
    await db`DELETE FROM housemix_presenter_swaps WHERE tenant_id=${tenant} AND expires_at<now()-interval '2 days'`;
    changed(tenant);
    // The public page goes back to the grid by itself when the programme ends.
    setTimeout(() => changed(tenant), end - now() + 1000).unref?.();
    return res.json({ swaps: await list(tenant) });
  });
}
