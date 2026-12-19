import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash,createHmac} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir,hostname} from 'node:os';
import {join} from 'node:path';
import {runBackupCycle} from '../backup-cycle.mjs';
import {acquireBackupCycleLock} from '../backup-cycle-lock.mjs';
// Synthetic archive stand-in: production supplies the AES-GCM verifier.
test('backup cycle never overwrites, resumes replication and honors transfer budget',async t=>{
 const root=await mkdtemp(join(tmpdir(),'hm-backup-cycle-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const directory=join(root,'primary'),standbyDirectory=join(root,'standby');await mkdir(standbyDirectory);
 const tenantId=randomUUID(),key=randomBytes(32),data=randomBytes(1024),sha256=createHash('sha256').update(data).digest('hex');let calls=0,clock=Date.now();
 const backup=async backupId=>{calls++;await writeFile(join(directory,tenantId,backupId+'.pgdump.gcm'),Buffer.concat([Buffer.alloc(33),data]),{flag:'wx'});return {tenantId,backupId,bytes:data.length,sha256};};
 const verify=async(path,backupId)=>{const raw=await readFile(path);return {tenantId,backupId,bytes:raw.length-33,sha256:createHash('sha256').update(raw.subarray(33)).digest('hex')};};
 const options={directory,standbyDirectory,tenantId,key,maxBytes:2048,now:()=>clock,backup,verify};
 const first=await runBackupCycle(options);assert.equal(first.created,true);assert.equal(first.replicated,false);assert.equal(calls,1);
 const second=await runBackupCycle({...options,transferBudget:4096});assert.equal(second.created,false);assert.equal(second.replicated,true);assert.equal(second.copiedBytes,1057);
 assert.equal((await runBackupCycle({...options,transferBudget:4096})).copiedBytes,0);assert.equal(calls,1);
 clock+=86400000;const third=await runBackupCycle({...options,transferBudget:4096});assert.equal(third.created,true);assert.equal(calls,2);
 assert.equal((await readdir(join(standbyDirectory,tenantId))).filter(x=>x.endsWith('.gcm')).length,2);
 const target=join(standbyDirectory,tenantId,third.backupId+'.pgdump.gcm');await writeFile(target,Buffer.alloc(1057));
 assert.equal((await runBackupCycle({...options,transferBudget:4096})).reason,'backup_archive_mismatch');assert.equal(calls,2);
 await rm(standbyDirectory,{recursive:true});clock+=86400000;const offline=await runBackupCycle({...options,transferBudget:4096});assert.equal(offline.created,true);assert.equal(offline.replicated,false);assert.equal(calls,3);
});
test('cycle rejects a nested standby and refuses concurrent execution',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'hm-backup-lock-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const tenantId=randomUUID(),key=randomBytes(32),standbyDirectory=join(directory,'nested');await mkdir(standbyDirectory);
 const options={directory,standbyDirectory,tenantId,key,maxBytes:2048,backup:async backupId=>{const sha256='a'.repeat(64);await writeFile(join(directory,tenantId,backupId+'.pgdump.gcm'),Buffer.alloc(34));return {tenantId,backupId,bytes:1,sha256};},verify:async(_path,backupId)=>({tenantId,backupId,bytes:1,sha256:'a'.repeat(64)})};
 assert.equal((await runBackupCycle(options)).reason,'backup_replica_same_directory');
 await writeFile(join(directory,tenantId,'cycle.lock'),'existing');await assert.rejects(runBackupCycle({...options,standbyDirectory:null}),{code:'EEXIST'});
});

test('a file backup failure preserves the last published receipt and retries the same database archive', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'hm-backup-pending-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const tenantId = randomUUID();
  const key = randomBytes(32);
  const sha256 = 'a'.repeat(64);
  let clock = Date.now();
  let fail = false;
  const dumps = [];
  const completions = [];
  const options = {
    directory, tenantId, key, maxBytes: 2048, now: () => clock,
    async backup(backupId) {
      dumps.push(backupId);
      return { tenantId, backupId, bytes: 1, sha256 };
    },
    async verify(_path, backupId) {
      return { tenantId, backupId, bytes: 1, sha256 };
    },
    async completeFiles(backupId) {
      completions.push(backupId);
      if (fail) throw new Error('file_backup_unavailable');
    },
  };
  const first = await runBackupCycle(options);
  const latest = join(directory, tenantId, 'latest.receipt.json');
  const published = await readFile(latest, 'utf8');
  clock += 86_400_000;
  fail = true;
  await assert.rejects(runBackupCycle(options), /file_backup_unavailable/);
  assert.equal(await readFile(latest, 'utf8'), published);
  const pendingReceipt = join(directory, tenantId, 'pending-files.receipt.json');
  const pending = JSON.parse(await readFile(pendingReceipt, 'utf8')).receipt;
  const history = id => join(directory, tenantId, id + '.receipt.json');
  await assert.rejects(readFile(history(pending.backupId)), { code: 'ENOENT' });
  fail = false;
  const recovered = await runBackupCycle(options);
  assert.notEqual(recovered.backupId, first.backupId);
  assert.deepEqual(dumps, [first.backupId, recovered.backupId]);
  assert.deepEqual(completions, [first.backupId, recovered.backupId, recovered.backupId]);
  assert.equal(await readFile(history(first.backupId), 'utf8'), published);
  assert.equal(await readFile(history(recovered.backupId), 'utf8'), await readFile(latest, 'utf8'));
});

test('recovery replaces only signed locks whose local owner has exited', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'hm-backup-owner-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'cycle.lock');
  const tenantId = randomUUID();
  const key = randomBytes(32);
  let recovery = Promise.resolve();
  const guardRecovery = recover => {
    const current = recovery.then(recover);
    recovery = current.catch(() => {});
    return current;
  };
  const owner = { host: hostname(), tenantId, pid: 2147483647, id: randomUUID() };
  const signed = JSON.stringify({ owner, mac: createHmac('sha256', key)
    .update('housemix-backup-lock-v1\n').update(JSON.stringify(owner)).digest('hex') });
  await writeFile(path, signed);
  await assert.rejects(acquireBackupCycleLock(path, randomBytes(32), tenantId, guardRecovery), { code: 'EEXIST' });
  assert.equal(await readFile(path, 'utf8'), signed);
  const attempts = await Promise.allSettled([
    acquireBackupCycleLock(path, key, tenantId, guardRecovery),
    acquireBackupCycleLock(path, key, tenantId, guardRecovery),
  ]);
  const [winner, loser] = attempts.sort((a, b) => a.status.localeCompare(b.status));
  assert.equal(winner.status, 'fulfilled');
  assert.equal(loser.status, 'rejected');
  assert.equal(loser.reason.code, 'EEXIST');
  const active = await readFile(path, 'utf8');
  assert.equal(JSON.parse(active).owner.pid, process.pid);
  await assert.rejects(acquireBackupCycleLock(path, key, tenantId, guardRecovery), { code: 'EEXIST' });
  assert.equal(await readFile(path, 'utf8'), active);
  await winner.value();
  assert.deepEqual(await readdir(directory), []);
});
