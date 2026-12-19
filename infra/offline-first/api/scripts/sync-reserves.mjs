import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { replicateProgramJournal } from '../program-backup.mjs';

function separate(a,b) {
  const p=relative(a,b);
  return isAbsolute(p)||p.startsWith('..'+sep);
}

// Each reserve has its own progress and backoff. A slow share cannot stall its peer.
export async function watchReserve(options, signal, report, interval=30000) {
  let pause=interval;
  while(!signal.aborted) {
    try {
      const root=await realpath(options.destination);
      if(relative(root,options.destination)!=='') throw Error('redirected_share');
      const result=await replicateProgramJournal(options);
      report(result);
      pause=interval;
    } catch {
      report({caughtUp:false,unavailable:true});
      pause=Math.min(300000,pause*2);
    }
    if(!signal.aborted) await delay(pause,null,{signal}).catch(e=>{
      if(e.name!=='AbortError') throw e;
    });
  }
}

export async function startReserves(env,signal,report) {
  const paths=['SOURCE','B','C'].map(s=>env['HOUSEMIX_JOURNAL_REPLICA_'+s]);
  const maxBytes=Number(env.HOUSEMIX_JOURNAL_REPLICA_MAX_BYTES);
  const tenantId=env.HOUSEMIX_BACKUP_TENANT_ID;
  if(env.HOUSEMIX_JOURNAL_REPLICA_APPROVED!=='true'||paths.some(p=>!p||!isAbsolute(p))||
     !Number.isSafeInteger(maxBytes)||maxBytes<1||!/^([a-f0-9]{8})(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenantId??'')||
     !/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY??'')) throw Error('invalid_settings');
  for(const a of paths) if(paths.filter(b=>!separate(a,b)).length!==1) throw Error('overlapping_paths');
  if(new Set(paths).size!==3||relative(await realpath(paths[0]),paths[0])!=='') throw Error('invalid_source');
  const key=Buffer.from(env.HOUSEMIX_BACKUP_KEY,'hex');
  try {
    await Promise.all(paths.slice(1).map((destination,i)=>watchReserve({
      source:paths[0],destination,key,tenantId,maxBytes,format:'v2'
    },signal,status=>report(i?'C':'B',status))));
  } finally { key.fill(0); }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const controller=new AbortController();
  for(const event of ['SIGINT','SIGTERM'])process.once(event,()=>controller.abort());
  startReserves(process.env,controller.signal,(node,status)=>console.log(JSON.stringify({node,...status})))
    .catch(()=>{console.error('reserve_sync_failed');process.exitCode=1;});
}
