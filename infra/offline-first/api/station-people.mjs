// Who uses each computer of the station: a name, a color or a photo and where it is. It is only how the team sees each other;
// what each one may open comes from the access the computer entered with (team-access.mjs).
import { stationComputer } from "./station-writers.mjs";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const LETTER = { locutor: "L", vmix: "V", player: "T" };
const clean = (value, max) => typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim().slice(0, max) : "";
const PHOTO = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Every computer with its code: P, S1, S2… (linked with the station's own access), L1 (Locutor), V1 (vMix Control), T1 (Player) and E1 (team in the House Mix). */
export async function stationComputers(db, tenant) {
  const rows = await db`SELECT d.id,d.label,d.device_role,d.created_at,b.kind,b.user_subject,b.last_seen_at,c.place,c.ask_password,p.id AS person,p.name,p.color,p.photo
    FROM local_devices d LEFT JOIN housemix_device_access b ON b.tenant_id=d.tenant_id AND b.device_id=d.id
    LEFT JOIN housemix_computers c ON c.tenant_id=d.tenant_id AND c.device_id=d.id LEFT JOIN housemix_people p ON p.tenant_id=c.tenant_id AND p.id=c.person_id
    WHERE d.tenant_id=${tenant} AND d.status='active' AND d.device_role IN ('primary_server','workstation') ORDER BY d.device_role,d.created_at,d.id LIMIT 300`;
  const count = {};
  return rows.map(row => {
    const profile = row.user_subject?.startsWith("equipe:") ? row.user_subject.slice(7) : null;
    const letter = row.device_role === "primary_server" ? "P" : profile ? LETTER[profile] ?? "E" : row.kind ? "F" : "S";
    return { id: row.id, code: letter === "P" ? "P" : letter + (count[letter] = (count[letter] ?? 0) + 1), label: row.label, primary: row.device_role === "primary_server", profile, outside: row.kind === "online", since: row.created_at, used: row.last_seen_at,
      place: row.place ?? "", asks: row.ask_password === true, known: row.place !== null, person: row.person ? { id: row.person, name: row.name, color: row.color, photo: row.photo } : null };
  });
}
export function registerStationPeople(app, db, authenticateDevice, resolveSession, { isOnline = () => false } = {}) {
  const route = (method, path, work) => app[method](path, authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try { const account = await resolveSession(req); return account ? await work(req, res, req.device.tenant_id, account) : res.status(401).json({ error: "invalid_local_session" }); }
    catch { return res.status(503).json({ error: "people_unavailable" }); }
  });
  const mine = async (req, tenant, account) => {
    const all = await stationComputers(db, tenant), own = all.find(item => item.id === req.device.id);
    const [station] = await db`SELECT coalesce(p.data->>'nome',t.display_name) AS name FROM tenants t LEFT JOIN housemix_commercial_records p ON p.tenant_id=t.id AND p.domain='station-profile' AND NOT p.inactive WHERE t.id=${tenant} LIMIT 1`;
    const people = await db`SELECT id,name,color,photo FROM housemix_people WHERE tenant_id=${tenant} AND user_subject=${account.user_subject} AND removed_at IS NULL ORDER BY created_at LIMIT 60`;
    const principal = all.find(item => item.primary);
    return { station: station?.name ?? "", mine: own ?? null, principal: principal ? { place: principal.place, name: principal.person?.name ?? "" } : null,
      people: people.map(person => ({ ...person, place: all.find(item => item.person?.id === person.id)?.place ?? "" })) };
  };
  route("get", "/v1/team/computers", async (req, res, tenant) => res.json({ computers: (await stationComputers(db, tenant)).map(({ used, ...item }) => ({ ...item, used, mine: item.id === req.device.id, online: item.id === req.device.id || item.primary || isOnline(tenant, item.id) || Boolean(item.outside && used && Date.now() - new Date(used) < 180_000) })) }));
  route("get", "/v1/team/people", async (req, res, tenant, account) => res.json(await mine(req, tenant, account)));
  route("post", "/v1/team/people", async (req, res, tenant, account) => {
    if (!stationComputer(req.device)) return res.status(403).json({ error: "people_forbidden" });
    const { op, id, asks } = req.body ?? {}, device = req.device.id, subject = account.user_subject;
    const place = clean(req.body?.place, 40), name = clean(req.body?.name, 40), color = String(req.body?.color ?? ""), photo = req.body?.photo ?? null;
    const keep = (tx, person, where) => tx`INSERT INTO housemix_computers(tenant_id,device_id,place,person_id) VALUES(${tenant},${device},${where ?? ""},${person})
      ON CONFLICT(tenant_id,device_id) DO UPDATE SET person_id=EXCLUDED.person_id,place=CASE WHEN ${where === null} THEN housemix_computers.place ELSE EXCLUDED.place END,updated_at=now()`;
    if (op === "save") {
      if (!name || !/^#[0-9a-f]{6}$/.test(color) || photo !== null && (typeof photo !== "string" || photo.length > 48_000 || !PHOTO.test(photo)) || id !== undefined && !UUID.test(id ?? "")) return res.status(400).json({ error: "invalid_person" });
      const done = await db.begin(async tx => {
        await tx`SELECT id FROM tenants WHERE id=${tenant} FOR UPDATE`;
        const [{ total }] = await tx`SELECT count(*)::int AS total FROM housemix_people WHERE tenant_id=${tenant} AND removed_at IS NULL`;
        if (!id && total >= 200) return false;
        const [person] = id ? await tx`UPDATE housemix_people SET name=${name},color=${color},photo=${photo} WHERE tenant_id=${tenant} AND id=${id} AND user_subject=${subject} AND removed_at IS NULL RETURNING id`
          : await tx`INSERT INTO housemix_people(tenant_id,user_subject,name,color,photo) VALUES(${tenant},${subject},${name},${color},${photo}) RETURNING id`;
        if (!person) return false;
        await keep(tx, person.id, place); return true;
      });
      if (!done) return res.status(404).json({ error: "person_not_found" });
    } else if (op === "use") {
      const [person] = UUID.test(id ?? "") ? await db`SELECT id FROM housemix_people WHERE tenant_id=${tenant} AND id=${id} AND user_subject=${subject} AND removed_at IS NULL` : [];
      if (!person) return res.status(404).json({ error: "person_not_found" });
      await keep(db, person.id, null);
    } else if (op === "later") await db`INSERT INTO housemix_computers(tenant_id,device_id) VALUES(${tenant},${device}) ON CONFLICT DO NOTHING`;
    else if (op === "asks" && typeof asks === "boolean") {
      const target = UUID.test(id ?? "") ? id : device;
      if (target !== device && !["owner", "admin"].includes(account.role)) return res.status(403).json({ error: "people_forbidden" });
      if (!(await db`SELECT 1 FROM local_devices WHERE tenant_id=${tenant} AND id=${target} AND status='active'`).length) return res.status(404).json({ error: "person_not_found" });
      await db`INSERT INTO housemix_computers(tenant_id,device_id,ask_password) VALUES(${tenant},${target},${asks}) ON CONFLICT(tenant_id,device_id) DO UPDATE SET ask_password=EXCLUDED.ask_password,updated_at=now()`;
    } else if (op === "remove") {
      if (!UUID.test(id ?? "")) return res.status(400).json({ error: "invalid_person" });
      await db.begin(async tx => { const gone = await tx`UPDATE housemix_people SET removed_at=now(),photo=NULL WHERE tenant_id=${tenant} AND id=${id} AND user_subject=${subject} AND removed_at IS NULL RETURNING id`; if (gone.length) await tx`UPDATE housemix_computers SET person_id=NULL WHERE tenant_id=${tenant} AND person_id=${id}`; });
    } else return res.status(400).json({ error: "invalid_person_request" });
    return res.json(await mine(req, tenant, account));
  });
}
