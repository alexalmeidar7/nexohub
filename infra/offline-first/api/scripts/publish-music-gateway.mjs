import {createPrivateKey} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {signPublicMusic} from '../gateway-music.mjs';
import {signSchedule} from '../gateway-schedule.mjs';

async function main(env){
  if(env.HOUSEMIX_GATEWAY_PUBLISH_APPROVED!=='true')throw Error('gateway_publish_not_approved');
  const local=new URL(env.HOUSEMIX_GATEWAY_LOCAL_URL),remote=new URL(env.HOUSEMIX_GATEWAY_REMOTE_URL);
  const tenantId=env.HOUSEMIX_GATEWAY_TENANT_ID,epoch=env.HOUSEMIX_GATEWAY_EPOCH;
  const schedule=/^\/v1\/stations\/[a-z0-9-]{2,63}\/ingest\/schedule$/.test(remote.pathname);
  if(local.protocol!=='http:'||local.hostname!=='127.0.0.1'||local.username||local.password||local.pathname!=='/'||local.search||local.hash||
     remote.protocol!=='https:'||remote.username||remote.password||!schedule&&!(/^\/v1\/ingest\/music$|^\/v1\/stations\/[a-z0-9-]{2,63}\/ingest\/music$/).test(remote.pathname)||remote.search||remote.hash||
     !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenantId??'')||!/^[1-9]\d{0,18}$/.test(epoch??'')||
     !/^[A-Za-z0-9_-]{32,256}$/.test(env.HOUSEMIX_GATEWAY_DEVICE_KEY??''))throw Error('invalid_gateway_configuration');
  const info=await stat(env.HOUSEMIX_GATEWAY_PRIVATE_KEY_FILE);
  if(!info.isFile()||info.size>16384)throw Error('invalid_gateway_key');
  const privateKey=createPrivateKey(await readFile(env.HOUSEMIX_GATEWAY_PRIVATE_KEY_FILE));
  if(privateKey.asymmetricKeyType!=='ed25519')throw Error('invalid_gateway_key');
  const controller=new AbortController();
  const stop=()=>controller.abort();
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
  let cursor='0',failures=0,first=true,lastSent=0;
  while(!controller.signal.aborted){
    try{
      const url=new URL(schedule?'/v1/gateway/schedule':'/v1/gateway/music',local);
      if(!schedule){url.searchParams.set('after',cursor);url.searchParams.set('wait_ms',first?'0':'25000');}
      const source=await fetch(url,{headers:{authorization:'Bearer '+env.HOUSEMIX_GATEWAY_DEVICE_KEY},redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(32000)])});
      if(!source.ok){if([401,403,409].includes(source.status))throw Error('gateway_authority_rejected');throw Error('gateway_source_unavailable');}
      const data=await source.json();
      if(data.tenantId!==tenantId||((schedule||data.authorityEpoch!==undefined)&&data.authorityEpoch!==epoch))throw Error('gateway_authority_rejected');
      // Immediate state changes; no redundant WAN sends between heartbeats.
      if(!first&&data.cursor===cursor&&Date.now()-lastSent<(schedule?120000:40000)){
        if(schedule)await sleep(30000,undefined,{signal:controller.signal});
        continue;
      }
      const envelope={tenantId,epoch,cursor:data.cursor,issuedAt:Date.now()};
      const packet=schedule?signSchedule({...envelope,programs:data.programs},privateKey):signPublicMusic({...envelope,state:data.state},privateKey);
      const result=await fetch(remote,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(packet),
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(6000)])});
      if([401,403,409].includes(result.status))throw Error('gateway_authority_rejected');
      if(!result.ok)throw Error('gateway_destination_unavailable');
      const receipt=await result.json();
      if(receipt.cursor!==data.cursor||receipt.epoch!==epoch)throw Error('gateway_receipt_invalid');
      cursor=data.cursor;first=false;failures=0;lastSent=Date.now();
      if(schedule)await sleep(30000,undefined,{signal:controller.signal});
    }catch(error){
      if(controller.signal.aborted)break;
      if(error.message==='gateway_authority_rejected')throw error;
      failures=Math.min(failures+1,6);
      await sleep(Math.min(60000,1000*2**failures)+Math.floor(Math.random()*500),undefined,{signal:controller.signal}).catch(()=>{});
    }
  }
}
main(process.env).catch(error=>{console.error(/^[a-z_]+$/.test(error.message)?error.message:'gateway_publisher_failed');process.exitCode=1;});
