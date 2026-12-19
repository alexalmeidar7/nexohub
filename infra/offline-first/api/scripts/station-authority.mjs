import postgres from 'postgres';
import {createPrivateKey,createPublicKey} from 'node:crypto';
import {readFile,lstat} from 'node:fs/promises';
import {freezeStation,readyStation,activateStation,prepareEmergencyStation,materializeReservePrograms,syncReserveAds,syncReserveInteractivity} from '../station-authority.mjs';
import {verifyDatabaseBackup} from '../database-backup.mjs';
import {stagingRestoreConnection} from '../station-database-restore.mjs';
import {stationBackupConnection} from '../station-database-backup.mjs';
async function read(path){const info=await lstat(path);if(!info.isFile()||info.size>65536)throw Error('invalid_authority_file');return readFile(path);}
async function main(env,action){
 if(env.HOUSEMIX_AUTHORITY_APPROVED!=='true'||!['initialize','freeze','ready','emergency-ready','activate','materialize-programs','sync-ads','sync-interactivity'].includes(action))throw Error('authority_not_approved');
 const staged=['emergency-ready','materialize-programs','sync-ads','sync-interactivity'].includes(action)||
   (['ready','activate','freeze'].includes(action)&&env.HOUSEMIX_AUTHORITY_USE_STAGING==='true');
 const url=staged?stagingRestoreConnection(env.HOUSEMIX_DB_BACKUP_URL):stationBackupConnection(env.HOUSEMIX_DB_BACKUP_URL),tenantId=env.HOUSEMIX_AUTHORITY_TENANT_ID,plan=env.HOUSEMIX_AUTHORITY_PLAN;
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenantId??'')||!['A','B','C'].includes(plan))throw Error('invalid_authority_configuration');
 const db=postgres(url.href,{max:1,connect_timeout:5,ssl:false});
 try{
  const tenants=await db`SELECT id FROM tenants ORDER BY id LIMIT 2`;
  if(tenants.length!==1||tenants[0].id!==tenantId)throw Error('authority_requires_one_tenant');
  let result;
  if(action==='initialize'){
   if(plan!=='A'||env.HOUSEMIX_AUTHORITY_INITIAL_A_APPROVED!=='true')throw Error('authority_initialization_not_approved');
   const rows=await db`INSERT INTO housemix_local_authority(tenant_id,plan,epoch) VALUES(${tenantId},'A',1) ON CONFLICT DO NOTHING RETURNING plan,epoch::text`;
   if(!rows.length)throw Error('authority_already_provisioned');result=rows[0];
  }else if(action==='materialize-programs'||action==='sync-ads'||action==='sync-interactivity'){
   const context={tenantId,plan,databaseName:url.pathname.slice(1),
    freeze:JSON.parse(await read(env.HOUSEMIX_AUTHORITY_FREEZE_FILE)),sourceKey:createPublicKey(await read(env.HOUSEMIX_AUTHORITY_SOURCE_PUBLIC_KEY_FILE))};
   let ads,interactivity;
   if(action==='sync-interactivity'||action==='materialize-programs'&&env.HOUSEMIX_AUTHORITY_INTERACTIVITY_SOURCE_URL){
    const upstream=stationBackupConnection(env.HOUSEMIX_AUTHORITY_INTERACTIVITY_SOURCE_URL);
    const source=postgres(upstream.href,{max:1,connect_timeout:5,ssl:false});
    try{interactivity=await syncReserveInteractivity(source,db,context);}
    finally{await source.end({timeout:5});}
   }
   if(action==='sync-ads'||env.HOUSEMIX_AUTHORITY_ADS_SOURCE_URL){
    const upstream=stationBackupConnection(env.HOUSEMIX_AUTHORITY_ADS_SOURCE_URL);
    const source=postgres(upstream.href,{max:1,connect_timeout:5,ssl:false});
    try{ads=await syncReserveAds(source,db,context);}
    finally{await source.end({timeout:5});}
   }
   result=action==='sync-ads'?ads:action==='sync-interactivity'?interactivity:
    {...await materializeReservePrograms(db,context),...(ads?{ads}:{}),...(interactivity?{interactivity}:{})};
  }else{
   const nodeKey=createPrivateKey(await read(env.HOUSEMIX_AUTHORITY_NODE_PRIVATE_KEY_FILE));
   if(action==='freeze')result=await freezeStation(db,{tenantId,plan,target:env.HOUSEMIX_AUTHORITY_TARGET_PLAN,nodeKey});
   if(action==='ready')result=await readyStation(db,{tenantId,plan,nodeKey,freeze:JSON.parse(await read(env.HOUSEMIX_AUTHORITY_FREEZE_FILE)),sourceKey:createPublicKey(await read(env.HOUSEMIX_AUTHORITY_SOURCE_PUBLIC_KEY_FILE))});
   if(action==='emergency-ready'){
    if(env.HOUSEMIX_AUTHORITY_EMERGENCY_RESTORE_APPROVED!=='true'||!/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY??''))throw Error('emergency_restore_required');
    const receipt=JSON.parse(await read(env.HOUSEMIX_AUTHORITY_RESTORE_RECEIPT_FILE));
    if(receipt.verified!==true||receipt.promoted!==false||receipt.tenantId!==tenantId||receipt.stagingDatabase!==url.pathname.slice(1))throw Error('emergency_restore_required');
    const key=Buffer.from(env.HOUSEMIX_BACKUP_KEY,'hex');
    try{
      const verified=await verifyDatabaseBackup({path:env.HOUSEMIX_RESTORE_ARCHIVE,key,tenantId,backupId:receipt.backupId,maxBytes:Number(env.HOUSEMIX_DB_BACKUP_MAX_BYTES)});
      if(verified.sha256!==receipt.sha256||verified.bytes!==receipt.bytes)throw Error('emergency_restore_receipt_mismatch');
      result=await prepareEmergencyStation(db,{tenantId,plan,nodeKey,sourcePlan:env.HOUSEMIX_AUTHORITY_SOURCE_PLAN,epoch:env.HOUSEMIX_AUTHORITY_SOURCE_EPOCH,verifiedRestore:true});
    }finally{key.fill(0);}
   }
   if(action==='activate')result=await activateStation(db,{tenantId,plan,grant:JSON.parse(await read(env.HOUSEMIX_AUTHORITY_GRANT_FILE)),ready:JSON.parse(await read(env.HOUSEMIX_AUTHORITY_READY_FILE)),adminKey:createPublicKey(await read(env.HOUSEMIX_AUTHORITY_ADMIN_PUBLIC_KEY_FILE)),nodePublicKey:createPublicKey(nodeKey)});
  }
  console.log(JSON.stringify(result));
 }finally{await db.end({timeout:5});}
}
main(process.env,process.argv[2]).catch(e=>{console.error(/^[a-z_]+$/.test(e.message)?e.message:'authority_operation_failed');process.exitCode=1;});
