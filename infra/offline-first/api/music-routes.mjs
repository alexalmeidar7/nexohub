import { validateMusicInput,musicTransition,label,validTrack } from "./music-state.mjs";
import { blockedImages,findCuriosity } from "./music-texts.mjs";
import { validCursor } from "./program-routes.mjs";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const loadMusicEvents=(db,tenant,after)=>db`
  SELECT id,sequence::text,data FROM housemix_local_music_events
  WHERE tenant_id=${tenant} AND sequence>${after}::bigint ORDER BY sequence LIMIT 51
`;
export async function musicCursorExists(db,tenant,cursor){
  return cursor==="0"||(await db`SELECT 1 FROM housemix_local_music_events WHERE tenant_id=${tenant} AND sequence=${cursor}::bigint`).length>0;
}
export async function acknowledgeMusic(db,tenant,device,cursor){
  const [receipt]=await db`
    INSERT INTO housemix_local_music_checkpoints (tenant_id,device_id,sequence)
    SELECT tenant_id,${device},sequence FROM housemix_local_music_events WHERE tenant_id=${tenant} AND sequence=${cursor}::bigint
    ON CONFLICT (tenant_id,device_id) DO UPDATE SET sequence=greatest(housemix_local_music_checkpoints.sequence,excluded.sequence)
    RETURNING sequence::text AS cursor
  `;
  return receipt;
}
export function registerMusicRoutes(app,db,authenticateDevice,resolveSession,wake){
  const route=(method,path,handler)=>app[method](path,authenticateDevice,async(req,res)=>{
    res.set("Cache-Control","no-store");
    try{
      if(!await resolveSession(req))return res.status(401).json({error:"invalid_local_session"});
      await handler(req,res,req.device.tenant_id);
    }catch{if(!res.headersSent&&!res.destroyed)res.status(503).json({error:"local_music_unavailable"});}
  });
  route("get","/v1/music/binding",async(_req,res,tenant)=>{
    const [binding]=await db`SELECT i.source_owner_id AS "sourceOwner",i.source_station_id AS "sourceStation",t.slug
      FROM housemix_music_imports i JOIN tenants t ON t.id=i.tenant_id WHERE i.tenant_id=${tenant} AND t.status='active'`;
    if(!binding)return res.status(409).json({error:"music_station_import_required"});
    res.json(binding);
  });
  route("get","/v1/music",async(_req,res,tenant)=>{
    const snapshot=await db.begin("isolation level repeatable read read only",async tx=>{
      const [row]=await tx`SELECT sequence::text AS cursor,data FROM housemix_local_music_state WHERE tenant_id=${tenant}`;
      const history=await tx`SELECT id,start_ms::text,artista,musica,duration_seconds FROM (
        SELECT id,start_ms,artista,musica,duration_seconds FROM housemix_local_music_plays WHERE tenant_id=${tenant}
        UNION ALL
        SELECT id,observed_ms AS start_ms,artista,musica,0 AS duration_seconds FROM housemix_local_music_legacy_plays WHERE tenant_id=${tenant}
      ) AS plays ORDER BY start_ms::bigint DESC,id DESC LIMIT 50`;
      return {cursor:row?.cursor??"0",state:row?.data??null,history};
    });
    res.json(snapshot);
  });
  route("get","/v1/music/changes",async(req,res,tenant)=>{
    const after=req.query.after??"0";
    if(!validCursor(after))return res.status(400).json({error:"invalid_music_cursor"});
    if(!await musicCursorExists(db,tenant,after))return res.status(409).json({error:"music_snapshot_required"});
    const rows=await loadMusicEvents(db,tenant,after),events=rows.slice(0,50);
    res.json({events,cursor:events.at(-1)?.sequence??after,has_more:rows.length>50});
  });
  route("put",["/v1/music","/v1/music/replay"],async(req,res,tenant)=>{
    const replay=req.path==="/v1/music/replay";
    const operation=req.body?.operation_id,input=validateMusicInput(req.body?.track);
    if(typeof operation!=="string"||!uuid.test(operation)||!input)return res.status(400).json({error:"invalid_music_operation"});
    if(req.device.device_role!=="primary_server")return res.status(403).json({error:"music_primary_required"});
    const result=await db.begin(async tx=>{
      const [station]=await tx`SELECT id FROM tenants WHERE id=${tenant} AND status='active' FOR UPDATE`;
      const [primary]=await tx`SELECT id FROM local_devices WHERE tenant_id=${tenant} AND status='active' AND device_role='primary_server' ORDER BY created_at,id LIMIT 1 FOR SHARE`;
      const account=await resolveSession(req,tx);
      if(!station||primary?.id!==req.device.id||!account||!["owner","admin","operator"].includes(account.role))return {status:403,error:"music_primary_required"};
      const [prior]=await tx`SELECT id,sequence::text,data,(request=${tx.json(input)} AND device_id=${req.device.id}) AS matches FROM housemix_local_music_events WHERE tenant_id=${tenant} AND operation_id=${operation}`;
      if(prior){
        if(!prior.matches)return {status:409,error:"idempotency_conflict"};
        const {matches,...event}=prior;return {status:200,event,duplicate:true};
      }
      const [current]=await tx`SELECT sequence::text,data FROM housemix_local_music_state WHERE tenant_id=${tenant}`;
      const blocked=await tx`SELECT term FROM housemix_local_music_blocked WHERE tenant_id=${tenant} AND active`;
      const curiosity=await findCuriosity(tx,tenant,input.artista,input.musica);
      const images=await blockedImages(tx,tenant,input.artista,input.musica);
      const terms=blocked.map(row=>row.term);
      const transition=musicTransition(current?.data,input,terms,curiosity,Date.now(),images);
      // Only durable replay may recover a missed older play. It cannot roll the
      // current state backwards, resurrect a blocked track or overwrite history.
      const historical=replay&&transition.error==="stale_music_start";
      if(transition.error&&!historical)return {status:409,error:transition.error};
      const state=historical?current.data:transition.state;
      const recordPlay=historical?validTrack(input.artista,input.musica,terms):transition.recordPlay;
      const sequence=(BigInt(current?.sequence??"0")+1n).toString();
      let play=null;
      if(recordPlay){
        const [existing]=await tx`SELECT id,start_ms::text,artista,musica,duration_seconds FROM housemix_local_music_plays
          WHERE tenant_id=${tenant} AND start_ms=${input.start_ms}`;
        if(existing){
          if(label(existing.artista)!==label(input.artista)||label(existing.musica)!==label(input.musica))
            return {status:409,error:"music_history_identity_conflict"};
        }else{
          [play]=await tx`INSERT INTO housemix_local_music_plays (tenant_id,start_ms,artista,musica,duration_seconds)
            VALUES (${tenant},${input.start_ms},${input.artista},${input.musica},${input.duration_seconds})
            RETURNING id,start_ms::text,artista,musica,duration_seconds`;
        }
      }
      const [event]=await tx`INSERT INTO housemix_local_music_events (tenant_id,sequence,device_id,operation_id,request,data)
        VALUES (${tenant},${sequence},${req.device.id},${operation},${tx.json(input)},${tx.json({state,play})}) RETURNING id,sequence::text,data`;
      await tx`INSERT INTO housemix_local_music_state (tenant_id,sequence,data) VALUES (${tenant},${sequence},${tx.json(state)})
        ON CONFLICT (tenant_id) DO UPDATE SET sequence=excluded.sequence,data=excluded.data`;
      return {status:201,event,duplicate:false};
    });
    const {status,...body}=result;
    if(body.event&&!body.duplicate)wake(tenant);
    res.status(status).json(body.event ? { ...body, operation_id: operation, accepted_start_ms: input.start_ms } : body);
  });
}
