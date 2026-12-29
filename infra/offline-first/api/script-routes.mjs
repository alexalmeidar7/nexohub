import {stationZone} from "./station-zone.mjs";
import { stationComputer, stationEditor } from "./station-writers.mjs";
import { fmScriptXml } from "./script-fm-xml.mjs";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const limits = { title: 160, program: 160, studio: 120, text: 8000 };

// The full script as the online screen stores it (same columns: blocks, headlines, participants, images).
export const scriptColumns = new Set(["programa_nome", "programa_id", "estudio", "titulo", "subtitulo", "tipo_programa", "data_programa",
  "horario", "conteudo_html", "participantes", "status", "tickertitulos", "agendado_para_envio", "enviado_agendamento", "xml_pushed_at",
  "configuracoes", "created_at", "updated_at"]);
const rawLimit = 900 * 1024;
function rawScript(value) {
  return value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every(key => scriptColumns.has(key)) &&
    Buffer.byteLength(JSON.stringify(value)) <= rawLimit && !JSON.stringify(value).includes("\\u0000") ? value : null;
}
// Imported scripts keep the original cloud row; its images are the station's own copies.
export function fullScript({ id, version, data, source, links }) {
  let base = source ?? {};
  if (Array.isArray(links) && links.length && source) {
    let text = JSON.stringify(source);
    for (const { source: url, sha256 } of [...links].sort((a, b) => String(b.source).length - String(a.source).length)) {
      if (typeof url !== "string" || !url || !/^[a-f0-9]{64}$/.test(sha256 ?? "")) continue;
      for (const encoded of [JSON.stringify(url).slice(1, -1), JSON.stringify(JSON.stringify(url).slice(1, -1)).slice(1, -1)])
        text = text.split(encoded).join("/__housemix_program_media/" + sha256);
    }
    base = JSON.parse(text);
  }
  const row = data.raw ? { ...base, ...data.raw } : { ...base, programa_nome: base.programa_nome ?? data.program,
    estudio: base.estudio ?? data.studio, titulo: base.titulo ?? data.title, data_programa: base.data_programa ?? data.airDate,
    horario: base.horario ?? data.airTime, conteudo_html: base.conteudo_html ?? data.text };
  return { id, version, inactive: data.inactive === true, row };
}

export function scriptData(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const { airDate, airTime, inactive } = input;
  if (Object.keys(input).some(key => !Object.hasOwn(limits, key) && !["airDate", "airTime", "inactive", "raw"].includes(key)) ||
      typeof airDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(airDate) ||
      typeof airTime !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(airTime) ||
      typeof inactive !== "boolean") return null;
  const day = new Date(airDate);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== airDate) return null;
  if (input.raw !== undefined && !rawScript(input.raw)) return null;
  const result = { airDate, airTime, inactive, ...(input.raw === undefined ? {} : { raw: input.raw }) };
  for (const [key, max] of Object.entries(limits)) {
    const value = input[key];
    if (typeof value !== "string" || value.length > max || !value.trim() ||
        /[\u0000-\u0008\u000B-\u001F\uFFFE\uFFFF]/u.test(value.replaceAll("\r\n", "\n"))) return null;
    result[key] = value.replaceAll("\r\n", "\n").trim();
  }
  return result;
}

export const loadScriptEvents = (db, tenant, after) => db`
  SELECT sequence::text, script_id, version FROM housemix_local_script_revisions
  WHERE tenant_id = ${tenant} AND sequence > ${after}::bigint
  ORDER BY sequence LIMIT 51
`;

export async function scriptCursorExists(db, tenant, cursor) {
  if (cursor === "0") return true;
  const rows = await db`SELECT 1 FROM housemix_local_script_revisions WHERE tenant_id = ${tenant} AND sequence = ${cursor}::bigint`;
  return rows.length > 0;
}

export async function acknowledgeScripts(db, tenant, device, cursor) {
  const [checkpoint] = await db`
    INSERT INTO housemix_local_script_checkpoints (tenant_id, device_id, sequence)
    SELECT tenant_id, ${device}, sequence FROM housemix_local_script_revisions
    WHERE tenant_id = ${tenant} AND sequence = ${cursor}::bigint
    ON CONFLICT (tenant_id, device_id) DO UPDATE
      SET sequence = greatest(housemix_local_script_checkpoints.sequence, excluded.sequence)
    RETURNING sequence::text AS cursor
  `;
  return checkpoint;
}

export async function appendScriptRevision(tx, { tenant, id, version, operationId, device, subject, data }) {
  await tx`
    INSERT INTO housemix_local_scripts (tenant_id, id, version) VALUES (${tenant}, ${id}, ${version})
    ON CONFLICT (tenant_id, id) DO UPDATE SET version = excluded.version
  `;
  await tx`
    INSERT INTO housemix_local_script_revisions
      (tenant_id, script_id, version, operation_id, sequence, device_id, operator_subject, data)
    SELECT ${tenant}, ${id}, ${version}, ${operationId}, coalesce(max(sequence), 0) + 1,
      ${device}, ${subject}, ${tx.json(data)}
    FROM housemix_local_script_revisions WHERE tenant_id = ${tenant}
  `;
}

export function registerScriptRoutes(route, db, active, onCommitted) {
  route("get", "/v1/programs/scripts/head", async (_req, res, tenant) => {
    const [head] = await db`SELECT coalesce(max(sequence), 0)::text AS cursor
      FROM housemix_local_script_revisions WHERE tenant_id = ${tenant}`;
    return res.json(head);
  });

  route("get", "/v1/programs/scripts", async (req, res, tenant, account) => {
    const { after,program,airDate,ticker,selected } = req.query;
    if ((ticker!==undefined&&(ticker!=="1"||after!==undefined)) ||
        (selected!==undefined&&(ticker!=="1"||typeof selected!=="string"||!uuid.test(selected))))
      return res.status(400).json({error:"invalid_script_filter"});
    if (after !== undefined && (typeof after !== "string" || !uuid.test(after))) {
      return res.status(400).json({ error: "invalid_script_cursor" });
    }
    if((program!==undefined&&(typeof program!=="string"||!program.trim()||program.length>160))||
       (airDate!==undefined&&(typeof airDate!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(airDate))))
      return res.status(400).json({error:"invalid_script_filter"});
    const rows = await db`
      SELECT s.id, s.version, (r.data - 'text' - 'raw') || CASE WHEN jsonb_typeof(r.data->'raw'->'tickertitulos')='string'
        THEN jsonb_build_object('tickerTitles',r.data->'raw'->>'tickertitulos') ELSE coalesce((
        SELECT jsonb_build_object('tickerTitles',origin.source_record->>'tickertitulos')
        FROM housemix_local_script_sources origin
        WHERE origin.tenant_id=s.tenant_id AND origin.script_id=s.id AND origin.applied_version<=s.version
          AND jsonb_typeof(origin.source_record->'tickertitulos')='string'
        ORDER BY origin.applied_version DESC LIMIT 1
      ),'{}'::jsonb) END AS data
      FROM housemix_local_scripts s JOIN housemix_local_script_revisions r
        ON (r.tenant_id, r.script_id, r.version) = (s.tenant_id, s.id, s.version)
      WHERE s.tenant_id = ${tenant} AND s.id > ${after ?? "00000000-0000-0000-0000-000000000000"}::uuid
      AND (${program??null}::text IS NULL OR r.data->>'program'=${program??null})
      AND (${airDate??null}::text IS NULL OR r.data->>'airDate'=${airDate??null})
      AND (${ticker??null}::text IS NULL OR coalesce(r.data->>'inactive','false')='false')
      ORDER BY CASE WHEN ${ticker??null}::text IS NOT NULL THEN s.id=${selected??null}::uuid END DESC NULLS LAST,
        CASE WHEN ${ticker??null}::text IS NOT NULL THEN r.data->>'airDate' END DESC NULLS LAST,
        s.id LIMIT 51
    `;
    return res.json({
      rows: rows.slice(0, 50),
      next: !ticker && rows.length > 50 ? rows[49].id : null,
      canWrite: stationComputer(req.device) && stationEditor(account),
    });
  });

  // Every column, 10 at a time: read by the original script screen.
  route("get", "/v1/programs/scripts-full", async (req, res, tenant, account) => {
    const { after } = req.query;
    if (after !== undefined && (typeof after !== "string" || !uuid.test(after))) return res.status(400).json({ error: "invalid_script_cursor" });
    const rows = await db`
      SELECT s.id, s.version, r.data, origin.source_record AS source, origin.media_references AS links
      FROM housemix_local_scripts s JOIN housemix_local_script_revisions r
        ON (r.tenant_id, r.script_id, r.version) = (s.tenant_id, s.id, s.version)
      LEFT JOIN LATERAL (SELECT source_record, media_references FROM housemix_local_script_sources o
        WHERE o.tenant_id = s.tenant_id AND o.script_id = s.id AND o.applied_version <= s.version
        ORDER BY o.applied_version DESC LIMIT 1) origin ON true
      WHERE s.tenant_id = ${tenant} AND s.id > ${after ?? "00000000-0000-0000-0000-000000000000"}::uuid ORDER BY s.id LIMIT 11`;
    return res.json({ rows: rows.slice(0, 10).map(fullScript), next: rows.length > 10 ? rows[9].id : null,
      canWrite: stationComputer(req.device) && stationEditor(account) });
  });

  route("get", "/v1/programs/scripts/:id", async (req, res, tenant) => {
    if (!uuid.test(req.params.id)) return res.status(400).json({ error: "invalid_script_id" });
    const [script] = await db`
      SELECT s.id, s.version, r.data, (
        SELECT jsonb_path_query_array(origin.media_references, '$[*].sha256')
        FROM housemix_local_script_sources origin
        WHERE origin.tenant_id = s.tenant_id AND origin.script_id = s.id
          AND origin.applied_version <= s.version
        ORDER BY origin.applied_version DESC LIMIT 1
      ) AS images FROM housemix_local_scripts s
      JOIN housemix_local_script_revisions r
        ON (r.tenant_id, r.script_id, r.version) = (s.tenant_id, s.id, s.version)
      WHERE s.tenant_id = ${tenant} AND s.id = ${req.params.id}
    `;
    if (!script) return res.status(404).json({ error: "script_missing" });
    return res.json({ ...script, images: [...new Set((script.images ?? []).filter(
      value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value),
    ))] });
  });

  route("put", "/v1/programs/scripts/:id", async (req, res, tenant) => {
    const id = req.params.id.toLowerCase();
    const { expectedVersion, operationId, data: input } = req.body || {};
    const data = scriptData(input);
    if (!uuid.test(id) || typeof operationId !== "string" || !uuid.test(operationId) ||
        !Number.isInteger(expectedVersion) || expectedVersion < 0 || expectedVersion >= 2147483647 || !data) {
      return res.status(400).json({ error: "invalid_script_operation" });
    }
    if (!stationComputer(req.device)) return res.status(403).json({ error: "script_write_forbidden" });
    const version = expectedVersion + 1;
    const result = await db.begin(async tx => {
      await tx`SELECT id FROM tenants WHERE id = ${tenant} FOR UPDATE`;
      const account = await active(req, tx);
      if (!account || !stationEditor(account)) return { status: 403, error: "script_write_forbidden" };
      const [existing] = await tx`
        SELECT (script_id = ${id} AND version = ${version} AND data = ${tx.json(data)}
          AND device_id = ${req.device.id} AND operator_subject = ${account.user_subject}) AS matches
        FROM housemix_local_script_revisions WHERE tenant_id = ${tenant} AND operation_id = ${operationId}
      `;
      if (existing) return existing.matches ? { status: 200, duplicate: true } : { status: 409, error: "idempotency_conflict" };
      const [current] = await tx`
        SELECT version FROM housemix_local_scripts WHERE tenant_id = ${tenant} AND id = ${id}
      `;
      if ((current?.version ?? 0) !== expectedVersion) return { status: 409, error: "script_version_conflict" };
      await appendScriptRevision(tx, { tenant, id, version, operationId, device: req.device.id,
        subject: account.user_subject, data });
      return { status: current ? 200 : 201, duplicate: false };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    if (!result.duplicate) onCommitted?.(tenant);
    return res.status(result.status).json({ id, version, data, duplicate: result.duplicate });
  });

  route("post", "/v1/programs/scripts/:id/fm-xml", async (req, res, tenant, account) => {
    if (!stationComputer(req.device) || !stationEditor(account)) {
      return res.status(403).json({ error: "script_publish_forbidden" });
    }
    const { version } = req.body || {};
    if (!uuid.test(req.params.id) || !Number.isInteger(version) || version < 1) {
      return res.status(400).json({ error: "invalid_script_publication" });
    }
    const [current] = await db`
      SELECT r.data, t.slug FROM housemix_local_scripts s
      JOIN housemix_local_script_revisions r
        ON (r.tenant_id, r.script_id, r.version) = (s.tenant_id, s.id, s.version)
      JOIN tenants t ON t.id = s.tenant_id
      WHERE s.tenant_id = ${tenant} AND s.id = ${req.params.id} AND s.version = ${version}
    `;
    if (!current) return res.status(409).json({ error: "script_version_conflict" });
    const publishedAt = new Date().toISOString();
    const xml = fmScriptXml(current.data, publishedAt, await stationZone(db, tenant));
    if (!xml) return res.status(422).json({ error: "script_not_ready_for_fm" });
    return res.json({ xml, slug: current.slug, publishedAt });
  });
}

