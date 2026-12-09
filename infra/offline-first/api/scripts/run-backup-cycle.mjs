import {join} from 'node:path';
import {backupStationDatabase} from '../station-database-backup.mjs';
import {verifyDatabaseBackup} from '../database-backup.mjs';
import {runBackupCycle} from '../backup-cycle.mjs';

async function main(env){
  if(env.HOUSEMIX_BACKUP_CYCLE_APPROVED!=='true'||!env.LOCALAPPDATA||
     !/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY??'')||
     !/^[1-9]\d{0,11}$/.test(env.HOUSEMIX_DB_BACKUP_MAX_BYTES??''))throw Error('backup_cycle_not_approved');
  const directory=join(env.LOCALAPPDATA,'NexoHub','StationDatabaseBackup');
  const key=Buffer.from(env.HOUSEMIX_BACKUP_KEY,'hex'),tenantId=env.HOUSEMIX_BACKUP_TENANT_ID,maxBytes=Number(env.HOUSEMIX_DB_BACKUP_MAX_BYTES);
  const standbyDirectory=env.HOUSEMIX_BACKUP_STANDBY_APPROVED==='true'?env.HOUSEMIX_BACKUP_STANDBY_DIRECTORY:null;
  if(env.HOUSEMIX_BACKUP_STANDBY_APPROVED==='true'&&!standbyDirectory)throw Error('invalid_backup_replica_directory');
  try{
    const result=await runBackupCycle({directory,tenantId,key,maxBytes,standbyDirectory,
      transferBudget:Number(env.HOUSEMIX_BACKUP_TRANSFER_BUDGET_BYTES??'0'),
      backup:backupId=>backupStationDatabase({databaseUrl:env.HOUSEMIX_DB_BACKUP_URL,directory,key,tenantId,backupId,maxBytes,pgDumpExecutable:env.HOUSEMIX_PG_DUMP||'pg_dump'}),
      verify:(path,backupId)=>verifyDatabaseBackup({path,backupId,tenantId,key,maxBytes})});
    console.log(JSON.stringify(result));
    if(standbyDirectory&&!result.replicated)process.exitCode=2;
  }finally{key.fill(0);}
}
main(process.env).catch(error=>{console.error(/^[a-z_]+$/.test(error.message)?error.message:'backup_cycle_failed');process.exitCode=1;});
