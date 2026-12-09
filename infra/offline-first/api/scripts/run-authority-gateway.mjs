import {createServer} from 'node:http';
import {createPublicKey,createPrivateKey,createHash,timingSafeEqual,randomUUID} from 'node:crypto';
import {mkdir,readFile,lstat,open,rename,unlink} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
import {acceptPublicMusic,readPublicMusic} from '../gateway-music.mjs';
import {planAuthorityTransfer,planEmergencyTransfer,nodeFingerprint} from '../authority-control.mjs';

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const slugPattern=/^[a-z0-9][a-z0-9-]{1,62}$/;
const hash=s=>createHash('sha256').update(s).digest();
async function limited(path,max=65536){const s=await lstat(path);if(!s.isFile()||s.size>max)throw Error('invalid_gateway_file');return readFile(path,'utf8');}
async function atomic(file,value){
 const temp=file+'.'+randomUUID()+'.tmp';
 try{const f=await open(temp,'wx',0o600);try{await f.writeFile(JSON.stringify(value));await f.sync();}finally{await f.close();}await rename(temp,file);}
 finally{await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
async function body(req){
 const chunks=[];let length=0;
 for await(const chunk of req){length+=chunk.length;if(length>65536){req.destroy();throw Error('request_too_large');}chunks.push(chunk);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function publicPayload(s){
 const snap=readPublicMusic(s.latest),state=snap.state;
 const musicData=state?{titulo:state.musica,artista:state.artista,capa:'',duracao:state.duration_seconds,horario:''}:null;
 return {slug:s.slug,userId:s.ownerId,epoch:s.current.epoch,plan:s.current.plan,cursor:snap.available?snap.cursor:null,available:snap.available,musicData,musica:musicData?.titulo??'',artista:musicData?.artista??'',musicStartTime:state?.start_ms??null,syncTrackStartTime:state?.start_ms??null,curiosidade:state?.curiosity??'',musicDeezerArtistImg:'',serverReceivedAt:Date.now(),serverSentAt:Date.now()};
}
async function main(env){
 if(env.HOUSEMIX_AUTHORITY_GATEWAY_APPROVED!=='true'||!isAbsolute(env.HOUSEMIX_AUTHORITY_STATE_DIR??'')||
    !/^[A-Za-z0-9_-]{43,128}$/.test(env.HOUSEMIX_AUTHORITY_ADMIN_TOKEN??''))throw Error('authority_gateway_not_approved');
 const port=Number(env.HOUSEMIX_AUTHORITY_PORT??'8788'),directory=env.HOUSEMIX_AUTHORITY_STATE_DIR;
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('invalid_gateway_configuration');
 const adminKey=createPrivateKey(await limited(env.HOUSEMIX_AUTHORITY_ADMIN_PRIVATE_KEY_FILE,16384));
 if(adminKey.asymmetricKeyType!=='ed25519')throw Error('invalid_gateway_key');
 const config=JSON.parse(await limited(env.HOUSEMIX_AUTHORITY_STATIONS_FILE,256*1024));
 if(!Array.isArray(config)||!config.length||config.length>100)throw Error('invalid_gateway_stations');
 await mkdir(directory,{recursive:true,mode:0o700});
 const lockPath=join(directory,'authority.lock'),lock=await open(lockPath,'wx',0o600);
 const stations=new Map(),tenants=new Set(),owners=new Set();
 let server,heartbeat;
 try{
  for(const c of config){
   if(!slugPattern.test(c.slug)||!uuid.test(c.tenantId)||!uuid.test(c.ownerId)||stations.has(c.slug)||tenants.has(c.tenantId)||owners.has(c.ownerId))throw Error('invalid_gateway_station');
   const keys={};
   for(const p of ['A','B','C']){keys[p]=createPublicKey(await limited(c.keys[p],16384));if(keys[p].asymmetricKeyType!=='ed25519')throw Error('invalid_gateway_key');}
   if(new Set(Object.values(keys).map(nodeFingerprint)).size!==3)throw Error('duplicate_authority_keys');
   const stateFile=join(directory,c.tenantId+'.authority.json');
   let stored;
   try{stored=JSON.parse(await limited(stateFile,16*1024*1024));}catch(e){if(e.code!=='ENOENT')throw e;}
   if(!stored){
    if(env.HOUSEMIX_AUTHORITY_INITIAL_A_APPROVED!=='true')throw Error('authority_state_missing');
    stored={current:{tenantId:c.tenantId,plan:'A',epoch:'1'},history:[],packet:null};
    await atomic(stateFile,stored);
   }
   if(stored.current.tenantId!==c.tenantId||!keys[stored.current.plan]||!/^[1-9]\d{0,18}$/.test(stored.current.epoch)||!Array.isArray(stored.history))throw Error('invalid_authority_state');
   const station={...c,keys,stateFile,...stored,latest:null,busy:false,clients:new Set()};
   if(stored.packet)station.latest=acceptPublicMusic(stored.packet,{tenantId:c.tenantId,epoch:stored.current.epoch,publicKey:keys[stored.current.plan],now:stored.packet.envelope.issuedAt});
   stations.set(c.slug,station);tenants.add(c.tenantId);owners.add(c.ownerId);
  }
  const broadcast=s=>{
   const data='data: '+JSON.stringify(publicPayload(s))+'\n\n';
   for(const res of s.clients){if(res.destroyed||!res.write(data)){res.destroy();s.clients.delete(res);}}
  };
  const authorized=req=>{
   const value=req.headers.authorization;
   return typeof value==='string'&&value.startsWith('Bearer ')&&timingSafeEqual(hash(value.slice(7)),hash(env.HOUSEMIX_AUTHORITY_ADMIN_TOKEN));
  };
  const stateOf=s=>({slug:s.slug,tenantId:s.tenantId,ownerId:s.ownerId,plan:s.current.plan,epoch:s.current.epoch,available:readPublicMusic(s.latest).available,grant:s.history.at(-1)?.grant??null});
  server=createServer(async(req,res)=>{
   const send=(status,data)=>{if(!res.destroyed&&!res.headersSent){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(data));}};
   const admin=req.url==='/v1/admin/stations'||req.url==='/v1/admin/transfer';
   if(admin&&!authorized(req))return send(401,{error:'admin_auth_required'});
   if(req.method==='GET'&&req.url==='/v1/admin/stations')return send(200,{stations:[...stations.values()].map(stateOf)});
   if(req.method==='POST'&&req.url==='/v1/admin/transfer'){
    let s,locked=false;
    try{
     const request=await body(req);s=stations.get(request.slug);
     if(!s)return send(404,{error:'station_not_found'});
     if(s.busy)return send(429,{error:'station_busy'});
     s.busy=true;locked=true;
     const emergency=request.emergency===true,t=emergency?request.ready?.transfer:request.freeze?.transfer,previous=s.history.at(-1);
     if(previous&&!!previous.emergency===emergency&&JSON.stringify(previous.freeze??null)===JSON.stringify(request.freeze??null)&&JSON.stringify(previous.ready)===JSON.stringify(request.ready))return send(200,stateOf(s));
     const common={current:s.current,ready:request.ready,sourceKey:s.keys[s.current.plan],targetKey:s.keys[t?.to],adminKey};
     const {next,grant}=emergency?planEmergencyTransfer({...common,isolationReference:request.isolationReference,acceptDataLoss:request.acceptDataLoss}):planAuthorityTransfer({...common,freeze:request.freeze});
     const record={current:next,history:[...s.history,{freeze:request.freeze??null,ready:request.ready,grant,emergency,...(emergency?{isolationReference:request.isolationReference,acceptDataLoss:true}:{}),at:Date.now()}],packet:null};
     if(Buffer.byteLength(JSON.stringify(record))>15*1024*1024)throw Error('authority_history_capacity');
     await atomic(s.stateFile,record);
     Object.assign(s,record,{latest:null});broadcast(s);return send(200,stateOf(s));
    }catch{return send(409,{error:'authority_transfer_rejected'});}
    finally{if(locked)s.busy=false;}
   }
   const match=/^\/v1\/stations\/([a-z0-9-]+)\/(music|events|ingest\/music)$/.exec(req.url??'');
   const s=match&&stations.get(match[1]);
   if(!s)return send(404,{error:'not_found'});
   if(req.method==='GET'&&match[2]==='music')return send(200,publicPayload(s));
   if(req.method==='GET'&&match[2]==='events'){
    if(s.clients.size>=200)return send(429,{error:'subscriber_limit'});
    res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache, no-store','x-accel-buffering':'no','connection':'keep-alive'});
    res.write('retry: 3000\ndata: '+JSON.stringify(publicPayload(s))+'\n\n');
    s.clients.add(res);res.on('close',()=>s.clients.delete(res));return;
   }
   if(req.method!=='POST'||match[2]!=='ingest/music')return send(404,{error:'not_found'});
   if(s.busy)return send(429,{error:'station_busy'});
   s.busy=true;
   try{
    const packet=await body(req);
    const snapshot=acceptPublicMusic(packet,{tenantId:s.tenantId,epoch:s.current.epoch,publicKey:s.keys[s.current.plan],previous:s.latest});
    const record={current:s.current,history:s.history,packet:{envelope:snapshot,signature:packet.signature}};
    await atomic(s.stateFile,record);
    s.packet=record.packet;s.latest=snapshot;broadcast(s);
    send(200,{epoch:snapshot.epoch,cursor:snapshot.cursor});
   }catch(e){send(/rollback|conflict/.test(e.message)?409:403,{error:'gateway_ingest_rejected'});}
   finally{s.busy=false;}
  });
  server.maxConnections=2000;server.requestTimeout=10000;server.headersTimeout=5000;
  heartbeat=setInterval(()=>{for(const s of stations.values())broadcast(s);},15000);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  await new Promise(resolve=>{const stop=()=>{for(const s of stations.values())for(const res of s.clients)res.end();server.close(resolve);};process.once('SIGTERM',stop);process.once('SIGINT',stop);});
 }finally{clearInterval(heartbeat);if(server?.listening)await new Promise(resolve=>server.close(resolve));await lock.close();await unlink(lockPath);}
}
main(process.env).catch(e=>{console.error(/^[a-z_]+$/.test(e.message)?e.message:'authority_gateway_failed');process.exitCode=1;});
