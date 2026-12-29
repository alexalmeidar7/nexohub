import {stationZone} from "./station-zone.mjs";
import { stationComputer, stationEditor } from "./station-writers.mjs";
import {localCommercialHash} from "./commercial-data.mjs";
const base = "/v1/interactivity";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const kinds = new Set(["poll", "battle", "quiz"]);
const editors = new Set(["owner", "admin"]);
const participants = new Set(["owner", "admin", "operator"]);
const maxVersion = 2147483647;
const isId = value => typeof value === "string" && uuid.test(value);
const validCursor = value => typeof value === "string" && /^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value) <= 9223372036854775807n;
const bounded = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const outcome = (status, error) => ({ status, error });

const scheduledInstant=value=>{
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))return null;
  const date=new Date(value);
  return Number.isFinite(date.getTime())&&date.toISOString()===value?value:null;
};

export function parseActivityOperation(input) {
  const { operationId, expectedVersion, kind, state, title, choices, answer, schedule, media } = input ?? {};
  if (!isId(operationId) || !Number.isInteger(expectedVersion) || expectedVersion < 0 || expectedVersion >= maxVersion ||
      !kinds.has(kind) || !["draft", "open", "closed"].includes(state) || !bounded(title, 300) ||
      !Array.isArray(choices) || choices.length < 2 || choices.length > 10 ||
      !choices.every(choice => bounded(choice, 160)) || (kind === "battle" && choices.length !== 2)) return null;
  const normalized = choices.map(choice => choice.trim());
  if (new Set(normalized).size !== normalized.length) return null;
  if (kind === "quiz" ? !Number.isInteger(answer) || answer < 0 || answer >= choices.length : answer != null) return null;
  if(schedule!==undefined&&schedule!==null&&(!scheduledInstant(schedule.from)||!scheduledInstant(schedule.until)||schedule.from>=schedule.until))return null;
  const mediaKeys=kind==="battle"?["first","second"]:kind==="quiz"?["answer"]:["cover"];
  if(media!==undefined&&media!==null&&(typeof media!=="object"||Array.isArray(media)||
    Object.entries(media).some(([key,value])=>!mediaKeys.includes(key)||!localCommercialHash(value))))return null;
  return { operationId, expectedVersion, kind, state, title: title.trim(), choices: normalized, answer: answer ?? null,
    ...(media===undefined?{}:{media}),...(schedule===undefined?{}:{schedule:schedule===null?null:{from:schedule.from,until:schedule.until}}) };
}

function projectLegacyActivity(kind,data,operationId) {
  const indexes=[1,2,3,4];
  const options=kind==="battle"?[1,2].map(i=>[data["artista"+i+"_nome"],data["artista"+i+"_musica"]]
    .filter(value=>typeof value==="string"&&value.trim()).join(" - ")):
    indexes.map(i=>data["resposta"+i]);
  const populated=options.flatMap((label,index)=>typeof label==="string"&&label.trim()?[{label,index}]:[]);
  const title=kind==="battle"?populated.map(item=>item.label).join(" / "):data.pergunta;
  const answer=kind==="quiz"?populated.findIndex(item=>item.index+1===Number(data.resposta_correta)):null;
  return parseActivityOperation({operationId,expectedVersion:0,kind,state:"draft",title,
    choices:populated.map(item=>item.label),answer});
}

export function activityTransition(current, request) {
  if (!current) return request.expectedVersion === 0 && request.state === "draft";
  if (current.kind !== request.kind || current.version !== request.expectedVersion || current.state === "closed") return false;
  if (current.state === "draft") return request.state !== "closed";
  return request.state === "closed" && request.title === current.title && request.answer === current.answer &&
    JSON.stringify(request.choices) === JSON.stringify(current.choices);
}

export async function recordChange(tx, tenant, actor, operationKind, objectId, operationId, request, result) {
  const [entry] = await tx`
    INSERT INTO housemix_interaction_changes
      (tenant_id, sequence, operation_id, operation_kind, object_id, operator_subject, request, result)
    SELECT ${tenant}, coalesce(max(sequence), 0) + 1, ${operationId}, ${operationKind}, ${objectId},
      ${actor}, ${tx.json(request)}, ${tx.json(result)}
    FROM housemix_interaction_changes WHERE tenant_id = ${tenant}
    RETURNING sequence::text AS cursor`;
  return entry.cursor;
}

export const loadInteractivityEvents = (db, tenant, after) => db`
  SELECT sequence::text, operation_kind AS kind, object_id AS id FROM housemix_interaction_changes
  WHERE tenant_id = ${tenant} AND sequence > ${after}::bigint ORDER BY housemix_interaction_changes.sequence LIMIT 51`;

export function registerInteractivityRoutes(app, db, authenticateDevice, resolveOperatorSession, { onCommitted, waitForChange, isActiveDevice, listenerVotes = false } = {}) {
  function route(method, path, handler) {
    app[method](base + path, authenticateDevice, async (req, res) => {
      res.set("Cache-Control", "no-store");
      try {
        const account = await resolveOperatorSession(req);
        if (!account) return res.status(401).json({ error: "invalid_local_session" });
        return await handler(req, res, req.device.tenant_id, account);
      } catch (error) {
        if (res.destroyed) return;
        if (error?.code === "55000" && error.message === "station_authority_frozen") {
          return res.status(409).json({ error: "station_authority_frozen" });
        }
        return res.status(503).json({ error: "interactivity_unavailable" });
      }
    });
  }

  async function write(req, res, tenant, role, kind, id, operationId, request, apply) {
    const result = await db.begin(async tx => {
      // Serialize the tenant cursor and revalidate access inside the same transaction.
      const [station] = await tx`SELECT id FROM tenants WHERE id = ${tenant} AND status = 'active' FOR UPDATE`;
      const [device] = await tx`SELECT device_role FROM local_devices
        WHERE tenant_id = ${tenant} AND id = ${req.device.id} AND status = 'active' FOR SHARE`;
      const actor = station && device && await resolveOperatorSession(req, tx);
      if (!actor || !(role === editors ? stationEditor(actor) : role.has(actor.role)) || (kind === "activity" && !stationComputer(device))) {
        return outcome(403, "interactivity_write_forbidden");
      }
      const [previous] = await tx`
        SELECT result, sequence::text AS cursor,
          (operation_kind = ${kind} AND object_id = ${id}
           AND operator_subject = ${actor.user_subject} AND request = ${tx.json(request)}) AS matches
        FROM housemix_interaction_changes WHERE tenant_id = ${tenant} AND operation_id = ${operationId}`;
      if (previous) {
        if (!previous.matches) return outcome(409, "idempotency_conflict");
        return { status: 200, value: { ...previous.result, cursor: previous.cursor, duplicate: true } };
      }
      const response = await apply(tx, actor.user_subject);
      if (response.error) return response;
      const cursor = await recordChange(tx, tenant, actor.user_subject, kind, id, operationId, request, response.value);
      await response.afterJournal?.(cursor);
      return { status: response.status, value: { ...response.value, cursor, duplicate: false } };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    if (!result.value.duplicate) {
      try { onCommitted?.(tenant); } catch { /* the committed journal remains readable */ }
    }
    return res.status(result.status).json(result.value);
  }

  route("get", "/activities", async (req, res, tenant, actor) => {
    const { after, kind } = req.query;
    if ((after !== undefined && !isId(after)) || (kind !== undefined && !kinds.has(kind))) {
      return res.status(400).json({ error: "invalid_interactivity_page" });
    }
    const rows = await db`
      SELECT id, kind, version, title, choices,
        CASE WHEN state='open' AND now()>=scheduled_until AND NOT ${stationEditor(actor)} THEN 'closed' ELSE state END AS state,
        scheduled_from, scheduled_until,
        CASE WHEN kind<>'quiz' OR state='closed' OR (state='open' AND now()>=scheduled_until) OR ${stationEditor(actor)}
          THEN media END AS media,
        CASE WHEN state = 'closed' OR (state='open' AND now()>=scheduled_until) OR ${stationEditor(actor)} THEN answer END AS answer
      FROM housemix_interaction_activities WHERE tenant_id = ${tenant}
        AND id > ${after ?? "00000000-0000-0000-0000-000000000000"}::uuid
        AND (${kind ?? null}::text IS NULL OR kind = ${kind ?? null})
        AND (state <> 'draft' OR ${stationEditor(actor)}) ORDER BY id LIMIT 51`;
    return res.json({ rows: rows.slice(0, 50), next: rows.length > 50 ? rows[49].id : null });
  });

  route("put", "/activities/:id", async (req, res, tenant) => {
    const { id } = req.params;
    const request = parseActivityOperation(req.body);
    if (!isId(id) || !request) return res.status(400).json({ error: "invalid_activity_operation" });
    return write(req, res, tenant, editors, "activity", id, request.operationId, request, async tx => {
      const [current] = await tx`SELECT kind, version, state, title, choices, answer, scheduled_from, scheduled_until, media
        FROM housemix_interaction_activities WHERE tenant_id = ${tenant} AND id = ${id} FOR UPDATE`;
      if (!activityTransition(current, request)) return outcome(409, "activity_transition_conflict");
      const { kind, state, title, choices, answer, expectedVersion } = request;
      const schedule=request.schedule===undefined?
        {from:current?.scheduled_from??null,until:current?.scheduled_until??null}:request.schedule;
      if(current?.state==="open"&&(request.schedule!==undefined||request.media!==undefined))return outcome(409,"activity_transition_conflict");
      const media=request.media===undefined?current?.media??null:request.media;
      if(request.media){
        const hashes=[...new Set(Object.values(request.media).map(localCommercialHash))];
        if(hashes.length){
          const [count]=await tx`SELECT count(*)::int AS total FROM housemix_station_media
            WHERE tenant_id=${tenant} AND sha256=ANY(${tx.array(hashes)}::text[]) AND mime LIKE 'image/%'`;
          if(count.total!==hashes.length)return outcome(409,"activity_media_missing");
        }
      }
      const version = expectedVersion + 1;
      if (current) {
        await tx`UPDATE housemix_interaction_activities SET version = ${version}, state = ${state},
          title = ${title}, choices = ${tx.json(choices)}, answer = ${answer},
          scheduled_from=${schedule?.from??null},scheduled_until=${schedule?.until??null},media=${media===null?null:tx.json(media)} WHERE tenant_id = ${tenant} AND id = ${id}`;
      } else {
        await tx`INSERT INTO housemix_interaction_activities (tenant_id, id, kind, version, state, title, choices, answer, scheduled_from, scheduled_until, media)
          VALUES (${tenant}, ${id}, ${kind}, ${version}, ${state}, ${title}, ${tx.json(choices)}, ${answer}, ${schedule?.from??null}, ${schedule?.until??null}, ${media===null?null:tx.json(media)})`;
      }
      return { status: current ? 200 : 201, value: { id, version, state } };
    });
  });

  route("post","/activities/:id/import",async(req,res,tenant)=>{
    const {id}=req.params,{kind,operationId}=req.body??{};
    if(!isId(id)||!isId(operationId)||!kinds.has(kind))return res.status(400).json({error:"invalid_activity_operation"});
    return write(req,res,tenant,editors,"activity",id,operationId,{kind,source:"legacy-history"},async tx=>{
      const [legacy]=await tx`SELECT data FROM housemix_commercial_records
        WHERE tenant_id=${tenant} AND domain=${kind+"-history"} AND id=${id} AND NOT inactive`;
      if(!legacy)return outcome(404,"activity_not_found");
      const input=projectLegacyActivity(kind,legacy.data,operationId);
      if(!input)return outcome(409,"invalid_legacy_activity");
      const {data}=legacy;
      const day=data.data_enquete??data.data_batalha??data.data_quiz;
      const from=typeof data.horario_inicio==="string"?data.horario_inicio.slice(0,5):"";
      const until=typeof data.horario_fim==="string"?data.horario_fim.slice(0,5):"";
      const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
      let scheduled_from=null,scheduled_until=null;
      if(scheduledInstant(day+"T00:00:00.000Z")&&time.test(from)&&time.test(until)&&from!==until){
        const timezone=await stationZone(tx,tenant);
        const [schedule]=await tx`SELECT
          (${day}::date+${from}::time) AT TIME ZONE ${timezone} AS scheduled_from,
          (${day}::date+${until}::time+CASE WHEN ${until}<${from} THEN interval '1 day' ELSE interval '0 days' END)
            AT TIME ZONE ${timezone} AS scheduled_until`;
        ({scheduled_from,scheduled_until}=schedule);
      }
      const legacyMedia=kind==="battle"?{first:data.artista1_imagem,second:data.artista2_imagem}:
        kind==="quiz"?{answer:data.imagem_resposta}:{};
      const media={};
      for(const [key,reference] of Object.entries(legacyMedia)){
        const hash=localCommercialHash(reference);
        if(hash&&(await tx`SELECT 1 FROM housemix_station_media
          WHERE tenant_id=${tenant} AND sha256=${hash} AND mime LIKE 'image/%'`).length)media[key]=reference;
      }
      const [saved]=await tx`INSERT INTO housemix_interaction_activities
        (tenant_id,id,kind,version,state,title,choices,answer,scheduled_from,scheduled_until,media)
        VALUES(${tenant},${id},${kind},1,'draft',${input.title},${tx.json(input.choices)},${input.answer},${scheduled_from},${scheduled_until},${tx.json(media)})
        ON CONFLICT(tenant_id,id) DO NOTHING RETURNING id,kind,version,state,title,choices,answer,scheduled_from,scheduled_until,media`;
      return saved?{status:201,value:saved}:outcome(409,"activity_already_imported");
    });
  });

  route("post", "/activities/:id/votes", async (req, res, tenant) => {
    const { id } = req.params;
    const { operationId, choice } = req.body ?? {};
    if (!isId(id) || !isId(operationId) || !Number.isInteger(choice) || choice < 0 || choice > 9) {
      return res.status(400).json({ error: "invalid_vote" });
    }
    return write(req, res, tenant, participants, "vote", id, operationId, { choice }, async (tx, subject) => {
      const [activity] = await tx`SELECT state, jsonb_array_length(choices) AS size FROM housemix_interaction_activities
        WHERE tenant_id = ${tenant} AND id = ${id}
          AND (scheduled_from IS NULL OR (now()>=scheduled_from AND now()<scheduled_until))`;
      if (!activity || activity.state !== "open" || choice >= activity.size) return outcome(409, "vote_not_available");
      const [vote] = await tx`INSERT INTO housemix_interaction_votes (tenant_id, activity_id, operator_subject, choice)
        VALUES (${tenant}, ${id}, ${subject}, ${choice}) ON CONFLICT DO NOTHING RETURNING choice`;
      if (!vote) return outcome(409, "vote_already_recorded");
      return { status: 201, value: { id, choice } };
    });
  });

  route("get", "/activities/:id/results", async (req, res, tenant, actor) => {
    const { id } = req.params;
    if (!isId(id)) return res.status(400).json({ error: "invalid_activity_id" });
    const result = await db.begin("isolation level repeatable read read only", async tx => {
      const [activity] = await tx`SELECT kind, CASE WHEN state='open' AND now()>=scheduled_until THEN 'closed' ELSE state END AS state,
        choices, answer FROM housemix_interaction_activities
        WHERE tenant_id = ${tenant} AND id = ${id} AND ((state <> 'draft' AND (state='closed' OR scheduled_from IS NULL OR now()>=scheduled_from))
          OR ${stationEditor(actor)})`;
      if (!activity) return null;
      const rows = await tx`SELECT choice, count(*)::int AS votes FROM housemix_interaction_votes
        WHERE tenant_id = ${tenant} AND activity_id = ${id} GROUP BY choice`;
      const totals = new Map(rows.map(row => [row.choice, row.votes]));
      if (listenerVotes) {
        const external = await tx`SELECT choice,count(*)::int AS votes FROM housemix_listener_votes
          WHERE tenant_id=${tenant} AND activity_id=${id} GROUP BY choice`;
        for (const row of external) totals.set(row.choice, (totals.get(row.choice) ?? 0) + row.votes);
      }
      return { id, kind: activity.kind, state: activity.state,
        counts: activity.choices.map((_, choice) => totals.get(choice) ?? 0),
        answer: activity.state === "closed" || stationEditor(actor) ? activity.answer : null };
    });
    if (!result) return res.status(404).json({ error: "activity_not_found" });
    return res.json(result);
  });

  route("get", "/chat", async (req, res, tenant) => {
    const { after } = req.query;
    if (after !== undefined && !validCursor(after)) return res.status(400).json({ error: "invalid_interactivity_cursor" });
    const rows = after === undefined
      ? (await db`SELECT id, sequence::text AS cursor, display_name, message, reply_to_id, created_at
          FROM housemix_interaction_chat WHERE tenant_id = ${tenant} ORDER BY sequence DESC LIMIT 50`).reverse()
      : await db`SELECT id, sequence::text AS cursor, display_name, message, reply_to_id, created_at
          FROM housemix_interaction_chat WHERE tenant_id = ${tenant} AND sequence > ${after}::bigint ORDER BY sequence LIMIT 51`;
    const page = rows.slice(0, 50);
    return res.json({ rows: page, cursor: page.at(-1)?.cursor ?? after ?? "0", hasMore: rows.length > 50 });
  });

  route("post", "/chat", async (req, res, tenant) => {
    const { operationId, displayName, message, replyTo = null } = req.body ?? {};
    if (!isId(operationId) || !bounded(displayName, 80) || !bounded(message, 500) || (replyTo !== null && !isId(replyTo))) {
      return res.status(400).json({ error: "invalid_chat_message" });
    }
    const input = { displayName: displayName.trim(), message: message.trim(), replyTo };
    return write(req, res, tenant, participants, "chat", operationId, operationId, input, async (tx, subject) => {
      if (replyTo && !(await tx`SELECT 1 FROM housemix_interaction_chat WHERE tenant_id = ${tenant} AND id = ${replyTo}`).length) {
        return outcome(409, "chat_reply_not_found");
      }
      return { status: 201, value: { id: operationId }, afterJournal: async cursor => {
        await tx`INSERT INTO housemix_interaction_chat (tenant_id, id, sequence, operator_subject, display_name, message, reply_to_id)
          VALUES (${tenant}, ${operationId}, ${cursor}, ${subject}, ${input.displayName}, ${input.message}, ${replyTo})`;
      } };
    });
  });

  route("get", "/changes", async (req, res, tenant) => {
    const { after = "0", wait_ms: waitMs = "0" } = req.query;
    if (!validCursor(after) || typeof waitMs !== "string" || !/^\d{1,5}$/.test(waitMs) || Number(waitMs) > 25000) {
      return res.status(400).json({ error: "invalid_interactivity_cursor" });
    }
    const shouldWait = Number(waitMs) > 0 && typeof waitForChange === "function";
    const waiter = shouldWait ? waitForChange(tenant, res, Number(waitMs)) : null;
    if (shouldWait && !waiter) {
      return res.set("Retry-After", "2").status(429).json({ error: "too_many_change_waiters" });
    }
    try {
      let rows = await loadInteractivityEvents(db, tenant, after);
      if (!rows.length && waiter) {
        await waiter.ready;
        if (res.destroyed) return;
        const active = isActiveDevice ? await isActiveDevice(req) : (await db`
          SELECT 1 FROM local_devices d JOIN tenants t ON t.id = d.tenant_id
          WHERE d.tenant_id = ${tenant} AND d.id = ${req.device.id} AND d.status = 'active' AND t.status = 'active'`).length > 0;
        if (!active || !await resolveOperatorSession(req)) return res.status(401).json({ error: "invalid_local_session" });
        rows = await loadInteractivityEvents(db, tenant, after);
      }
      const events = rows.slice(0, 50);
      return res.json({ events, cursor: events.at(-1)?.sequence ?? after, hasMore: rows.length > 50 });
    } finally {
      waiter?.finish();
    }
  });

  route("get", "/head", async (_req, res, tenant) => {
    const [row] = await db`SELECT coalesce(max(sequence), 0)::text AS cursor
      FROM housemix_interaction_changes WHERE tenant_id = ${tenant}`;
    return res.json({ ...row, longPoll: typeof waitForChange === "function" });
  });
}
