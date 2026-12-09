import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {signPublicMusic} from '../gateway-music.mjs';
test('gateway HTTP receiver preserves confirmed cursor across restart and refuses another authority', {timeout:10000}, async t=>{
 const directory=await mkdtemp(join(tmpdir(),'hm-gateway-http-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const key=generateKeyPairSync('ed25519'),tenantId=randomUUID(),epoch='1';
 const keyFile=join(directory,'public.pem');await writeFile(keyFile,key.publicKey.export({type:'spki',format:'pem'}));
 const net=createServer();net.listen(0,'127.0.0.1');await once(net,'listening');const port=net.address().port;await new Promise(r=>net.close(r));
 const base='http://127.0.0.1:'+port;
 const env={...process.env,HOUSEMIX_GATEWAY_RECEIVER_APPROVED:'true',HOUSEMIX_GATEWAY_TENANT_ID:tenantId,HOUSEMIX_GATEWAY_EPOCH:epoch,HOUSEMIX_GATEWAY_STATE_DIR:directory,HOUSEMIX_GATEWAY_RECEIVER_PORT:String(port),HOUSEMIX_GATEWAY_PUBLIC_KEY_FILE:keyFile};
 let proc;
 const stop=async()=>{if(proc&&proc.exitCode===null&&proc.signalCode===null){const exited=once(proc,'exit');proc.kill('SIGTERM');await exited;}};
 t.after(stop);
 const get=()=>fetch(base+'/v1/public/music',{signal:AbortSignal.timeout(1000)});
 const start=async()=>{proc=spawn(process.execPath,[fileURLToPath(new URL('../scripts/run-music-gateway.mjs',import.meta.url))],{env,stdio:'ignore'});for(let i=0;i<60;i++){try{if((await get()).ok)return;}catch{}if(proc.exitCode!==null)throw Error('receiver exited');await sleep(50);}throw Error('receiver not ready');};
 const send=packet=>fetch(base+'/v1/ingest/music',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(packet),signal:AbortSignal.timeout(2000)});
 const now=Date.now(),state={playable:true,artista:'Artist',musica:'Song',start_ms:now-1000,duration_seconds:180,curiosity:'Text',curiosity_expires_ms:now+20000};
 const envelope={tenantId,epoch,cursor:'4',issuedAt:now,state};
 try{
   await start();assert.deepEqual(await(await get()).json(),{available:false,state:null});
   assert.equal((await send({...signPublicMusic(envelope,key.privateKey),extra:'never persist'})).status,200);
   assert.equal((await(await get()).json()).state.musica,'Song');
   assert(!String(await readFile(join(directory,tenantId+'.'+epoch+'.json'))).includes('never persist'));
   await stop();await start();assert.equal((await(await get()).json()).cursor,'4');
   assert.equal((await send(signPublicMusic({...envelope,cursor:'3'},key.privateKey))).status,409);
   assert.equal((await send(signPublicMusic({...envelope,epoch:'2'},key.privateKey))).status,403);
   const accepted=await send(signPublicMusic({...envelope,cursor:'5',state:null},key.privateKey));assert.deepEqual(await accepted.json(),{cursor:'5',epoch});
   assert.equal((await(await get()).json()).state,null);
 }finally{await stop();}
});
