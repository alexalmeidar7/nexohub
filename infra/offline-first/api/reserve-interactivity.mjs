const tables=[
  ["housemix_interaction_activities",["id"]],
  ["housemix_interaction_changes",["sequence"]],
  ["housemix_interaction_votes",["activity_id","operator_subject"]],
  ["housemix_interaction_chat",["sequence"]],
  ["housemix_listener_credentials",["listener_id"]],
  ["housemix_listener_votes",["activity_id","listener_id"]],
];

// Fixed identifiers only. Keys are projected as text to avoid losing bigint
// precision in JS. Row hashes are calculated in the database on both sides.
async function* manifest(sql,table,keys,tenant){
  const columns=keys.map(key=>`r."${key}"::text`).join(",");
  for await(const page of sql`SELECT jsonb_build_array(${sql.unsafe(columns)})::text AS key,
    encode(digest(to_jsonb(r)::text,'sha256'),'hex') AS digest
    FROM ${sql(table)} r WHERE tenant_id=${tenant} ORDER BY ${sql(keys)}`.cursor(500)){
    yield* page;
  }
}

export async function replayInteractionRows(input,target,tenant){
  const results={};
  for(const [table,keys] of tables){
    const installed=async sql=>(await sql`SELECT to_regclass(${"public."+table}) IS NOT NULL AS present`)[0].present;
    const sourcePresent=await installed(input),targetPresent=await installed(target);
    if(sourcePresent!==targetPresent)throw Error("reserve_interactivity_schema_mismatch");
    if(!sourcePresent)continue;
    // Separate the manifest query from the data cursor so the single upstream
    // connection is free when transferring batches.
    const existing=new Map();
    for await(const row of manifest(target,table,keys,tenant))existing.set(row.key,row.digest);
    const changed=[];
    let total=0;
    for await(const row of manifest(input,table,keys,tenant)){
      const digest=existing.get(row.key);
      if(digest!==row.digest){
        if(digest!==undefined&&table!=="housemix_interaction_activities")throw Error("reserve_interactivity_conflict");
        changed.push({key:row.key,previous:digest!==undefined});
      }
      existing.delete(row.key);
      total++;
    }
    if(existing.size)throw Error("reserve_interactivity_ahead");
    const columns=keys.map(key=>`r."${key}"::text`).join(",");
    let copied=0;
    for(let at=0;at<changed.length;at+=250){
      const batch=changed.slice(at,at+250);
      const rows=await input`SELECT to_jsonb(r)::text AS data FROM ${input(table)} r
        WHERE tenant_id=${tenant} AND jsonb_build_array(${input.unsafe(columns)})::text=ANY(${batch.map(row=>row.key)}::text[])
        ORDER BY ${input(keys)}`;
      if(rows.length!==batch.length)throw Error("reserve_interactivity_source_mismatch");
      if(table==="housemix_interaction_activities"){
        for(const row of rows){
          const [updated]=await target`WITH incoming AS (
            SELECT * FROM jsonb_populate_record(NULL::housemix_interaction_activities,${row.data}::text::jsonb)
          ) INSERT INTO housemix_interaction_activities AS current SELECT * FROM incoming
          ON CONFLICT(tenant_id,id) DO UPDATE SET
            version=excluded.version,state=excluded.state,title=excluded.title,choices=excluded.choices,
            answer=excluded.answer,scheduled_from=excluded.scheduled_from,scheduled_until=excluded.scheduled_until,media=excluded.media
          WHERE current.kind=excluded.kind AND current.version<excluded.version AND EXISTS(
            SELECT 1 FROM housemix_interaction_changes c
            WHERE c.tenant_id=current.tenant_id AND c.object_id=current.id AND c.operation_kind='activity'
              AND c.result->>'version'=current.version::text
              AND (
                c.result ? 'kind' AND to_jsonb(jsonb_populate_record(NULL::housemix_interaction_activities,
                  c.result||jsonb_build_object('tenant_id',c.tenant_id)))=to_jsonb(current)
                OR c.request->>'kind'=current.kind AND c.request->>'title'=current.title
                  AND c.request->'choices'=current.choices
                  AND (c.request->>'answer')::smallint IS NOT DISTINCT FROM current.answer
                  AND c.result->>'state'=current.state
                  AND current.scheduled_from IS NOT DISTINCT FROM (
                    SELECT coalesce(prior.result->>'scheduled_from',prior.request->'schedule'->>'from')::timestamptz
                    FROM housemix_interaction_changes prior
                    WHERE prior.tenant_id=c.tenant_id AND prior.object_id=c.object_id AND prior.operation_kind='activity'
                      AND prior.sequence<=c.sequence AND (prior.request?'schedule' OR prior.result?'scheduled_from')
                    ORDER BY prior.sequence DESC LIMIT 1)
                  AND current.scheduled_until IS NOT DISTINCT FROM (
                    SELECT coalesce(prior.result->>'scheduled_until',prior.request->'schedule'->>'until')::timestamptz
                    FROM housemix_interaction_changes prior
                    WHERE prior.tenant_id=c.tenant_id AND prior.object_id=c.object_id AND prior.operation_kind='activity'
                      AND prior.sequence<=c.sequence AND (prior.request?'schedule' OR prior.result?'scheduled_until')
                    ORDER BY prior.sequence DESC LIMIT 1)
                  AND current.media IS NOT DISTINCT FROM (
                    SELECT nullif(coalesce(prior.result->'media',prior.request->'media'),'null'::jsonb)
                    FROM housemix_interaction_changes prior
                    WHERE prior.tenant_id=c.tenant_id AND prior.object_id=c.object_id AND prior.operation_kind='activity'
                      AND prior.sequence<=c.sequence AND (prior.request?'media' OR prior.result?'media')
                    ORDER BY prior.sequence DESC LIMIT 1)
              )
          ) RETURNING id`;
          if(!updated)throw Error("reserve_interactivity_activity_conflict");
        }
      }else{
        await target`INSERT INTO ${target(table)}
          SELECT record.* FROM unnest(${rows.map(row=>row.data)}::text[]) AS source(data)
          CROSS JOIN LATERAL jsonb_populate_record(NULL::${target(table)},source.data::jsonb) AS record`;
      }
      copied+=rows.length;
    }
    results[table]={copied,total};
  }
  return results;
}
