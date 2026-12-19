import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { recordChange } from "./interactivity-routes.mjs";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const coverPattern = /^\/__housemix_program_media\/([a-f0-9]{64})$/;
export const listenerImageMime = /^image\/(?:png|jpeg|webp|gif|avif)$/;
const hash = value => createHash("sha256").update(value).digest();
export function issueLocalListenerInvite(key,owner,tenant,now=Math.floor(Date.now()/1000)){
  if(!Buffer.isBuffer(key)||key.length!==32||!uuid.test(owner)||!uuid.test(tenant))throw Error("invalid_listener_scope");
  // A local invitation can only create a new voting identity, never log
  // someone into an existing account or impersonate a named listener.
  const payload=Buffer.from(JSON.stringify({owner,tenant,listener:randomUUID(),exp:now+120})).toString("base64url");
  return payload+"."+createHmac("sha256",key).update("housemix-listener-pair-v1."+payload).digest("base64url");
}
export function verifyListenerAssertion(token, key, now = Math.floor(Date.now()/1000)) {
  if (!key || typeof token !== "string" || !/^[A-Za-z0-9_-]{20,400}\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [payload, signature] = token.split(".");
  const expected = createHmac("sha256",key).update("housemix-listener-pair-v1."+payload).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature,"base64url"))) return null;
  try {
    const value = JSON.parse(Buffer.from(payload,"base64url").toString("utf8"));
    return typeof value.owner === "string" && uuid.test(value.owner) && typeof value.listener === "string" &&
      uuid.test(value.listener) && Number.isSafeInteger(value.exp) && value.exp>now && value.exp<=now+300 ? value : null;
  } catch { return null; }
}

export function registerListenerVotes(app, db, authenticateDevice, resolveOperatorSession, { pairingKey, onCommitted } = {}) {
  const activeActivity = (tenant, kind) => db`SELECT id,title,choices,media FROM housemix_interaction_activities
    WHERE tenant_id=${tenant} AND kind=${kind} AND state='open'
      AND (scheduled_from IS NULL OR (now()>=scheduled_from AND now()<scheduled_until)) ORDER BY id LIMIT 1`;
  const closedQuiz = (tenant,id) => db`SELECT id,answer,choices,media FROM housemix_interaction_activities
    WHERE tenant_id=${tenant} AND id=${id} AND kind='quiz'
      AND (state='closed' OR (state='open' AND now()>=scheduled_until))`;
  const scopeAllowed = async (req,tenant) => {
    const [scope]=await db`SELECT a.plan,a.epoch::text,a.frozen FROM housemix_local_authority a
      JOIN tenants t ON t.id=a.tenant_id WHERE t.id=${tenant} AND t.status='active'`;
    return scope&&!scope.frozen&&scope.plan===req.get("x-housemix-vote-plan")&&scope.epoch===req.get("x-housemix-vote-epoch");
  };

  const serveImage = (fields, selectActivity) => async (req,res) => {
    res.set("Cache-Control","no-store");
    const tenant=req.get("x-housemix-vote-tenant"), {sha}=req.params;
    if (!uuid.test(tenant ?? "") || !/^[a-f0-9]{64}$/.test(sha) ||
        (req.params.id!==undefined&&!uuid.test(req.params.id))) return res.sendStatus(404);
    try {
      const [image]=await db`SELECT m.mime,m.content FROM housemix_station_media m
        JOIN housemix_local_authority a ON a.tenant_id=m.tenant_id
        JOIN tenants t ON t.id=m.tenant_id
        JOIN LATERAL (${selectActivity(tenant,req.params.id)}) activity
          ON EXISTS (SELECT 1 FROM jsonb_each_text(activity.media) entry
            WHERE entry.key=ANY(${db.array(fields)}::text[]) AND entry.value=${"/__housemix_program_media/"+sha})
        WHERE m.tenant_id=${tenant} AND m.sha256=${sha} AND t.status='active' AND NOT a.frozen
          AND a.plan=${req.get("x-housemix-vote-plan") ?? ""} AND a.epoch::text=${req.get("x-housemix-vote-epoch") ?? ""}`;
      if (!image || !listenerImageMime.test(image.mime)) return res.sendStatus(404);
      return res.set("X-Content-Type-Options","nosniff").type(image.mime).send(image.content);
    } catch { return res.sendStatus(503); }
  };
  app.get("/v1/listeners/active-poll/cover/:sha", serveImage(["cover"],tenant=>activeActivity(tenant,"poll")));
  app.get("/v1/listeners/active-battle/media/:sha", serveImage(["first","second"],tenant=>activeActivity(tenant,"battle")));
  app.get("/v1/listeners/quiz-results/:id/media/:sha", serveImage(["answer"],closedQuiz));

  app.get("/v1/listeners/quiz-results/:id", async (req,res) => {
    res.set("Cache-Control","no-store");
    const tenant=req.get("x-housemix-vote-tenant"), {id}=req.params;
    if(!uuid.test(tenant??"")||!uuid.test(id))return res.status(404).json({error:"not_found"});
    try {
      if(!await scopeAllowed(req,tenant))return res.status(409).json({error:"listener_poll_unavailable"});
      const [quiz]=await closedQuiz(tenant,id);
      return res.json({result:quiz?{id:quiz.id,answer:quiz.choices[quiz.answer],
        imageHash:coverPattern.exec(quiz.media?.answer??"")?.[1]}:null});
    } catch { return res.status(503).json({error:"listener_poll_unavailable"}); }
  });

  for(const kind of ["poll","battle","quiz"]) app.get("/v1/listeners/active-"+kind, async (req,res) => {
    res.set("Cache-Control","no-store");
    const tenant=req.get("x-housemix-vote-tenant");
    if (!uuid.test(tenant ?? "")) return res.status(400).json({error:"invalid_poll_scope"});
    try {
      if(!await scopeAllowed(req,tenant))
        return res.status(409).json({error:"listener_poll_unavailable"});
      const [poll]=await activeActivity(tenant,kind);
      if(!poll)return res.json({[kind]:null});
      const rows=await db`SELECT choice,count(*)::int AS total FROM (
        SELECT choice FROM housemix_listener_votes WHERE tenant_id=${tenant} AND activity_id=${poll.id}
        UNION ALL SELECT choice FROM housemix_interaction_votes WHERE tenant_id=${tenant} AND activity_id=${poll.id}
      ) votes GROUP BY choice`;
      const token=/^Bearer ([a-zA-Z0-9_-]{43})$/.exec(req.get("authorization")??"")?.[1];
      const [own]=token?await db`SELECT v.choice FROM housemix_listener_votes v JOIN housemix_listener_credentials c
        USING(tenant_id,listener_id) WHERE v.tenant_id=${tenant} AND v.activity_id=${poll.id}
        AND c.credential_hash=${hash(token)} AND c.revoked_at IS NULL AND c.expires_at>now()`:[];
      const {id,title,choices,media}=poll;
      const images=kind==="poll"?{coverHash:coverPattern.exec(media?.cover ?? "")?.[1]}:
        kind==="battle"?{optionHashes:["first","second"].map(field=>coverPattern.exec(media?.[field] ?? "")?.[1]??null)}:{};
      return res.json({[kind]:{id,title,choices,...images,
        counts:choices.map((_,index)=>rows.find(row=>row.choice===index)?.total??0),
        myChoice:own?.choice??null}});
    } catch { return res.status(503).json({error:"listener_poll_unavailable"}); }
  });
  app.post("/v1/listeners/pair", async (req,res) => {
    res.set("Cache-Control","no-store");
    const assertion = verifyListenerAssertion(req.body?.assertion,pairingKey);
    const tenant = req.get("x-housemix-vote-tenant");
    if (!assertion || !uuid.test(tenant ?? "") || (assertion.tenant!==undefined&&assertion.tenant!==tenant)) return res.status(401).json({error:"invalid_listener_pairing"});
    try {
      const token = createHmac("sha256",pairingKey)
        .update(`housemix-listener-token-v2:${tenant}:${assertion.listener}:${assertion.exp}`).digest("base64url");
      const expirySeconds = assertion.exp + 86400 - 300;
      const valid = await db.begin(async tx => {
        const [scope] = await tx`SELECT a.plan,a.epoch::text,a.frozen FROM housemix_station_imports i
          JOIN tenants t ON t.id=i.tenant_id JOIN housemix_local_authority a ON a.tenant_id=t.id
          WHERE t.id=${tenant} AND t.status='active' AND i.source_owner_id=${assertion.owner} FOR SHARE OF a,t`;
        if (!scope || scope.frozen || scope.plan!==req.get("x-housemix-vote-plan") ||
            scope.epoch!==req.get("x-housemix-vote-epoch")) return false;
        if(assertion.tenant){
          const [issued]=await tx`INSERT INTO housemix_listener_credentials(tenant_id,listener_id,credential_hash,expires_at)
            VALUES(${tenant},${assertion.listener},${hash(token)},to_timestamp(${expirySeconds}))
            ON CONFLICT (tenant_id,listener_id) DO NOTHING RETURNING expires_at`;
          return issued;
        }
        await tx`INSERT INTO housemix_listener_credentials(tenant_id,listener_id,credential_hash,expires_at)
          VALUES(${tenant},${assertion.listener},${hash(token)},to_timestamp(${expirySeconds}))
          ON CONFLICT (tenant_id,listener_id) DO UPDATE
          SET credential_hash=excluded.credential_hash, expires_at=excluded.expires_at
          WHERE housemix_listener_credentials.revoked_at IS NULL
            AND housemix_listener_credentials.expires_at<excluded.expires_at`;
        const [active] = await tx`SELECT expires_at FROM housemix_listener_credentials WHERE tenant_id=${tenant}
          AND listener_id=${assertion.listener} AND credential_hash=${hash(token)} AND revoked_at IS NULL AND expires_at>now()`;
        return active;
      });
      return valid ? res.status(200).json({token,expiresAt:valid.expires_at}) : res.status(409).json({error:"listener_pairing_unavailable"});
    } catch { return res.status(503).json({error:"listener_pairing_unavailable"}); }
  });
  app.post("/v1/interactivity/listener-credentials", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const { listenerId } = req.body ?? {};
    if (typeof listenerId !== "string" || !uuid.test(listenerId)) return res.status(400).json({ error:"invalid_listener" });
    if (req.device.device_role !== "primary_server") return res.status(403).json({ error:"listener_issuance_forbidden" });
    try {
      const result = await db.begin(async tx => {
        const [active] = await tx`SELECT t.id FROM tenants t JOIN local_devices d ON d.tenant_id=t.id
          WHERE t.id=${req.device.tenant_id} AND d.id=${req.device.id} AND t.status='active' AND d.status='active'
          AND d.device_role='primary_server' FOR SHARE OF t,d`;
        const account = active && await resolveOperatorSession(req, tx);
        if (!account || !["owner", "admin"].includes(account.role)) return null;
        const token = randomBytes(32).toString("base64url");
        const [saved] = await tx`INSERT INTO housemix_listener_credentials(tenant_id,listener_id,credential_hash,expires_at)
          VALUES(${active.id},${listenerId},${hash(token)},now()+interval '1 day')
          ON CONFLICT (tenant_id,listener_id) DO NOTHING RETURNING expires_at`;
        return saved ? { token, expiresAt:saved.expires_at } : false;
      });
      if (result === null) return res.status(403).json({ error:"listener_issuance_forbidden" });
      if (!result) return res.status(409).json({ error:"listener_already_enrolled" });
      return res.status(201).json(result);
    } catch {
      return res.status(503).json({ error:"listener_issuance_unavailable" });
    }
  });

  app.post("/v1/listeners/activities/:activityId/votes", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const token = /^Bearer ([a-zA-Z0-9_-]{43})$/.exec(req.get("authorization") ?? "")?.[1];
    if (!token) return res.status(401).json({ error:"invalid_listener_credentials" });
    const { activityId } = req.params;
    const { operationId, choice } = req.body ?? {};
    if (!uuid.test(activityId) || typeof operationId !== "string" || !uuid.test(operationId) ||
        !Number.isInteger(choice) || choice < 0 || choice > 9) return res.status(400).json({ error:"invalid_vote" });
    try {
      const result = await db.begin(async tx => {
        const digest=hash(token);
        const [credential]=await tx`SELECT tenant_id FROM housemix_listener_credentials
          WHERE credential_hash=${digest} AND revoked_at IS NULL AND expires_at>now()`;
        if(!credential)return {status:401,error:"invalid_listener_credentials"};
        // Take the same station lock as operator mutations before allocating a journal sequence.
        const [station]=await tx`SELECT id FROM tenants
          WHERE id=${credential.tenant_id} AND status='active' FOR UPDATE`;
        if(!station)return {status:401,error:"invalid_listener_credentials"};
        const [listener] = await tx`SELECT c.tenant_id,c.listener_id FROM housemix_listener_credentials c
          WHERE c.tenant_id=${station.id} AND c.credential_hash=${digest} AND c.revoked_at IS NULL AND c.expires_at>now()
          FOR SHARE OF c`;
        if (!listener) return { status:401, error:"invalid_listener_credentials" };
        const { tenant_id: tenant, listener_id: id } = listener;
        const gatewayTenant = req.get("x-housemix-vote-tenant");
        const gatewayPlan = req.get("x-housemix-vote-plan");
        const gatewayEpoch = req.get("x-housemix-vote-epoch");
        if (gatewayTenant !== undefined || gatewayPlan !== undefined || gatewayEpoch !== undefined) {
          if (gatewayTenant !== tenant) return {status:401,error:"invalid_listener_credentials"};
          const [authority] = await tx`SELECT plan,epoch::text,frozen FROM housemix_local_authority
            WHERE tenant_id=${tenant} FOR SHARE`;
          if (!authority || authority.frozen || authority.plan !== gatewayPlan ||
              authority.epoch !== gatewayEpoch) return {status:409,error:"station_authority_frozen"};
        }
        const [activity] = await tx`SELECT state,jsonb_array_length(choices) AS size FROM housemix_interaction_activities
          WHERE tenant_id=${tenant} AND id=${activityId}
            AND (scheduled_from IS NULL OR (now()>=scheduled_from AND now()<scheduled_until)) FOR SHARE`;
        const [previous] = await tx`SELECT choice,operation_id FROM housemix_listener_votes
          WHERE tenant_id=${tenant} AND activity_id=${activityId} AND listener_id=${id}`;
        if (previous) return previous.operation_id === operationId && previous.choice === choice
          ? {status:200, choice} : {status:409, error:"vote_already_recorded"};
        if (!activity || activity.state !== "open" || choice >= activity.size) return {status:409,error:"vote_not_available"};
        const [saved] = await tx`INSERT INTO housemix_listener_votes(tenant_id,activity_id,listener_id,operation_id,choice)
          VALUES(${tenant},${activityId},${id},${operationId},${choice}) ON CONFLICT DO NOTHING RETURNING choice`;
        if (saved) {
          await recordChange(tx,tenant,null,"vote",activityId,randomUUID(),{},{id:activityId,choice});
          return {status:201,choice,tenant};
        }
        const [confirmed] = await tx`SELECT choice FROM housemix_listener_votes WHERE tenant_id=${tenant}
          AND activity_id=${activityId} AND listener_id=${id} AND operation_id=${operationId}`;
        return confirmed?.choice === choice ? {status:200,choice} : {status:409,error:"vote_already_recorded"};
      });
      if(result.tenant){try{onCommitted?.(result.tenant);}catch{/* The committed event stays readable. */}}
      return res.status(result.status).json(result.error ? {error:result.error} : {activityId,choice:result.choice});
    } catch (error) {
      if (error?.code === "55000") return res.status(409).json({ error:"station_authority_frozen" });
      return res.status(503).json({ error:"listener_vote_unavailable" });
    }
  });
}
