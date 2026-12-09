import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID,randomBytes} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {signAuthority} from '../authority-control.mjs';
import {signPublicMusic} from '../gateway-music.mjs';
test('multi-station gateway refuses stale publishers, protects admin and retains authority after restart',{timeout:20000},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'hm-authority-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const admin=generateKeyPairSync('ed25519'),adminFile=join(dir,'admin.pem'),stationFile=join(dir,'stations.json');
 await writeFile(adminFile,admin.privateKey.export({type:'pkcs8',format:'pem'}));
 const token=randomBytes(40).toString('base64url'),stations=[];
 for(const slug of ['first','second']){
  const tenantId=randomUUID(),ownerId=randomUUID(),keys={},privateKeys={};
  for(const p of ['A','B','C']){
   const pair=generateKeyPairSync('ed25519');keys[p]=join(dir,slug+p+'.pem');privateKeys[p]=pair.privateKey;
   await writeFile(keys[p],pair.publicKey.export({type:'spki',format:'pem'}));
  }
  stations.push({slug,tenantId,ownerId,keys,privateKeys});
 }
 await writeFile(stationFile,JSON.stringify(stations.map(({privateKeys,...s})=>s)));
 const net=createServer();net.listen(0,'127.0.0.1');await once(net,'listening');const port=net.address().port;await new Promise(r=>net.close(r));
 const env={...process.env,HOUSEMIX_AUTHORITY_GATEWAY_APPROVED:'true',HOUSEMIX_AUTHORITY_INITIAL_A_APPROVED:'true',HOUSEMIX_AUTHORITY_STATE_DIR:dir,HOUSEMIX_AUTHORITY_PORT:String(port),HOUSEMIX_AUTHORITY_ADMIN_TOKEN:token,HOUSEMIX_AUTHORITY_ADMIN_PRIVATE_KEY_FILE:adminFile,HOUSEMIX_AUTHORITY_STATIONS_FILE:stationFile};
 const base='http://127.0.0.1:'+port,headers={authorization:'Bearer '+token,'content-type':'application/json'};
 let proc;
 const stop=async()=>{if(proc&&proc.exitCode===null&&proc.signalCode===null){const exited=once(proc,'exit');proc.kill('SIGTERM');await exited;}};
 const get=(path,auth=false)=>fetch(base+path,{headers:auth?headers:{},signal:AbortSignal.timeout(3000)});
 const post=(path,body,auth=false)=>fetch(base+path,{method:'POST',headers:auth?headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(3000)});
 const start=async()=>{proc=spawn(process.execPath,[fileURLToPath(new URL('../scripts/run-authority-gateway.mjs',import.meta.url))],{env,stdio:'ignore'});for(let i=0;i<80;i++){try{if((await get('/v1/stations/first/music')).ok)return;}catch{}if(proc.exitCode!==null)throw Error('receiver exited');await sleep(50);}throw Error('receiver not ready');};
 const first=stations[0],second=stations[1],now=Date.now();
 const state={playable:true,artista:'Artist',musica:'Song',start_ms:now-1000,duration_seconds:180,curiosity:'',curiosity_expires_ms:null};
 const packet=(s,p,epoch,cursor)=>signPublicMusic({tenantId:s.tenantId,epoch,cursor,issuedAt:Date.now(),state},s.privateKeys[p]);
 try{
  await start();
  assert.equal((await get('/v1/admin/stations')).status,401);
  assert.equal((await post('/v1/stations/first/ingest/music',packet(first,'A','1','4'))).status,200);
  assert.equal((await post('/v1/stations/second/ingest/music',packet(first,'A','1','4'))).status,403);
  assert.equal((await(await get('/v1/stations/first/music')).json()).userId,first.ownerId);
  const transfer={tenantId:first.tenantId,from:'A',to:'B',epoch:'1',digest:'a'.repeat(64)};
  const body={slug:'first',freeze:signAuthority('frozen',transfer,first.privateKeys.A),ready:signAuthority('ready',transfer,first.privateKeys.B)};
  assert.equal((await post('/v1/admin/transfer',body)).status,401);
  const result=await(await post('/v1/admin/transfer',body,true)).json();assert.equal(result.epoch,'2');assert.equal(result.plan,'B');
  assert.equal((await(await post('/v1/admin/transfer',body,true)).json()).epoch,'2');
  assert.equal((await post('/v1/stations/first/ingest/music',packet(first,'A','1','5'))).status,403);
  assert.equal((await post('/v1/stations/first/ingest/music',packet(first,'A','2','5'))).status,403);
  assert.equal((await post('/v1/stations/first/ingest/music',packet(first,'B','2','4'))).status,200);
  assert.equal((await(await get('/v1/stations/second/music')).json()).epoch,'1');
  await stop();await start();
  const restored=await(await get('/v1/stations/first/music')).json();assert.equal(restored.plan,'B');assert.equal(restored.cursor,'4');
  const emergency={tenantId:first.tenantId,from:'B',to:'C',epoch:'2',digest:'b'.repeat(64)};
  const request={slug:'first',emergency:true,ready:signAuthority('emergency-ready',emergency,first.privateKeys.C)};
  assert.equal((await post('/v1/admin/transfer',request,true)).status,409);
  const next=await(await post('/v1/admin/transfer',{...request,acceptDataLoss:true,isolationReference:'Synthetic: machine disconnected and quarantined'},true)).json();
  assert.equal(next.plan,'C');assert.equal(next.epoch,'3');assert.equal(next.grant.emergency,true);
  assert.equal((await post('/v1/stations/first/ingest/music',packet(first,'C','3','0'))).status,200);
  assert.equal((await post('/v1/stations/first/ingest/music',packet(first,'B','2','6'))).status,403);
  assert.equal((await(await get('/v1/stations/second/music')).json()).userId,second.ownerId);
 }finally{await stop();}
});
