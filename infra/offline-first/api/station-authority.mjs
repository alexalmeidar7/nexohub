import {createHash} from 'node:crypto';
import {signAuthority,verifyAuthority,nodeFingerprint} from './authority-control.mjs';
const tables=['housemix_local_programs','housemix_program_events','housemix_station_imports','housemix_imported_presenters','housemix_imported_program_sources','housemix_station_media','housemix_local_music_state','housemix_local_music_plays','housemix_local_music_events','housemix_local_music_blocked','housemix_local_music_curiosities','housemix_music_imports','housemix_music_source_rows','housemix_local_music_legacy_plays','housemix_local_music_catalog_edits','housemix_local_music_blocked_edits','sync_outbox'];
// Digest every business row (including binary media) in a consistent frozen
// snapshot. Hash rows in PostgreSQL and stream the sorted digests to Node.
export async function frozenDigest(tx,tenant){
 await tx`SET LOCAL TIME ZONE 'UTC'`;
 await tx`SET LOCAL bytea_output='hex'`;
 const hash=createHash('sha256');
 for(const table of tables){
  hash.update(table+'\n');
  for await(const page of tx`SELECT encode(digest(to_jsonb(r)::text,'sha256'),'hex') AS hash FROM ${tx(table)} r WHERE tenant_id=${tenant} ORDER BY 1`.cursor(500)){
   for(const row of page)hash.update(row.hash+'\n');
  }
 }
 return hash.digest('hex');
}
async function authority(tx,tenant){
 const rows=await tx`SELECT plan,epoch::text,frozen,target_plan FROM housemix_local_authority WHERE tenant_id=${tenant} FOR UPDATE`;
 if(rows.length!==1)throw Error('authority_not_provisioned');return rows[0];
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
  if(!a.frozen||a.plan!==sourcePlan||a.epoch!==epoch||a.target_plan!==plan)throw Error('authority_restore_mismatch');
  return signAuthority('emergency-ready',{tenantId,from:sourcePlan,to:plan,epoch,digest:await frozenDigest(tx,tenantId)},nodeKey);
 });
}
