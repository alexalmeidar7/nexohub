import {restoreStationDatabase,stagingRestoreConnection} from '../station-database-restore.mjs';
import {stationBackupConnection} from '../station-database-backup.mjs';
import {isAbsolute} from 'node:path';
async function main(env){
  if(env.HOUSEMIX_RESTORE_STAGING_APPROVED!=='true'||!isAbsolute(env.HOUSEMIX_RESTORE_ARCHIVE??'')||
     !/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY??'')||!/^[1-9]\d{0,11}$/.test(env.HOUSEMIX_DB_BACKUP_MAX_BYTES??'')||
     !/^[1-9]\d{0,11}$/.test(env.HOUSEMIX_RESTORE_EXPECTED_BYTES??''))throw Error('restore_staging_not_approved');
  const active=stationBackupConnection(env.HOUSEMIX_DB_BACKUP_URL),target=stagingRestoreConnection(env.HOUSEMIX_RESTORE_TARGET_URL);
  // Deployment CLI requires a separate loopback PostgreSQL cluster. The
  // disposable CI integration uses the lower-level function on a new database.
  if((active.port||'5432')===(target.port||'5432'))throw Error('restore_requires_separate_cluster');
  const key=Buffer.from(env.HOUSEMIX_BACKUP_KEY,'hex');
  try{
    const result=await restoreStationDatabase({databaseUrl:target.href,path:env.HOUSEMIX_RESTORE_ARCHIVE,key,maxBytes:Number(env.HOUSEMIX_DB_BACKUP_MAX_BYTES),
      receipt:{tenantId:env.HOUSEMIX_BACKUP_TENANT_ID,backupId:env.HOUSEMIX_RESTORE_BACKUP_ID,bytes:Number(env.HOUSEMIX_RESTORE_EXPECTED_BYTES),sha256:env.HOUSEMIX_RESTORE_EXPECTED_SHA256},
      pgRestoreExecutable:env.HOUSEMIX_PG_RESTORE||'pg_restore'});
    console.log(JSON.stringify(result));
  }finally{key.fill(0);}
}
main(process.env).catch(error=>{console.error(/^[a-z_]+$/.test(error.message)?error.message:'restore_staging_failed');process.exitCode=1;});
