import { stationEditor } from "./station-writers.mjs";
import { appendProgramEvent } from "./program-journal.mjs";
import { programSnapshotDigest } from "./program-backup-recovery.mjs";
import {registerTeleprompterRoutes} from "./teleprompter-routes.mjs";
import {registerStudioImagesRoutes} from "./studio-images-routes.mjs";
import { registerBroadcastRoutes } from "./broadcast-routes.mjs";
import { registerVmixXmlRoutes } from "./vmix-xml-routes.mjs";
import { registerScriptRoutes } from "./script-routes.mjs";
import { registerCommercialRoutes } from "./commercial-routes.mjs";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const time = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
const days = new Set(["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"]);
const writers = new Set(["owner", "admin"]);
const programFields = new Set(["nome", "estudio", "horario_inicio", "horario_fim", "dias_semana", "ativo", "descricao"]);
const optionalFields = {
  apresentador_id: value => typeof value === "string" && uuid.test(value),
  apresentadores_ids: value => Array.isArray(value) && value.length <= 64 &&
    value.every(id => typeof id === "string" && uuid.test(id)),
  variavel: value => typeof value === "boolean",
  data_variavel: value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value),
  deleted_at: value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) &&
    Number.isFinite(Date.parse(value)),
  selo: value => typeof value === "string" && value.length <= 16_384,
  capa: value => typeof value === "string" && value.length <= 16_384,
  thumb: value => typeof value === "string" && value.length <= 16_384,
  classificacao_etaria: value => typeof value === "string" && value.length <= 80,
  tipo_programa: value => typeof value === "string" && value.length <= 120,
};
export const validCursor = (cursor) => typeof cursor === "string" && /^(0|[1-9]\d{0,18})$/.test(cursor)
  && BigInt(cursor) <= 9223372036854775807n;

export const loadProgramEvents = (db, tenant, after) => db`
  SELECT id, sequence::text, program_id, version, data
  FROM housemix_program_events WHERE tenant_id = ${tenant} AND sequence > ${after}::bigint
  ORDER BY sequence LIMIT 51
`;

export async function programCursorExists(db, tenant, cursor) {
  if (cursor === "0") return true;
  const rows = await db`SELECT 1 FROM housemix_program_events WHERE tenant_id = ${tenant} AND sequence = ${cursor}::bigint`;
  return rows.length > 0;
}

export async function acknowledgePrograms(db, tenant, device, cursor) {
  const [checkpoint] = await db`
    INSERT INTO housemix_program_checkpoints (tenant_id, device_id, sequence)
    SELECT tenant_id, ${device}, sequence FROM housemix_program_events
    WHERE tenant_id = ${tenant} AND sequence = ${cursor}::bigint
    ON CONFLICT (tenant_id, device_id) DO UPDATE
      SET sequence = greatest(housemix_program_checkpoints.sequence, excluded.sequence),
          updated_at = CASE WHEN excluded.sequence > housemix_program_checkpoints.sequence
                            THEN now() ELSE housemix_program_checkpoints.updated_at END
    RETURNING sequence::text AS cursor
  `;
  return checkpoint;
}

export function programData(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (Object.keys(body).some(field => !programFields.has(field) && !Object.hasOwn(optionalFields, field))) return null;
  const { nome, estudio, horario_inicio, horario_fim, dias_semana, ativo, descricao } = body;
  if (typeof nome !== "string" || !nome.trim() || nome.length > 160 ||
      typeof estudio !== "string" || !estudio.trim() || estudio.length > 120 ||
      typeof horario_inicio !== "string" || !time.test(horario_inicio) ||
      typeof horario_fim !== "string" || !time.test(horario_fim) ||
      !Array.isArray(dias_semana) || !dias_semana.length ||
      dias_semana.length !== new Set(dias_semana).size || !dias_semana.every(day => days.has(day)) ||
      typeof ativo !== "boolean" ||
      (descricao != null && (typeof descricao !== "string" || descricao.length > 2000))) return null;
  const data = { nome: nome.trim(), estudio: estudio.trim(), horario_inicio, horario_fim, dias_semana, ativo, descricao: descricao ?? null };
  for (const [field, validate] of Object.entries(optionalFields)) {
    if (!Object.hasOwn(body, field)) continue;
    const value = body[field];
    if (value !== null && !validate(value)) return null;
    data[field] = value;
  }
  if (data.deleted_at && data.ativo) return null;
  return data;
}

export function registerProgramRoutes(app, db, authenticateDevice, resolveSession, waitForChange, wakeTenant, distribution, commercialChanges) {
  const active = async (req, sql = db) => {
    const rows = await sql`
      SELECT 1 FROM tenants t JOIN local_devices d ON d.tenant_id = t.id
      WHERE t.id = ${req.device.tenant_id} AND d.id = ${req.device.id}
        AND t.status = 'active' AND d.status = 'active'
    `;
    return rows.length ? resolveSession(req, sql) : null;
  };
  const route = (method, path, handler) => app[method](path, authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const account = await active(req);
      if (!account) return res.status(401).json({ error: "invalid_local_session" });
      await handler(req, res, req.device.tenant_id, account);
    } catch {
      if (!res.destroyed) res.status(503).json({ error: "local_programs_unavailable" });
    }
  });

  const wakeCommercial=tenant=>{
    distribution?.publish(tenant, "commercial");
    commercialChanges?.wake(tenant);
  };
  registerTeleprompterRoutes(route,db,active,wakeCommercial);
  const studioPublicationAllowed=async(tx,req,tenant)=>{
    if(req.get("x-housemix-studio-publication")!=="1")return true;
    if(req.device.device_role!=="primary_server")return false;
    const [authority]=await tx`SELECT plan,frozen FROM housemix_local_authority WHERE tenant_id=${tenant}`;
    if(authority?.frozen)return false;
    return process.env.HOUSEMIX_AUTHORITY_APPROVED!=="true" ||
      Boolean(authority&&authority.plan===process.env.HOUSEMIX_AUTHORITY_PLAN);
  };
  registerBroadcastRoutes(route,db,studioPublicationAllowed);
  registerStudioImagesRoutes(route,db,studioPublicationAllowed);
  registerVmixXmlRoutes(route,db,studioPublicationAllowed);
  registerScriptRoutes(route, db, active, tenant => distribution?.publish(tenant, "scripts"));
  registerCommercialRoutes(route,db,active,wakeCommercial,commercialChanges?.wait);

  route("get", "/v1/programs/binding", async (_req, res, tenant) => {
    const [binding] = await db`SELECT p.source_owner_id AS "sourceOwner",p.source_station_id AS "sourceStation",t.slug,t.display_name AS name
      FROM housemix_station_imports p JOIN tenants t ON t.id=p.tenant_id
      JOIN housemix_music_imports m ON m.tenant_id=p.tenant_id AND m.source_station_id=p.source_station_id AND m.source_owner_id=p.source_owner_id
      WHERE p.tenant_id=${tenant} AND t.status='active'`;
    if(!binding)return res.status(409).json({error:"local_workspace_import_required"});
    res.json(binding);
  });

  route("get", "/v1/programs", async (_req, res, tenant) => {
    const snapshot = await db.begin("isolation level repeatable read read only", async tx => {
      const [head] = await tx`
        SELECT coalesce(max(sequence), 0)::text AS cursor FROM housemix_program_events WHERE tenant_id = ${tenant}
      `;
      const programs = await tx`
        SELECT id, version, data FROM housemix_local_programs WHERE tenant_id = ${tenant} ORDER BY id LIMIT 501
      `;
      const [catalogue] = await tx`SELECT to_regclass('public.housemix_presenter_catalog') IS NOT NULL AS enabled`;
      const presenterRows = catalogue.enabled
        ? tx`SELECT data || jsonb_build_object('id',id) AS source_record FROM housemix_presenter_catalog WHERE tenant_id=${tenant}`
        : tx`SELECT coalesce(display_record, source_record) AS source_record FROM housemix_imported_presenters WHERE tenant_id=${tenant}`;
      const presenters = await tx`
        SELECT source_record ->> 'id' AS id,
               source_record ->> 'nome' AS nome,
               source_record ->> 'cargo' AS cargo,
               source_record ->> 'categoria' AS categoria,
               source_record ->> 'instagram' AS instagram,
               source_record ->> 'whatsapp' AS whatsapp,
               source_record ->> 'foto' AS foto,
               source_record ->> 'background_url' AS background_url,
               coalesce((source_record ->> 'ativo')::boolean, true) AS ativo
        FROM (
          ${presenterRows}
        ) AS presenters
        ORDER BY source_record ->> 'nome', id
      `;
      return { ...head, programs, presenters };
    });
    if (snapshot.programs.length > 500) return res.status(413).json({ error: "program_snapshot_too_large" });
    return res.json(snapshot);
  });

  // Independent source checkpoint for the standby backup process. The digest
  // and cursor refer to the same committed state; no media or rows are returned.
  route("get", "/v1/programs/backup-checkpoint", async (req, res, tenant) => {
    if (req.device.device_role !== "standby_server") return res.status(403).json({ error: "backup_device_not_authorized" });
    const result = await db.begin("isolation level repeatable read read only", async tx => {
      const account = await active(req, tx);
      if (!account || !writers.has(account.role)) return null;
      const [head] = await tx`
        SELECT coalesce(max(sequence), 0)::text AS cursor FROM housemix_program_events WHERE tenant_id = ${tenant}
      `;
      const programs = await tx`
        SELECT id, version, data FROM housemix_local_programs WHERE tenant_id = ${tenant} ORDER BY id LIMIT 501
      `;
      return { tenantId: tenant, cursor: head.cursor, snapshotSha256: programSnapshotDigest(programs) };
    });
    if (!result) return res.status(403).json({ error: "backup_operator_not_authorized" });
    return res.json(result);
  });

  // Provenance export is exclusive to the local standby backup tool. The
  // ordinary change feed deliberately omits operator and device identities.
  route("get", "/v1/programs/backup-events", async (req, res, tenant) => {
    if (req.device.device_role !== "standby_server") return res.status(403).json({ error: "backup_device_not_authorized" });
    const { after = "0", through } = req.query;
    if (!validCursor(after) || !validCursor(through) || BigInt(after) > BigInt(through)) {
      return res.status(400).json({ error: "invalid_program_cursor" });
    }
    const result = await db.begin("isolation level repeatable read read only", async tx => {
      const account = await active(req, tx);
      if (!account || !writers.has(account.role)) return { error: "backup_operator_not_authorized", status: 403 };
      if (!await programCursorExists(tx, tenant, after) || !await programCursorExists(tx, tenant, through)) {
        return { error: "program_snapshot_required", status: 409 };
      }
      const events = await tx`
        SELECT id, sequence::text, program_id, device_id, operator_subject, operation_id, version, data,
          to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
        FROM housemix_program_events
        WHERE tenant_id = ${tenant} AND sequence > ${after}::bigint AND sequence <= ${through}::bigint
        ORDER BY sequence LIMIT 51
      `;
      const page = events.slice(0, 50);
      return { format: "v2", tenantId: tenant, events: page, cursor: page.at(-1)?.sequence ?? after, has_more: events.length > 50 };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.json(result);
  });

  route("get", "/v1/programs/media/:sha", async (req, res, tenant) => {
    const png=req.params.sha.endsWith(".png");
    const sha=png?req.params.sha.slice(0,-4):req.params.sha;
    if (!/^[a-f0-9]{64}$/.test(sha)) return res.status(400).json({ error: "invalid_media_reference" });
    const [media] = await distribution.readSnapshot(tenant, `media:${sha}`, () => db`
      SELECT content, mime FROM housemix_station_media
      WHERE tenant_id = ${tenant} AND sha256 = ${sha}
    `);
    if (!media || (png && media.mime!=="image/png")) return res.status(404).json({ error: "program_media_missing" });
    res.set("X-Content-Type-Options", "nosniff");
    return res.type(media.mime).send(media.content);
  });

  route("put", "/v1/programs/:id", async (req, res, tenant) => {
    if (req.device.device_role === "standby_server") return res.status(403).json({ error: "standby_program_write_forbidden" });
    const { expected_version: expected, operation_id: operation, program } = req.body || {};
    const id = req.params.id.toLowerCase();
    const data = programData(program);
    if (!uuid.test(id) || typeof operation !== "string" || !uuid.test(operation) ||
        !Number.isInteger(expected) || expected < 0 || expected >= 2147483647 || !data) {
      return res.status(400).json({ error: "invalid_program_operation" });
    }
    const result = await db.begin(async tx => {
      // Each station's commits share one contiguous, independently replayable sequence.
      await tx`SELECT id FROM tenants WHERE id = ${tenant} FOR UPDATE`;
      const account = await active(req, tx);
      if (!account || !stationEditor(account)) return { status: 403, error: "program_write_forbidden" };
      const [existing] = await tx`
        SELECT id, sequence::text, version,
          (program_id = ${id} AND version = ${expected + 1} AND data = ${tx.json(data)}
           AND device_id = ${req.device.id} AND operator_subject = ${account.user_subject}) AS matches
        FROM housemix_program_events WHERE tenant_id = ${tenant} AND operation_id = ${operation}
      `;
      if (existing) {
        if (!existing.matches) return { status: 409, error: "idempotency_conflict" };
        const { matches, ...event } = existing;
        return { status: 200, duplicate: true, event };
      }
      const [current] = await tx`
        SELECT version FROM housemix_local_programs WHERE tenant_id = ${tenant} AND id = ${id}
      `;
      if ((current?.version ?? 0) !== expected) return { status: 409, error: "program_version_conflict" };
      if (!current) {
        const [count] = await tx`SELECT count(*)::int AS total FROM housemix_local_programs WHERE tenant_id = ${tenant}`;
        if (count.total >= 500) return { status: 409, error: "program_capacity_reached" };
      }
      await tx`
        INSERT INTO housemix_local_programs (tenant_id, id, version, data)
        VALUES (${tenant}, ${id}, ${expected + 1}, ${tx.json(data)})
        ON CONFLICT (tenant_id, id) DO UPDATE SET version = excluded.version, data = excluded.data
      `;
      const event = await appendProgramEvent(tx, {
        tenant, id, device: req.device.id, subject: account.user_subject, operation, version: expected + 1, data,
      });
      return { status: current ? 200 : 201, duplicate: false, event };
    });
    const { status, ...body } = result;
    if (body.event && !body.duplicate) wakeTenant(tenant);
    return res.status(status).json(body);
  });

  route("get", "/v1/programs/changes", async (req, res, tenant) => {
    const { after = "0", wait_ms: waitMs = "0" } = req.query;
    if (!validCursor(after) ||
        typeof waitMs !== "string" || !/^\d{1,5}$/.test(waitMs) || Number(waitMs) > 25_000) {
      return res.status(400).json({ error: "invalid_program_cursor" });
    }
    const waiter = Number(waitMs) ? waitForChange(tenant, res, Number(waitMs)) : null;
    if (Number(waitMs) && !waiter) return res.set("Retry-After", "2").status(429).json({ error: "too_many_change_waiters" });
    const load = () => loadProgramEvents(db, tenant, after);
    try {
      if (!await programCursorExists(db, tenant, after)) return res.status(409).json({ error: "program_snapshot_required" });
      let events = await load();
      if (!events.length && waiter) {
        await waiter.ready;
        if (res.destroyed) return;
        events = await load();
      }
      if (!await active(req)) return res.status(401).json({ error: "invalid_local_session" });
      const page = events.slice(0, 50);
      return res.json({ events: page, cursor: page.at(-1)?.sequence ?? after, has_more: events.length > 50 });
    } finally {
      waiter?.finish();
    }
  });

  route("put", "/v1/programs/changes/checkpoint", async (req, res, tenant) => {
    const { cursor } = req.body || {};
    if (!validCursor(cursor) || cursor === "0") return res.status(400).json({ error: "invalid_program_cursor" });
    const checkpoint = await acknowledgePrograms(db, tenant, req.device.id, cursor);
    if (!checkpoint) return res.status(409).json({ error: "program_snapshot_required" });
    return res.json(checkpoint);
  });
}
