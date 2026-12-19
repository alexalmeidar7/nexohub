import {sign,verify,createPublicKey} from "node:crypto";
import {verifyAuthority} from "./authority-control.mjs";
import {frozenDigest} from "./station-authority.mjs";

// Return of a former writer (A) after an automatic takeover by its successor
// (B). A applies exactly what B journaled since the takeover, once:
//  * every B journal entry is copied into A's sync_outbox under B's
//    idempotency key (ON CONFLICT DO NOTHING); an entry already copied is
//    never applied again;
//  * an upsert only touches a row whose content differs;
//  * a deletion is never applied: it is queued in housemix_return_pending;
//  * what A wrote after the fork point is preserved in
//    housemix_return_divergence before B's version is applied.
// Convergence is proven only when B is frozen for A and the digests match;
// then A becomes B's fenced replica and the regular planned handoff applies.
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const plans=["A","B","C"];
const SEQ_WINDOW=1000n;

// ---------- node-signed journal requests (successor side) ----------
const requestMessage=(method,path,timestamp,node)=>Buffer.from(JSON.stringify(["housemix-journal-v1",method,path,timestamp,node]));
export function signJournalRequest({method="GET",path,node,nodeKey,now=Date.now()}){
  const timestamp=String(now);
  return {"x-housemix-node":node,"x-housemix-timestamp":timestamp,
    "x-housemix-signature":sign(null,requestMessage(method,path,timestamp,node),nodeKey).toString("base64url")};
}
function verifyJournalRequest(req,nodes,self,now=Date.now()){
  const node=req.get("x-housemix-node"),timestamp=req.get("x-housemix-timestamp"),signature=req.get("x-housemix-signature");
  if(!plans.includes(node)||node===self||!nodes[node]||!/^\d{13}$/.test(timestamp??"")||Math.abs(now-Number(timestamp))>60_000||
     !/^[A-Za-z0-9_-]{86}$/.test(signature??""))return false;
  return verify(null,requestMessage(req.method,req.originalUrl,timestamp,node),nodes[node],Buffer.from(signature,"base64url"));
}

async function journaledTables(db){
  const rows=await db`SELECT c.relname AS name FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    WHERE t.tgname='housemix_row_journal' AND c.relnamespace='public'::regnamespace`;
  return new Set(rows.map(r=>r.name));
}
async function primaryKey(db,table){
  const rows=await db`SELECT a.attname AS name FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey)
    WHERE i.indrelid=${"public."+table}::regclass AND i.indisprimary ORDER BY array_position(i.indkey,a.attnum)`;
  return rows.map(r=>r.name);
}

export function registerJournalRoutes(app,db,{tenantId,plan,nodes}){
  const guard=(req,res,next)=>verifyJournalRequest(req,nodes,plan)?next():res.status(401).json({error:"node_signature_required"});
  // Journal entries written by this node, and non-journal outbox entries
  // after the fork cursor (device feeds), in a stable order.
  app.get("/v1/authority/journal",guard,async(req,res)=>{
    res.set("Cache-Control","no-store");
    const kind=req.query.kind==="feed"?"feed":"row";
    const after=String(req.query.after??"0"),limit=Math.min(Number(req.query.limit??250),250);
    if(!/^\d{1,19}$/.test(after)&&kind==="row"||!Number.isInteger(limit)||limit<1)return res.status(400).json({error:"invalid_journal_query"});
    try{
      const [authority]=await db`SELECT plan,epoch::text,frozen,target_plan FROM housemix_local_authority WHERE tenant_id=${tenantId}`;
      const [takeover]=await db`SELECT from_epoch::text,to_epoch::text,fork_point FROM housemix_authority_takeovers
        WHERE tenant_id=${tenantId} AND recorded_role='successor' ORDER BY from_epoch DESC LIMIT 1`;
      if(!authority||!takeover)return res.status(404).json({error:"takeover_not_found"});
      let entries;
      if(kind==="row"){
        entries=await db`SELECT id,aggregate_type,aggregate_id,operation,payload,idempotency_key,origin_device_id,
          authority_epoch::text,source_plan,journal_seq::text,
          to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at FROM sync_outbox
          WHERE tenant_id=${tenantId} AND journal_seq IS NOT NULL AND source_plan=${plan}
            AND authority_epoch>=${takeover.to_epoch} AND journal_seq>${after}
          ORDER BY journal_seq LIMIT ${limit}`;
      }else{
        const cursor=req.query.after_id?{at:String(req.query.after_at),id:String(req.query.after_id)}:takeover.fork_point.outbox;
        if(cursor&&(!uuid.test(cursor.id)||Number.isNaN(Date.parse(cursor.created_at??cursor.at))))return res.status(400).json({error:"invalid_journal_query"});
        const at=cursor?(cursor.created_at??cursor.at):"1970-01-01T00:00:00Z";
        entries=await db`SELECT id,aggregate_type,aggregate_id,operation,payload,idempotency_key,origin_device_id,
          to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at FROM sync_outbox
          WHERE tenant_id=${tenantId} AND journal_seq IS NULL
            AND (created_at,id)>(${at}::text::timestamptz,${cursor?.id??"00000000-0000-0000-0000-000000000000"}::uuid)
          ORDER BY created_at,id LIMIT ${limit}`;
      }
      return res.json({authority,takeover:{fromEpoch:takeover.from_epoch,toEpoch:takeover.to_epoch,forkPoint:takeover.fork_point},entries});
    }catch{return res.status(503).json({error:"journal_unavailable"})}
  });
  // Which of these idempotency keys exist here (bounded).
  app.post("/v1/authority/keys",guard,async(req,res)=>{
    const keys=req.body?.keys;
    if(!Array.isArray(keys)||keys.length>250||!keys.every(k=>typeof k==="string"&&k.length<=160))return res.status(400).json({error:"invalid_keys"});
    try{
      const rows=await db`SELECT idempotency_key FROM sync_outbox WHERE tenant_id=${tenantId} AND idempotency_key=ANY(${keys}::text[])`;
      return res.json({present:rows.map(r=>r.idempotency_key)});
    }catch{return res.status(503).json({error:"journal_unavailable"})}
  });
  // Current rows on this node for keys the former writer changed alone.
  app.post("/v1/authority/rows",guard,async(req,res)=>{
    const items=req.body?.items;
    if(!Array.isArray(items)||items.length>100)return res.status(400).json({error:"invalid_rows"});
    try{
      const allowed=await journaledTables(db);
      const out=[];
      for(const {table,key} of items){
        if(!allowed.has(table)||!key||typeof key!=="object"||key.tenant_id!==tenantId)return res.status(400).json({error:"invalid_rows"});
        const pk=await primaryKey(db,table);
        if(pk.length!==Object.keys(key).length||!pk.every(c=>Object.hasOwn(key,c)))return res.status(400).json({error:"invalid_rows"});
        const [row]=await db`SELECT to_jsonb(t) AS row FROM ${db("public."+table)} t
          WHERE t.tenant_id=${tenantId} AND (SELECT jsonb_object_agg(k,to_jsonb(t)->k) FROM unnest(${pk}::text[]) k)=${db.json(key)}::jsonb`;
        let value=row?.row??null;
        if(value&&table==="housemix_station_media"){const {content,...rest}=value;value={...rest,content_omitted:true};}
        out.push({table,key,row:value});
      }
      return res.json({rows:out});
    }catch{return res.status(503).json({error:"journal_unavailable"})}
  });
}

// ---------- reconciliation (returning node side) ----------
async function applyRow(tx,table,payload){
  const pk=await primaryKey(tx,table);
  const cols=(await tx`SELECT a.attname AS name FROM pg_attribute a WHERE a.attrelid=${"public."+table}::regclass
    AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`).map(r=>r.name);
  const q=n=>'"'+n.replaceAll('"','""')+'"';
  const set=cols.filter(c=>!pk.includes(c)).map(c=>`${q(c)}=EXCLUDED.${q(c)}`);
  const conflict=set.length?`DO UPDATE SET ${set.join(",")} WHERE (${q(table)}.*) IS DISTINCT FROM (EXCLUDED.*)`:"DO NOTHING";
  const result=await tx.unsafe(`INSERT INTO public.${q(table)} SELECT * FROM jsonb_populate_record(NULL::public.${q(table)}, $1::jsonb)
    ON CONFLICT (${pk.map(q).join(",")}) ${conflict}`,[payload]);
  return result.count;
}

async function withUnfrozen(db,tenantId,target,work){
  return db.begin(async tx=>{
    const [a]=await tx`SELECT plan,epoch::text,frozen,target_plan,superseded_by_epoch::text FROM housemix_local_authority
      WHERE tenant_id=${tenantId} FOR UPDATE`;
    if(!a?.frozen||!a.superseded_by_epoch||a.target_plan!==target)throw Error("return_requires_superseded_node");
    await tx`SELECT set_config('housemix.journal_suppress','on',true)`;
    await tx`UPDATE housemix_local_authority SET frozen=false,target_plan=NULL WHERE tenant_id=${tenantId}`;
    const result=await work(tx,a);
    await tx`UPDATE housemix_local_authority SET frozen=true,target_plan=${target} WHERE tenant_id=${tenantId}`;
    return result;
  });
}

async function pending(tx,tenantId,table,key,reason,epoch,detail=null){
  await tx`INSERT INTO housemix_return_pending(tenant_id,table_name,row_key,reason,successor_epoch,detail)
    VALUES(${tenantId},${table},${tx.json(key)},${reason},${epoch},${detail?tx.json(detail):null})
    ON CONFLICT (tenant_id,table_name,row_key,reason) DO NOTHING`;
}

// remote: {journal(params)->json, keys(keys)->json, rows(items)->json}
export async function reconcileReturn(db,{tenantId,plan,remote,freeze,successorKey}){
  if(!uuid.test(tenantId??"")||!plans.includes(plan))throw Error("invalid_return_target");
  const [state]=await db`SELECT a.plan,a.epoch::text,a.frozen,a.target_plan,a.superseded_by_epoch::text,
      t.to_plan,t.from_epoch::text FROM housemix_local_authority a
    JOIN housemix_authority_takeovers t ON t.tenant_id=a.tenant_id AND t.recorded_role='superseded' AND t.from_epoch=a.epoch
    WHERE a.tenant_id=${tenantId}`;
  if(!state||state.plan!==plan||!state.frozen||!state.superseded_by_epoch)throw Error("return_requires_superseded_node");
  const successor=state.to_plan,successorEpoch=state.superseded_by_epoch;
  const first=await remote.journal({kind:"row",after:"0",limit:1});
  if(first.takeover.fromEpoch!==state.epoch||first.takeover.toEpoch!==successorEpoch)throw Error("return_takeover_mismatch");
  const fork=first.takeover.forkPoint;
  const report={divergent:0,applied:0,unchanged:0,duplicates:0,pending:0,restoredFromSuccessor:0,feed:0};

  // 1. Preserve what this node wrote after the fork point (once per return).
  const [run]=await db`SELECT 1 FROM housemix_return_runs WHERE tenant_id=${tenantId} AND successor_epoch=${successorEpoch}`;
  if(!run){
    const floor=(BigInt(fork.formerJournalSeq??"0")-SEQ_WINDOW);
    const candidates=await db`SELECT id,aggregate_type,aggregate_id,operation,payload,idempotency_key,authority_epoch::text AS epoch,journal_seq
      FROM sync_outbox WHERE tenant_id=${tenantId} AND (
        (journal_seq IS NOT NULL AND source_plan=${plan} AND authority_epoch=${state.epoch} AND journal_seq>${floor.toString()})
        OR (journal_seq IS NULL AND (created_at,id)>(${fork.outbox?.created_at??"1970-01-01T00:00:00Z"}::text::timestamptz,
            ${fork.outbox?.id??"00000000-0000-0000-0000-000000000000"}::uuid)))`;
    const present=new Set();
    for(let i=0;i<candidates.length;i+=250){
      const {present:found}=await remote.keys(candidates.slice(i,i+250).map(c=>c.idempotency_key));
      for(const k of found)present.add(k);
    }
    const divergent=candidates.filter(c=>!present.has(c.idempotency_key));
    await withUnfrozen(db,tenantId,successor,async tx=>{
      for(const d of divergent){
        const table=d.aggregate_type.startsWith("row:")?d.aggregate_type.slice(4):"sync_outbox";
        const key=d.aggregate_type.startsWith("row:")?JSON.parse(d.aggregate_id):{id:d.id};
        let current=null;
        if(table!=="sync_outbox"){
          const [row]=await tx`SELECT to_jsonb(t) AS row FROM ${tx("public."+table)} t
            WHERE t.tenant_id=${tenantId} AND (SELECT jsonb_object_agg(k,to_jsonb(t)->k) FROM jsonb_object_keys(${tx.json(key)}::jsonb) k)=${tx.json(key)}::jsonb`;
          current=row?.row??null;
          if(current&&table==="housemix_station_media"){delete current.content;current.content_omitted=true;}
        }
        await tx`INSERT INTO housemix_return_divergence(tenant_id,outbox_id,authority_epoch,table_name,row_key,operation,payload,current_row,successor_epoch)
          VALUES(${tenantId},${d.id},${d.epoch??state.epoch},${table},${tx.json(key)},${d.operation},${d.payload?tx.json(d.payload):null},
            ${current?tx.json(current):null},${successorEpoch}) ON CONFLICT (tenant_id,outbox_id) DO NOTHING`;
      }
      await tx`INSERT INTO housemix_return_runs(tenant_id,successor_epoch,divergent_entries)
        VALUES(${tenantId},${successorEpoch},${divergent.length})`;
    });
    report.divergent=divergent.length;
  }

  // 2. Apply the successor's journal in order; already copied entries are skipped.
  const touched=new Set();
  let after="0";
  for(;;){
    const page=await remote.journal({kind:"row",after,limit:250});
    if(!page.entries.length)break;
    await withUnfrozen(db,tenantId,successor,async tx=>{
      for(const e of page.entries){
        const table=e.aggregate_type.slice(4);
        touched.add(table+"|"+e.aggregate_id);
        const copied=await tx`INSERT INTO sync_outbox(id,tenant_id,origin_device_id,aggregate_type,aggregate_id,operation,payload,
            idempotency_key,created_at,authority_epoch,source_plan,journal_seq)
          VALUES(${e.id},${tenantId},${e.origin_device_id},${e.aggregate_type},${e.aggregate_id},${e.operation},
            ${e.payload?tx.json(e.payload):null},${e.idempotency_key},${e.created_at}::text::timestamptz,${e.authority_epoch},${e.source_plan},${e.journal_seq})
          ON CONFLICT DO NOTHING RETURNING id`;
        if(!copied.length){report.duplicates++;continue;}
        if(e.operation==="delete"){await pending(tx,tenantId,table,JSON.parse(e.aggregate_id),"successor_deleted",successorEpoch);report.pending++;continue;}
        if(e.payload.content_omitted===true){
          const [media]=await tx`SELECT 1 FROM housemix_station_media WHERE tenant_id=${tenantId} AND sha256=${e.payload.sha256}`;
          if(!media){await pending(tx,tenantId,table,JSON.parse(e.aggregate_id),"media_content_required",successorEpoch);report.pending++;}
          else report.unchanged++;
          continue;
        }
        if(await applyRow(tx,table,e.payload))report.applied++;else report.unchanged++;
      }
    });
    after=page.entries.at(-1).journal_seq;
  }
  // 3. Device feed entries written by the successor after the fork point.
  let cursor=null;
  for(;;){
    const page=await remote.journal({kind:"feed",limit:250,...(cursor?{after_at:cursor.created_at,after_id:cursor.id}:{})});
    if(!page.entries.length)break;
    await withUnfrozen(db,tenantId,successor,async tx=>{
      for(const e of page.entries){
        const copied=await tx`INSERT INTO sync_outbox(id,tenant_id,origin_device_id,aggregate_type,aggregate_id,operation,payload,idempotency_key,created_at)
          VALUES(${e.id},${tenantId},${e.origin_device_id},${e.aggregate_type},${e.aggregate_id},${e.operation},
            ${e.payload?tx.json(e.payload):null},${e.idempotency_key},${e.created_at}::text::timestamptz) ON CONFLICT DO NOTHING RETURNING id`;
        if(copied.length)report.feed++;else report.duplicates++;
      }
    });
    cursor=page.entries.at(-1);
  }
  // 4. Rows only this node changed: take the successor's current version.
  const lonely=await db`SELECT DISTINCT table_name,row_key FROM housemix_return_divergence
    WHERE tenant_id=${tenantId} AND successor_epoch=${successorEpoch} AND table_name<>'sync_outbox'`;
  const items=lonely.filter(r=>!touched.has(r.table_name+"|"+JSON.stringify(r.row_key))&&
    ![...touched].some(t=>{const [tb,k]=[t.slice(0,t.indexOf("|")),t.slice(t.indexOf("|")+1)];
      return tb===r.table_name&&JSON.stringify(JSON.parse(k))===JSON.stringify(r.row_key)}));
  for(let i=0;i<items.length;i+=100){
    const {rows}=await remote.rows(items.slice(i,i+100).map(r=>({table:r.table_name,key:r.row_key})));
    await withUnfrozen(db,tenantId,successor,async tx=>{
      for(const r of rows){
        if(!r.row){await pending(tx,tenantId,r.table,r.key,"former_only",successorEpoch);report.pending++;continue;}
        if(r.row.content_omitted===true)continue;
        if(await applyRow(tx,r.table,r.row))report.restoredFromSuccessor++;
      }
    });
  }

  const [open]=await db`SELECT count(*)::int AS n FROM housemix_return_pending WHERE tenant_id=${tenantId}
    AND successor_epoch=${successorEpoch} AND resolved_at IS NULL`;
  report.openPending=open.n;
  // 5. Close only against a frozen successor with a matching digest.
  if(!freeze)return {state:"caught_up",successor,successorEpoch,report};
  const t=verifyAuthority("frozen",freeze,successorKey);
  if(t.tenantId!==tenantId||t.from!==successor||t.to!==plan||t.epoch!==successorEpoch)throw Error("return_freeze_mismatch");
  const latest=await remote.journal({kind:"row",after,limit:1});
  if(!latest.authority.frozen||latest.authority.target_plan!==plan||latest.authority.epoch!==successorEpoch||latest.entries.length)
    throw Error("return_successor_not_frozen");
  if(open.n)return {state:"pending_approval",successor,successorEpoch,report};
  return db.begin("isolation level repeatable read",async tx=>{
    const digest=await frozenDigest(tx,tenantId);
    if(digest!==t.digest)return {state:"digest_mismatch",successor,successorEpoch,report};
    // This node now mirrors the successor's fenced state; the regular
    // ready/grant/activate handoff returns authority to it.
    await tx`UPDATE housemix_local_authority SET plan=${successor},epoch=${successorEpoch},frozen=true,target_plan=${plan},
      superseded_by_epoch=NULL WHERE tenant_id=${tenantId}`;
    return {state:"ready_for_handoff",successor,successorEpoch,digest,report};
  });
}
