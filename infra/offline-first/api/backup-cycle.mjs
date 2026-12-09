import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, open, readFile, lstat, link, unlink, copyFile, rename, realpath, statfs } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join, resolve, isAbsolute, relative, sep } from 'node:path';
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
async function writeReceipt(file,key,receipt){
  const temp=file+'.'+randomUUID()+'.tmp';
  try{const f=await open(temp,'wx',0o600);try{await f.writeFile(JSON.stringify({receipt,signature:mac(key,receipt)}));await f.sync();}finally{await f.close();}await rename(temp,file);}
  finally{await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
function same(a,b){return a.tenantId===b.tenantId&&a.backupId===b.backupId&&a.bytes===b.bytes&&a.sha256===b.sha256;}
function nested(a,b){const rel=relative(a,b);return rel===''||(!rel.startsWith('..'+sep)&&rel!=='..'&&!isAbsolute(rel));}
async function checkArchive(path,receipt,verify){const actual=await verify(path,receipt.backupId);if(!same(actual,receipt))throw Error('backup_archive_mismatch');}
async function replicate({source,destination,receipt,verify,key,transferBudget}){
  const filename=receipt.backupId+'.pgdump.gcm';
  const from=join(source,filename),to=join(destination,filename),marker=join(destination,receipt.backupId+'.receipt.json');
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
// One cycle, intended for a single scheduled task. No deletion, promotion,
// cloud access or restore. An interrupted lock requires explicit operator review.
export async function runBackupCycle({directory,standbyDirectory=null,tenantId,key,maxBytes,transferBudget=0,intervalMs=86400000,now=Date.now,backup,verify}){
  if(!uuid.test(tenantId??'')||!Buffer.isBuffer(key)||key.length!==32||!size(maxBytes)||maxBytes>64*1024**3||
    !Number.isSafeInteger(transferBudget)||transferBudget<0||!size(intervalMs)||intervalMs<3600000||
    !isAbsolute(directory)||typeof backup!=='function'||typeof verify!=='function'||(standbyDirectory!==null&&!isAbsolute(standbyDirectory)))throw Error('invalid_backup_cycle_configuration');
  const source=join(resolve(directory),tenantId);await mkdir(source,{recursive:true,mode:0o700});
  if(await realpath(source)!==join(await realpath(directory),tenantId))throw Error('backup_local_path_mismatch');
  const lock=join(source,'cycle.lock'),state=join(source,'latest.receipt.json');
  const handle=await open(lock,'wx',0o600);
  try{
    await handle.writeFile(JSON.stringify({startedAt:now()}));await handle.sync();
    let receipt=await readReceipt(state,key,tenantId,maxBytes),created=false;
    if(receipt){if(receipt.completedAt>now())throw Error('backup_clock_rollback');await checkArchive(join(source,receipt.backupId+'.pgdump.gcm'),receipt,verify);}
    if(!receipt||now()-receipt.completedAt>=intervalMs){
      const disk=await statfs(source,{bigint:true});if(disk.bavail*disk.bsize<BigInt(maxBytes)+64n*1024n*1024n)throw Error('backup_local_disk_low');
      const backupId=randomUUID(),result=await backup(backupId);
      receipt={tenantId,backupId,bytes:result.bytes,sha256:result.sha256,completedAt:now()};
      if(!valid(receipt,tenantId,maxBytes)||!same(result,receipt))throw Error('invalid_backup_result');
      await checkArchive(join(source,backupId+'.pgdump.gcm'),receipt,verify);await writeReceipt(state,key,receipt);created=true;
    }
    // Local backup always runs first. A disconnected standby cannot prevent a
    // new recovery point on the primary. Older archives are never deleted.
    if(!standbyDirectory)return {created,backupId:receipt.backupId,replicated:false,copiedBytes:0,reason:'standby_disabled'};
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
  }finally{await handle.close();await unlink(lock);}
}
