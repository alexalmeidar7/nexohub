import {createHash} from 'node:crypto';
import {signAuthority,verifyAuthority,nodeFingerprint} from './authority-control.mjs';
import {replayInteractionRows} from './reserve-interactivity.mjs';
const tables=['housemix_local_programs','housemix_program_events','housemix_station_imports','housemix_imported_presenters','housemix_imported_program_sources','housemix_station_media','housemix_local_music_state','housemix_local_music_plays','housemix_local_music_events','housemix_local_music_blocked','housemix_local_music_curiosities','housemix_music_imports','housemix_music_source_rows','housemix_local_music_legacy_plays','housemix_local_music_catalog_edits','housemix_local_music_blocked_edits','sync_outbox','housemix_local_scripts','housemix_local_script_revisions','housemix_local_script_sources','housemix_commercial_records','housemix_commercial_revisions','housemix_commercial_sources','housemix_commercial_imports'];
const interactivityTables=['housemix_interaction_activities','housemix_interaction_changes','housemix_interaction_votes','housemix_interaction_chat'];
const accessTables=['housemix_access_log','housemix_access_policy'];
const identityTables=['local_operator_accounts','tenant_memberships'];
const listenerTables=['housemix_listener_credentials','housemix_listener_votes'];
const adsReportTables=['housemix_ads_report_sources','housemix_ads_report_events'];
// Digest every business row (including binary media) in a consistent frozen
// snapshot. Hash rows in PostgreSQL and stream the sorted digests to Node.
export async function frozenDigest(tx,tenant){
 await tx`SET LOCAL TIME ZONE 'UTC'`;
 await tx`SET LOCAL bytea_output='hex'`;
 const hash=createHash('sha256');
 // Row-journal entries (034) and outbox entries set aside as divergence on a
 // returning node describe history, not state: they never enter the digest.
 // Without 034 this filter matches nothing and the digest is unchanged.
 const [journal]=await tx`SELECT to_regclass('public.housemix_return_divergence') IS NOT NULL AS installed`;
 for(const table of tables){
  hash.update(table+'\n');
  const rows=table==='sync_outbox'&&journal.installed
   ?tx`SELECT encode(digest((to_jsonb(r)-'authority_epoch'-'source_plan'-'journal_seq')::text,'sha256'),'hex') AS hash FROM sync_outbox r
      WHERE tenant_id=${tenant} AND journal_seq IS NULL AND NOT EXISTS (SELECT 1 FROM housemix_return_divergence d
        WHERE d.tenant_id=r.tenant_id AND d.outbox_id=r.id) ORDER BY 1`
   :tx`SELECT encode(digest(to_jsonb(r)::text,'sha256'),'hex') AS hash FROM ${tx(table)} r WHERE tenant_id=${tenant} ORDER BY 1`;
  for await(const page of rows.cursor(500)){
   for(const row of page)hash.update(row.hash+'\n');
  }
 }
 for(const group of [interactivityTables,listenerTables,adsReportTables,accessTables,identityTables]){
  const installed=await tx`SELECT name FROM unnest(${group}::text[]) AS t(name)
    WHERE to_regclass('public.' || name) IS NOT NULL`;
  if(installed.length && installed.length!==group.length)throw Error('authority_schema_incomplete');
  if(!installed.length)continue;
  for(const table of group){
   const [present]=await tx`SELECT 1 FROM ${tx('public.'+table)} WHERE tenant_id=${tenant} LIMIT 1`;
   if(!present)continue;
   hash.update(table+'\n');
   for await(const page of tx`SELECT encode(digest(to_jsonb(r)::text,'sha256'),'hex') AS hash
     FROM ${tx('public.'+table)} r WHERE tenant_id=${tenant} ORDER BY 1`.cursor(500)){
    for(const row of page)hash.update(row.hash+'\n');
   }
  }
 }
 return hash.digest('hex');
}
async function authority(tx,tenant){
 const rows=await tx`SELECT plan,epoch::text,frozen,target_plan FROM housemix_local_authority WHERE tenant_id=${tenant} FOR UPDATE`;
 if(rows.length!==1)throw Error('authority_not_provisioned');return rows[0];
}

export async function requireReconciledProgramReplica(tx, tenant) {
 const [schema]=await tx`SELECT to_regclass('public.housemix_reserve_program_events') IS NOT NULL AS replica,
   to_regclass('public.housemix_reserve_program_provenance') IS NOT NULL AS provenance`;
 if(!schema.replica)return;
 const [pending]=await tx`SELECT 1 FROM housemix_reserve_program_events r
   LEFT JOIN housemix_program_events e ON e.tenant_id=r.tenant_id AND e.sequence=r.sequence
   WHERE r.tenant_id=${tenant} AND (e.id,e.program_id,e.version,e.data)
     IS DISTINCT FROM (r.id,r.program_id,r.version,r.data) LIMIT 1`;
 if(pending)throw Error('authority_program_replica_unreconciled');
 const [staleProgram]=await tx`SELECT 1 FROM housemix_reserve_programs r
   LEFT JOIN housemix_local_programs p ON p.tenant_id=r.tenant_id AND p.id=r.id
   WHERE r.tenant_id=${tenant} AND (p.version IS NULL OR p.version<r.version OR
     (p.version=r.version AND p.data IS DISTINCT FROM r.data)) LIMIT 1`;
 if(staleProgram)throw Error('authority_program_replica_unreconciled');
 if(!schema.provenance)return;
 const [mismatch]=await tx`SELECT 1 FROM housemix_reserve_program_provenance r
   LEFT JOIN housemix_program_events e ON e.tenant_id=r.tenant_id AND e.sequence=r.sequence
   WHERE r.tenant_id=${tenant} AND (e.device_id,e.operator_subject,e.operation_id,e.created_at)
     IS DISTINCT FROM (r.device_id,r.operator_subject,r.operation_id,r.created_at) LIMIT 1`;
 if(mismatch)throw Error('authority_program_replica_unreconciled');
}

async function withFrozenReserve(source,db,{tenantId,plan,databaseName,freeze,sourceKey},apply){
 const proof=verifyAuthority('frozen',freeze,sourceKey);
 if(proof.tenantId!==tenantId||proof.to!==plan||!['A','B','C'].includes(plan)||!/^housemix_restore_[a-f0-9]{32}$/.test(databaseName??''))
  throw Error('authority_transfer_conflict');
 return source.begin('isolation level repeatable read read only',async input=>{
  const [upstream]=await input`SELECT plan,epoch::text,frozen,target_plan FROM housemix_local_authority WHERE tenant_id=${tenantId}`;
  if(!upstream?.frozen||upstream.plan!==proof.from||upstream.epoch!==proof.epoch||upstream.target_plan!==plan||
     await frozenDigest(input,tenantId)!==proof.digest)throw Error('authority_source_mismatch');
  return db.begin(async tx=>{
   const [identity]=await tx`SELECT current_database() AS name,current_setting('server_version_num')::int AS version`;
   if(identity.name!==databaseName||identity.version<170000||identity.version>=180000)throw Error('reserve_database_mismatch');
   const tenants=await tx`SELECT id FROM tenants ORDER BY id LIMIT 2`;
   if(tenants.length!==1||tenants[0].id!==tenantId)throw Error('authority_requires_one_tenant');
   const a=await authority(tx,tenantId);
   if(!a.frozen||a.plan!==proof.from||a.epoch!==proof.epoch||a.target_plan!==plan)throw Error('reserve_fence_required');
   await input`SET LOCAL TIME ZONE 'UTC'`;
   await input`SET LOCAL bytea_output='hex'`;
   await tx`SET LOCAL TIME ZONE 'UTC'`;
   await tx`SET LOCAL bytea_output='hex'`;
   return apply(input,tx,a);
  });
 });
}

export async function syncReserveInteractivity(source,db,context){
 const {tenantId,plan}=context;
 return withFrozenReserve(source,db,context,async(input,tx,a)=>{
  // Replica copies are the source station's history, already in its own journal.
  await tx`SELECT set_config('housemix.journal_suppress','on',true)`;
  await tx`UPDATE housemix_local_authority SET frozen=false,target_plan=NULL WHERE tenant_id=${tenantId}`;
  const tables=await replayInteractionRows(input,tx,tenantId);
  await tx`UPDATE housemix_local_authority SET frozen=true,target_plan=${plan} WHERE tenant_id=${tenantId}`;
  return {tenantId,plan,epoch:a.epoch,tables};
 });
}

export async function syncReserveAds(source,db,context){
 const {tenantId,plan}=context;
 return withFrozenReserve(source,db,context,async(input,tx,a)=>{
   const [receipt]=await input`SELECT to_char(imported_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp
     FROM housemix_ads_report_sources WHERE tenant_id=${tenantId}`;
   const [prior]=await tx`SELECT 1 FROM housemix_ads_report_sources WHERE tenant_id=${tenantId}
     AND (${receipt?.stamp??null}::text IS NULL OR imported_at>${receipt?.stamp??null}::text::timestamptz)`;
   if(prior)throw Error('reserve_ads_receipt_ahead');

   // Both changes to the fence are private to this transaction and other
   // writers wait on the locked authority row.
   const segments=sql=>sql`SELECT left(id::text,2) AS prefix,count(*)::int AS n,
     encode(digest(string_agg(encode(digest(jsonb_build_array(id,campaign_id,event_type,source_record)::text,'sha256'),'hex'),
       '' ORDER BY id),'sha256'),'hex') AS checksum
     FROM housemix_ads_report_events WHERE tenant_id=${tenantId} GROUP BY 1`;
   const expected=await segments(input);
   const actual=new Map((await segments(tx)).map(segment=>[segment.prefix,segment]));
   const changed=expected.filter(segment=>actual.get(segment.prefix)?.checksum!==segment.checksum).map(segment=>segment.prefix);
   const total=expected.reduce((sum,segment)=>sum+segment.n,0);
   // Replica copies are the source station's history, already in its own journal.
   await tx`SELECT set_config('housemix.journal_suppress','on',true)`;
   await tx`UPDATE housemix_local_authority SET frozen=false,target_plan=NULL WHERE tenant_id=${tenantId}`;
   let copied=0,transferred=0;
   for await(const rows of input`SELECT id,campaign_id,event_type,source_record FROM housemix_ads_report_events
     WHERE tenant_id=${tenantId} AND left(id::text,2)=ANY(${changed}::text[]) ORDER BY id`.cursor(500)){
    const batch=tx.json(Array.from(rows));
    const inserted=await tx`INSERT INTO housemix_ads_report_events(tenant_id,id,campaign_id,event_type,source_record)
     SELECT ${tenantId},r.id,r.campaign_id,r.event_type,r.source_record
     FROM jsonb_to_recordset(${batch}::jsonb) AS r(id uuid,campaign_id uuid,event_type text,source_record jsonb)
     ON CONFLICT (tenant_id,id) DO NOTHING`;
    const [verified]=await tx`SELECT count(*)::int AS n FROM jsonb_to_recordset(${batch}::jsonb)
      AS r(id uuid,campaign_id uuid,event_type text,source_record jsonb)
      JOIN housemix_ads_report_events e ON e.tenant_id=${tenantId} AND (e.id,e.campaign_id,e.event_type,e.source_record)=
        (r.id,r.campaign_id,r.event_type,r.source_record)`;
    if(verified.n!==rows.length)throw Error('reserve_ads_history_conflict');
    copied+=inserted.count;transferred+=rows.length;
   }
   const [head]=await tx`SELECT count(*)::text AS n FROM housemix_ads_report_events WHERE tenant_id=${tenantId}`;
   if(head.n!==String(total))throw Error('reserve_ads_history_ahead');
   if(receipt)await tx`INSERT INTO housemix_ads_report_sources(tenant_id,imported_at) VALUES(${tenantId},${receipt.stamp}::text::timestamptz)
     ON CONFLICT (tenant_id) DO UPDATE SET imported_at=excluded.imported_at
     WHERE housemix_ads_report_sources.imported_at<excluded.imported_at`;
   await tx`UPDATE housemix_local_authority SET frozen=true,target_plan=${plan} WHERE tenant_id=${tenantId}`;
   return {tenantId,plan,epoch:a.epoch,copiedEvents:copied,transferredEvents:transferred,totalEvents:total};
 });
}

export async function materializeReservePrograms(db,{tenantId,plan,databaseName,freeze,sourceKey}){
 const proof=verifyAuthority('frozen',freeze,sourceKey);
 if(proof.tenantId!==tenantId||proof.to!==plan||!/^housemix_restore_[a-f0-9]{32}$/.test(databaseName??''))throw Error('authority_transfer_conflict');
 return db.begin('isolation level repeatable read',async tx=>{
  const [identity]=await tx`SELECT current_database() AS name, current_setting('server_version_num')::int AS version`;
  if(identity.name!==databaseName||identity.version<170000||identity.version>=180000)throw Error('reserve_database_mismatch');
  const tenants=await tx`SELECT id FROM tenants ORDER BY id LIMIT 2`;
  if(tenants.length!==1||tenants[0].id!==tenantId)throw Error('authority_requires_one_tenant');
  const a=await authority(tx,tenantId);
  if(!a.frozen||a.plan!==proof.from||a.epoch!==proof.epoch||a.target_plan!==plan)throw Error('reserve_fence_required');
  const [missing]=await tx`SELECT 1 FROM housemix_reserve_program_events r
    LEFT JOIN housemix_reserve_program_provenance p USING (tenant_id,sequence)
    LEFT JOIN local_devices d ON d.tenant_id=r.tenant_id AND d.id=p.device_id
    WHERE r.tenant_id=${tenantId} AND (p.sequence IS NULL OR d.id IS NULL) LIMIT 1`;
  if(missing)throw Error('reserve_program_dependency_missing');
  const [conflict]=await tx`SELECT 1 FROM housemix_local_programs p
    JOIN housemix_reserve_programs r USING (tenant_id,id)
    WHERE p.tenant_id=${tenantId} AND (p.version,p.data) IS DISTINCT FROM (r.version,r.data) LIMIT 1`;
  if(conflict)throw Error('reserve_program_existing_conflict');

  // The locked authority row only changes inside this transaction. Other
  // writers wait for the lock and observe the original fence after commit.
  // Replica copies are the source station's history, already in its own journal.
  await tx`SELECT set_config('housemix.journal_suppress','on',true)`;
  await tx`UPDATE housemix_local_authority SET frozen=false,target_plan=NULL WHERE tenant_id=${tenantId}`;
  const programs=await tx`INSERT INTO housemix_local_programs(tenant_id,id,version,data)
    SELECT r.tenant_id,r.id,r.version,r.data FROM housemix_reserve_programs r
    WHERE r.tenant_id=${tenantId}
    AND NOT EXISTS (SELECT 1 FROM housemix_local_programs p WHERE p.tenant_id=r.tenant_id AND p.id=r.id)`;
  const events=await tx`INSERT INTO housemix_program_events
    (tenant_id,sequence,id,program_id,device_id,operator_subject,operation_id,version,data,created_at)
    SELECT r.tenant_id,r.sequence,r.id,r.program_id,p.device_id,p.operator_subject,p.operation_id,r.version,r.data,p.created_at
    FROM housemix_reserve_program_events r JOIN housemix_reserve_program_provenance p USING (tenant_id,sequence)
    WHERE r.tenant_id=${tenantId}
    AND NOT EXISTS (SELECT 1 FROM housemix_program_events e WHERE e.tenant_id=r.tenant_id AND e.sequence=r.sequence)`;
  await tx`UPDATE housemix_local_authority SET frozen=true,target_plan=${plan} WHERE tenant_id=${tenantId}`;
  await requireReconciledProgramReplica(tx,tenantId);
  const digest=await frozenDigest(tx,tenantId);
  if(digest!==proof.digest)throw Error('authority_restore_mismatch');
  return {tenantId,plan,epoch:a.epoch,digest,programsInserted:programs.count,eventsInserted:events.count};
 });
}
export async function freezeStation(db,{tenantId,plan,target,nodeKey}){
 if(!['A','B','C'].includes(plan)||!['A','B','C'].includes(target)||plan===target)throw Error('invalid_authority_transfer');
 // Commit the fence BEFORE hashing. Recovery after a crash can reissue the
 // same proof but cannot silently unfreeze the old authority.
 await db.begin(async tx=>{
  const a=await authority(tx,tenantId);
  if(a.plan!==plan||(a.frozen&&a.target_plan!==target))throw Error('authority_transfer_conflict');
  if(!a.frozen)await tx`UPDATE housemix_local_authority SET frozen=true,target_plan=${target} WHERE tenant_id=${tenantId}`;
 });
 return db.begin('isolation level repeatable read',async tx=>{
  const a=await authority(tx,tenantId);
  if(!a.frozen||a.plan!==plan||a.target_plan!==target)throw Error('authority_transfer_conflict');
  return signAuthority('frozen',{tenantId,from:plan,to:target,epoch:a.epoch,digest:await frozenDigest(tx,tenantId)},nodeKey);
 });
}
export async function readyStation(db,{tenantId,plan,freeze,sourceKey,nodeKey}){
 const t=verifyAuthority('frozen',freeze,sourceKey);
 if(t.tenantId!==tenantId||t.to!==plan)throw Error('authority_transfer_conflict');
 return db.begin('isolation level repeatable read',async tx=>{
  const a=await authority(tx,tenantId);
  await requireReconciledProgramReplica(tx,tenantId);
  if(!a.frozen||a.plan!==t.from||a.target_plan!==plan||a.epoch!==t.epoch||await frozenDigest(tx,tenantId)!==t.digest)throw Error('authority_restore_mismatch');
  return signAuthority('ready',t,nodeKey);
 });
}
export async function activateStation(db,{tenantId,plan,grant,adminKey,ready,nodePublicKey}){
 const emergency=grant?.emergency===true;
 const t=verifyAuthority(emergency?'emergency-grant':'grant',grant,adminKey),p=verifyAuthority(emergency?'emergency-ready':'ready',ready,nodePublicKey);
 if(grant.targetKeyId!==nodeFingerprint(nodePublicKey)||JSON.stringify(t)!==JSON.stringify(p)||t.tenantId!==tenantId||t.to!==plan)throw Error('authority_transfer_conflict');
 return db.begin('isolation level repeatable read',async tx=>{
  const a=await authority(tx,tenantId);
  await requireReconciledProgramReplica(tx,tenantId);
  if(!a.frozen||a.plan!==t.from||a.target_plan!==plan||a.epoch!==t.epoch||await frozenDigest(tx,tenantId)!==t.digest)throw Error('authority_restore_mismatch');
  const next=(BigInt(t.epoch)+1n).toString();
  await tx`UPDATE housemix_local_authority SET plan=${plan},epoch=${next},frozen=false,target_plan=NULL WHERE tenant_id=${tenantId}`;
  return {tenantId,plan,epoch:next};
 });
}

export async function prepareEmergencyStation(db,{tenantId,plan,sourcePlan,epoch,nodeKey,verifiedRestore}){
 // Run ONLY against the separately restored, disconnected standby, never
 // against the failed source. Verify backup outside this function first.
 if(verifiedRestore!==true||!['A','B','C'].includes(plan)||!['A','B','C'].includes(sourcePlan)||plan===sourcePlan||!/^[1-9]\d{0,18}$/.test(epoch))throw Error('emergency_restore_required');
 await db.begin(async tx=>{
  const a=await authority(tx,tenantId);
  if(a.plan!==sourcePlan||a.epoch!==epoch||a.frozen&&a.target_plan!==plan)throw Error('authority_restore_mismatch');
  if(!a.frozen)await tx`UPDATE housemix_local_authority SET frozen=true,target_plan=${plan} WHERE tenant_id=${tenantId}`;
 });
 return db.begin('isolation level repeatable read',async tx=>{
  const a=await authority(tx,tenantId);
  await requireReconciledProgramReplica(tx,tenantId);
  if(!a.frozen||a.plan!==sourcePlan||a.epoch!==epoch||a.target_plan!==plan)throw Error('authority_restore_mismatch');
  return signAuthority('emergency-ready',{tenantId,from:sourcePlan,to:plan,epoch,digest:await frozenDigest(tx,tenantId)},nodeKey);
 });
}
