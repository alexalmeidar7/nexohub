import {createDecipheriv,createHash} from 'node:crypto';
import {open,lstat} from 'node:fs/promises';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pipeline} from 'node:stream/promises';
import postgres from 'postgres';
import {verifyDatabaseBackup} from './database-backup.mjs';

export function stagingRestoreConnection(value){
  const url=new URL(value);
  if(!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!=='127.0.0.1'||
     !/^\/housemix_restore_[a-f0-9]{32}$/.test(url.pathname)||!url.username||!url.password||url.search||url.hash)
    throw Error('invalid_staging_restore_database');
  return url;
}
const sameReceipt=(a,b)=>a.tenantId===b.tenantId&&a.backupId===b.backupId&&a.bytes===b.bytes&&a.sha256===b.sha256;

// The first full pass authenticates the backup before any database writes.
// The second pass streams to a fresh, isolated staging database. If the file
// changes or the restore fails, never produce a verified recovery receipt.
async function* authenticatedDump(path,key,receipt){
  const info=await lstat(path);
  if(!info.isFile()||info.size!==receipt.bytes+33)throw Error('restore_archive_changed');
  const file=await open(path,'r');
  try{
    const stat=await file.stat(),header=Buffer.alloc(17),tag=Buffer.alloc(16);
    if(!stat.isFile()||stat.size!==info.size||
       (await file.read(header,0,17,0)).bytesRead!==17||(await file.read(tag,0,16,stat.size-16)).bytesRead!==16||
       header.subarray(0,5).toString()!=='HMDB1')throw Error('restore_archive_changed');
    const cipher=createDecipheriv('aes-256-gcm',key,header.subarray(5));
    cipher.setAAD(Buffer.from('housemix-database-backup-v1:'+receipt.tenantId+':'+receipt.backupId));cipher.setAuthTag(tag);
    const digest=createHash('sha256');let bytes=0;
    for await(const chunk of file.createReadStream({start:17,end:stat.size-17,autoClose:false})){
      const plain=cipher.update(chunk);bytes+=plain.length;digest.update(plain);yield plain;
    }
    const final=cipher.final();bytes+=final.length;digest.update(final);
    if(bytes!==receipt.bytes||digest.digest('hex')!==receipt.sha256)throw Error('restore_archive_changed');
    if(final.length)yield final;
  }finally{await file.close();}
}

export async function restoreStationDatabase({databaseUrl,path,key,receipt,maxBytes,pgRestoreExecutable='pg_restore'}){
  const url=stagingRestoreConnection(databaseUrl);
  if(!receipt||!Number.isSafeInteger(receipt.bytes)||receipt.bytes<1||!/^[a-f0-9]{64}$/.test(receipt.sha256??''))throw Error('invalid_restore_receipt');
  const verified=await verifyDatabaseBackup({path,key,tenantId:receipt.tenantId,backupId:receipt.backupId,maxBytes});
  if(!sameReceipt(verified,receipt))throw Error('restore_receipt_mismatch');
  const db=postgres(url.href,{max:1,connect_timeout:5,ssl:false});
  try{
    const [gate]=await db`SELECT pg_try_advisory_lock(91744319) AS locked,
      current_database() AS name,current_setting('server_version_num')::int AS version,pg_is_in_recovery() AS recovery`;
    if(!gate.locked||gate.recovery||gate.name!==url.pathname.slice(1))throw Error('restore_staging_unavailable');
    const [empty]=await db`SELECT
      NOT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid())
      AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname NOT LIKE 'pg\_%')
      AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public')
      AND NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public')
      AND NOT EXISTS(SELECT 1 FROM pg_type p JOIN pg_namespace n ON n.oid=p.typnamespace WHERE n.nspname='public')
      AND NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname<>'plpgsql') AS ready`;
    if(!empty.ready)throw Error('restore_target_not_empty');
    const {stdout}=await promisify(execFile)(pgRestoreExecutable,['--version'],{windowsHide:true,timeout:5000,maxBuffer:4096});
    if(Number(/pg_restore \(PostgreSQL\) (\d+)/.exec(stdout)?.[1])!==Math.floor(gate.version/10000))throw Error('pg_restore_version_mismatch');
    const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!name.toUpperCase().startsWith('PG')));
    Object.assign(env,{PGHOST:url.hostname,PGPORT:url.port||'5432',PGDATABASE:gate.name,PGUSER:decodeURIComponent(url.username),
      PGPASSWORD:decodeURIComponent(url.password),PGSSLMODE:'disable',PGCONNECT_TIMEOUT:'5'});
    const child=spawn(pgRestoreExecutable,['--exit-on-error','--single-transaction','--no-owner','--no-acl','--no-password','--dbname='+gate.name],
      {env,windowsHide:true,stdio:['pipe','ignore','ignore'],signal:AbortSignal.timeout(30*60*1000)});
    const exited=new Promise(resolve=>{child.once('error',()=>resolve(false));child.once('close',code=>resolve(code===0));});
    try{
      await pipeline(authenticatedDump(path,key,verified),child.stdin);
      if(!await exited)throw Error('pg_restore_failed');
    }catch(error){if(child.exitCode===null&&child.signalCode===null)child.kill();await exited;throw error;}
    const tenants=await db`SELECT id FROM tenants ORDER BY id LIMIT 2`;
    if(tenants.length!==1||tenants[0].id!==receipt.tenantId)throw Error('restore_station_mismatch');
    const [integrity]=await db`SELECT
      (SELECT count(*)::int FROM pg_index WHERE NOT indisvalid) AS invalid_indexes,
      (SELECT count(*)::int FROM pg_constraint WHERE contype='f' AND NOT convalidated) AS invalid_foreign_keys`;
    if(integrity.invalid_indexes||integrity.invalid_foreign_keys)throw Error('restore_integrity_failure');
    return {...verified,stagingDatabase:gate.name,verified:true,promoted:false};
  }finally{await db.end({timeout:5});}
}
