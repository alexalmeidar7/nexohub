import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, open, readFile, lstat, link, unlink, copyFile, rename, realpath, statfs } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join, resolve, isAbsolute, relative, sep } from 'node:path';
import { acquireBackupCycleLock } from './backup-cycle-lock.mjs';
import {verifyDatabaseBackup} from './database-backup.mjs';

// Publish the database receipt only after the companion archive is durable.
// Consumers must verify both receipts for the same tenant and generation.
export async function mirrorStationPoint({directory,standbyDirectory,tenantId,key,maxBytes,transferBudget}){
  if(!isAbsolute(standbyDirectory)||!size(transferBudget)||!size(maxBytes)||key.length!==32)
    throw Error('invalid_mirror_configuration');
  const receipt=await readLatestBackupReceipt(directory,key,tenantId,maxBytes);
  if(!receipt)throw Error('missing_local_receipt');
  const root=await realpath(standbyDirectory),local=await realpath(directory);
  if(nested(root,local)||nested(local,root))throw Error('backup_replica_same_directory');
  const source=join(local,tenantId),destination=join(root,tenantId);
  await mkdir(destination,{recursive:true,mode:0o700});
  if(await realpath(destination)!==destination||await realpath(source)!==source)throw Error('redirected_backup');
  const verify=kind=>(path,backupId)=>verifyDatabaseBackup({path,backupId,key,maxBytes,tenantId,kind});
  const media=await verify('files')(join(source,receipt.backupId+'.files.gcm'),receipt.backupId);
  const copied=await replicate({source,destination,key,transferBudget,files:true,
    receipt:{...media,completedAt:receipt.completedAt},verify:verify('files')});
  if(!copied.replicated)throw Error('media_transfer_budget');
  const data=await replicate({source,destination,key,transferBudget:transferBudget-copied.copiedBytes,
    receipt,verify:verify('database')});
  if(!data.replicated)throw Error('database_transfer_budget');
  return {backupId:receipt.backupId,copiedBytes:data.copiedBytes+copied.copiedBytes};
}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const digest=/^[a-f0-9]{64}$/;
const size=n=>Number.isSafeInteger(n)&&n>0;
function valid(r,tenant,max){return r&&r.tenantId===tenant&&uuid.test(r.backupId)&&size(r.bytes)&&r.bytes<=max&&digest.test(r.sha256)&&Number.isSafeInteger(r.completedAt)&&r.completedAt>0;}
function mac(key,r){return createHmac('sha256',key).update('housemix-backup-receipt-v1\n').update(JSON.stringify(r)).digest('hex');}
async function readReceipt(file,key,tenant,max){
  let raw;
  try{const info=await lstat(file);if(!info.isFile()||info.size>4096)throw Error('invalid_backup_receipt');raw=await readFile(file,'utf8');}
  catch(e){if(e.code==='ENOENT')return null;throw e;}
  const {receipt,signature}=JSON.parse(raw);
  if(!valid(receipt,tenant,max)||!digest.test(signature??'')||!timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(mac(key,receipt),'hex')))throw Error('invalid_backup_receipt');
  return receipt;
}
export function readLatestBackupReceipt(directory,key,tenantId,maxBytes){
  if(!uuid.test(tenantId??'')||!isAbsolute(directory))throw Error('invalid_backup_cycle_configuration');
  return readReceipt(join(directory,tenantId,'latest.receipt.json'),key,tenantId,maxBytes);
}
async function writeReceipt(file,key,receipt,{exclusive=false}={}){
  const temp=file+'.'+randomUUID()+'.tmp';
  try{
    const f=await open(temp,'wx',0o600);
    try{await f.writeFile(JSON.stringify({receipt,signature:mac(key,receipt)}));await f.sync();}finally{await f.close();}
    if(exclusive)await link(temp,file);
    else for(let attempt=0;;attempt++){
      try{await rename(temp,file);break;}
      catch(error){
        if(attempt>=5||!['EPERM','EBUSY','EACCES'].includes(error.code))throw error;
        await new Promise(resolve=>setTimeout(resolve,30*2**attempt));
      }
    }
  }
  finally{await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
function same(a,b){return a.tenantId===b.tenantId&&a.backupId===b.backupId&&a.bytes===b.bytes&&a.sha256===b.sha256;}
async function recordHistory(source,key,receipt,maxBytes){
  const path=join(source,receipt.backupId+'.receipt.json');
  const existing=await readReceipt(path,key,receipt.tenantId,maxBytes);
  if(!existing){
    await writeReceipt(path,key,receipt,{exclusive:true});
  }else if(!same(existing,receipt)||existing.completedAt!==receipt.completedAt){
    throw Error('backup_history_receipt_conflict');
  }
}
function nested(a,b){const rel=relative(a,b);return rel===''||(!rel.startsWith('..'+sep)&&rel!=='..'&&!isAbsolute(rel));}
async function checkArchive(path,receipt,verify){const actual=await verify(path,receipt.backupId);if(!same(actual,receipt))throw Error('backup_archive_mismatch');}
async function replicate({source,destination,receipt,verify,key,transferBudget,files=false}){
  const filename=receipt.backupId+(files?'.files.gcm':'.pgdump.gcm');
  const from=join(source,filename),to=join(destination,filename),marker=join(destination,receipt.backupId+(files?'.files.receipt.json':'.receipt.json'));
  const previous=await readReceipt(marker,key,receipt.tenantId,receipt.bytes);
  if(previous&&!same(previous,receipt))throw Error('backup_receipt_conflict');
  let exists=false;
  try{await lstat(to);exists=true;}catch(e){if(e.code!=='ENOENT')throw e;}
  if(exists){await checkArchive(to,receipt,verify);if(!previous)await writeReceipt(marker,key,receipt);return {copiedBytes:0,replicated:true};}
  if(previous)throw Error('backup_replica_missing');
  const info=await lstat(from);
  if(!info.isFile()||info.size!==receipt.bytes+33)throw Error('backup_archive_mismatch');
  if(info.size>transferBudget)return {copiedBytes:0,replicated:false,reason:'transfer_budget'};
  const disk=await statfs(destination,{bigint:true});
  if(disk.bavail*disk.bsize<BigInt(info.size)+64n*1024n*1024n)throw Error('backup_replica_disk_low');
  const temp=join(destination,'.'+randomUUID()+'.tmp');
  try{
    await copyFile(from,temp,constants.COPYFILE_EXCL);
    const f=await open(temp,'r+');try{await f.sync();}finally{await f.close();}
    await checkArchive(temp,receipt,verify);
    await link(temp,to);
    await writeReceipt(marker,key,receipt);
    return {copiedBytes:info.size,replicated:true};
  }finally{await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
// The scheduler can serialize recovery of an authenticated lock whose owner
// has exited. Other callers leave an existing lock for the scheduler to check.
export async function runBackupCycle({directory,standbyDirectory=null,tenantId,key,maxBytes,transferBudget=0,intervalMs=86400000,now=Date.now,backup,verify,completeFiles,guardRecovery}){
  if(!uuid.test(tenantId??'')||!Buffer.isBuffer(key)||key.length!==32||!size(maxBytes)||maxBytes>64*1024**3||
    !Number.isSafeInteger(transferBudget)||transferBudget<0||!size(intervalMs)||intervalMs<3600000||
    !isAbsolute(directory)||typeof backup!=='function'||typeof verify!=='function'||(standbyDirectory!==null&&!isAbsolute(standbyDirectory)))throw Error('invalid_backup_cycle_configuration');
  const source=join(resolve(directory),tenantId);await mkdir(source,{recursive:true,mode:0o700});
  if(await realpath(source)!==join(await realpath(directory),tenantId))throw Error('backup_local_path_mismatch');
  const lock=join(source,'cycle.lock'),state=join(source,'latest.receipt.json');
  const pendingState=join(source,'pending-files.receipt.json');
  const release=await acquireBackupCycleLock(lock,key,tenantId,guardRecovery);
  try{
    let receipt=await readReceipt(state,key,tenantId,maxBytes),created=false;
    if(receipt){if(receipt.completedAt>now())throw Error('backup_clock_rollback');await checkArchive(join(source,receipt.backupId+'.pgdump.gcm'),receipt,verify);}
    let pending=await readReceipt(pendingState,key,tenantId,maxBytes);
    if(pending&&receipt&&same(pending,receipt)){
      await unlink(pendingState);
      pending=null;
    }
    if(pending&&(!completeFiles||pending.completedAt>now()||(receipt&&pending.completedAt<receipt.completedAt)))throw Error('invalid_pending_backup');
    if(pending||!receipt||now()-receipt.completedAt>=intervalMs){
      const previous=receipt;
      if(pending){
        receipt=pending;
      }else{
        const disk=await statfs(source,{bigint:true});if(disk.bavail*disk.bsize<BigInt(maxBytes)+64n*1024n*1024n)throw Error('backup_local_disk_low');
        const backupId=randomUUID(),result=await backup(backupId);
        receipt={tenantId,backupId,bytes:result.bytes,sha256:result.sha256,completedAt:now()};
        if(!valid(receipt,tenantId,maxBytes)||!same(result,receipt))throw Error('invalid_backup_result');
      }
      await checkArchive(join(source,receipt.backupId+'.pgdump.gcm'),receipt,verify);
      if(completeFiles){
        if(!pending)await writeReceipt(pendingState,key,receipt);
        await completeFiles(receipt.backupId);
      }
      if(previous)await recordHistory(source,key,previous,maxBytes);
      await recordHistory(source,key,receipt,maxBytes);
      await writeReceipt(state,key,receipt);
      if(completeFiles)await unlink(pendingState);
      created=true;
    }else if(completeFiles){
      await completeFiles(receipt.backupId);
      await recordHistory(source,key,receipt,maxBytes);
    }
    // Local backup always runs first. A disconnected standby cannot prevent a
    // new recovery point on the primary. Older archives are never deleted.
    if(!standbyDirectory)return {created,backupId:receipt.backupId,completedAt:receipt.completedAt,replicated:false,copiedBytes:0,reason:'standby_disabled'};
    try{
      const root=await realpath(standbyDirectory),local=await realpath(directory);
      if(nested(root,local)||nested(local,root))throw Error('backup_replica_same_directory');
      const destination=join(root,tenantId);await mkdir(destination,{recursive:true,mode:0o700});
      if(await realpath(destination)!==destination)throw Error('backup_replica_path_mismatch');
      const result=await replicate({source,destination,receipt,verify,key,transferBudget});
      return {created,backupId:receipt.backupId,...result};
    }catch(error){
      return {created,backupId:receipt.backupId,replicated:false,copiedBytes:null,reason:/^[a-z_]+$/.test(error.message)?error.message:'backup_replica_unavailable'};
    }
  }finally{await release();}
}
