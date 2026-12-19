import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {backupProgramJournal} from '../program-backup.mjs';
import {startReserves,watchReserve} from '../scripts/sync-reserves.mjs';

test('v2 fanout, restart, outage and overlapping paths',{timeout:10000},async()=>{
  const root=await mkdtemp(resolve('tmp/sync-'));
  const [source,b,c]=['A','B','C'].map(x=>join(root,x));
  await Promise.all([source,b,c].map(p=>mkdir(p)));
  const key=randomBytes(32),tenantId=randomUUID();
  const env={HOUSEMIX_BACKUP_KEY:key.toString('hex'),HOUSEMIX_BACKUP_TENANT_ID:tenantId,
    HOUSEMIX_JOURNAL_REPLICA_APPROVED:'true',HOUSEMIX_JOURNAL_REPLICA_MAX_BYTES:'50000',
    HOUSEMIX_JOURNAL_REPLICA_SOURCE:source,HOUSEMIX_JOURNAL_REPLICA_B:b,HOUSEMIX_JOURNAL_REPLICA_C:c};
  await assert.rejects(startReserves({...env,HOUSEMIX_JOURNAL_REPLICA_C:b},new AbortController().signal,()=>{}));
  for(const cursor of ['1','2','2']){
    await backupProgramJournal({directory:source,key,tenantId,format:'v2',loadPage:async after=>({
      events:after===cursor?[]:[{sequence:cursor,device_id:randomUUID(),operation_id:randomUUID(),
      operator_subject:'lab',created_at:'2026-01-01T00:00:00.000000Z'}],cursor,has_more:false})});
    const controller=new AbortController(),results={};
    await startReserves(env,controller.signal,(name,result)=>{
      results[name]=result;
      if(results.B&&results.C)controller.abort();
    });
    for(const r of Object.values(results))assert.equal(r.cursor,cursor,JSON.stringify(r));
  }
  assert.equal((await readdir(b)).length,2);
  assert.deepEqual(await readdir(b),await readdir(c));
  const stop=new AbortController(),states=[];
  await watchReserve({source,destination:join(root,'missing')},stop.signal,r=>{
    states.push(r);stop.abort();
  },5);
  assert.equal(states[0].unavailable,true);
});
