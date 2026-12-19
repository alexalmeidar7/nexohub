import {createServer} from 'node:http';
import {createServer as secureServer} from 'node:https';
import {connectNexo} from '../nexo-backup.mjs';
import {verifyEvidence} from '../nexo-evidence.mjs';
import {forwardListenerCover,forwardListenerVote,listenerUpstreams} from '../gateway-listener-votes.mjs';
import {forwardCampaigns,forwardCampaignEvent} from '../gateway-campaigns.mjs';
import {createPublicKey,createPrivateKey,createHash,timingSafeEqual,randomUUID} from 'node:crypto';
import {mkdir,readFile,lstat,open,rename,unlink} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
import {acceptPublicMusic,readPublicMusic} from '../gateway-music.mjs';
import {acceptSchedule,scheduleMaxAge} from '../gateway-schedule.mjs';
import {planAuthorityTransfer,planEmergencyTransfer,nodeFingerprint,verifyAuthorityHistory} from '../authority-control.mjs';

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const slugPattern=/^[a-z0-9][a-z0-9-]{1,62}$/;
const hash=s=>createHash('sha256').update(s).digest();
async function limited(path,max=65536){const s=await lstat(path);if(!s.isFile()||s.size>max)throw Error('invalid_gateway_file');return readFile(path,'utf8');}
async function atomic(file,value){
 const temp=file+'.'+randomUUID()+'.tmp';
 try{const f=await open(temp,'wx',0o600);try{await f.writeFile(JSON.stringify(value));await f.sync();}finally{await f.close();}await rename(temp,file);}
 finally{await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
async function body(req,onBytes){
 const chunks=[];let length=0;
 for await(const chunk of req){onBytes?.(chunk.length);length+=chunk.length;if(length>65536){req.destroy();throw Error('request_too_large');}chunks.push(chunk);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function stationTraffic(since){
 const module=()=>({responses:0,responseBytes:0,ingestBytes:0,accepted:0,rejected:0,lastIngestMs:null});
 return {since,music:module(),schedule:module(),events:{connections:0,frames:0,bytes:0}};
}
function sendFrame(station,response,frame,frameBytes){
 station.traffic.events.frames++;
 station.traffic.events.bytes+=frameBytes;
 return response.write(frame);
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
 const stations=new Map(),tenants=new Set(),owners=new Set(),keyFingerprints=new Set([nodeFingerprint(adminKey)]);
 const trafficStartedAt=Date.now();
 let server,heartbeat;
 try{
  for(const c of config){
   if(c.nexo?.identityFile){
     const key=createPublicKey(await limited(c.keys.A,16384));
     const identity=verifyEvidence(JSON.parse(await limited(c.nexo.identityFile)),key,"A");
     for(const k of ["slug","tenantId","ownerId"]){
       if(c[k]!==undefined&&c[k]!==identity[k])throw Error("identity_conflict");
       c[k]=identity[k];
     }
   }
   if(!slugPattern.test(c.slug)||!uuid.test(c.tenantId)||!uuid.test(c.ownerId)||stations.has(c.slug)||tenants.has(c.tenantId)||owners.has(c.ownerId))throw Error('invalid_gateway_station');
   const keys={};
   for(const p of ['A','B','C']){keys[p]=createPublicKey(await limited(c.keys[p],16384));if(keys[p].asymmetricKeyType!=='ed25519')throw Error('invalid_gateway_key');}
   for(const key of Object.values(keys)){
    const fingerprint=nodeFingerprint(key);
    if(keyFingerprints.has(fingerprint))throw Error('duplicate_authority_keys');
    keyFingerprints.add(fingerprint);
   }
   const stateFile=join(directory,c.tenantId+'.authority.json');
   let stored;
   try{stored=JSON.parse(await limited(stateFile,16*1024*1024));}catch(e){if(e.code!=='ENOENT')throw e;}
   if(!stored){
    if(env.HOUSEMIX_AUTHORITY_INITIAL_A_APPROVED!=='true')throw Error('authority_state_missing');
    stored={current:{tenantId:c.tenantId,plan:'A',epoch:'1'},history:[],packet:null};
    await atomic(stateFile,stored);
   }
   if(stored.current.tenantId!==c.tenantId||!keys[stored.current.plan]||!/^[1-9]\d{0,18}$/.test(stored.current.epoch)||!Array.isArray(stored.history))throw Error('invalid_authority_state');
   const transitions=verifyAuthorityHistory(stored,c.tenantId,keys,createPublicKey(adminKey));
   const station={...c,keys,stateFile,current:stored.current,history:stored.history,packet:stored.packet,
     schedulePacket:stored.schedulePacket,transitions,latest:null,schedule:null,busy:false,clients:new Set(),traffic:stationTraffic(trafficStartedAt)};
   station.voteUpstreams=listenerUpstreams(c.voteUpstreams);
   station.votesInFlight=0;
   station.campaignUpstreams=listenerUpstreams(c.campaignUpstreams);
   station.campaignRequests=0;
   if(stored.packet)station.latest=acceptPublicMusic(stored.packet,{tenantId:c.tenantId,epoch:stored.current.epoch,publicKey:keys[stored.current.plan],now:stored.packet.envelope.issuedAt});
   if(stored.schedulePacket)station.schedule=acceptSchedule(stored.schedulePacket,{tenantId:c.tenantId,epoch:stored.current.epoch,key:keys[stored.current.plan],now:stored.schedulePacket.envelope.issuedAt});
   stations.set(c.slug,station);tenants.add(c.tenantId);owners.add(c.ownerId);
   if(c.nexo)station.backup=await connectNexo({station,directory,adminKey,atomic,limited});
  }
  const broadcast=s=>{
   if(!s.clients.size)return;
   const data='data: '+JSON.stringify(publicPayload(s))+'\n\n';
   const bytes=Buffer.byteLength(data);
   for(const res of s.clients){if(res.destroyed||!sendFrame(s,res,data,bytes)){res.destroy();s.clients.delete(res);}}
  };
 const authorized=req=>{
   const value=req.headers.authorization;
   return typeof value==='string'&&value.startsWith('Bearer ')&&timingSafeEqual(hash(value.slice(7)),hash(env.HOUSEMIX_AUTHORITY_ADMIN_TOKEN));
  };
  const stateOf=s=>({
   slug:s.slug,tenantId:s.tenantId,ownerId:s.ownerId,plan:s.current.plan,epoch:s.current.epoch,
   available:readPublicMusic(s.latest).available,grant:s.history.at(-1)?.grant??null,
   transitions:s.transitions.slice(-20),transferCount:s.transitions.length,
   music:{cursor:s.latest?.cursor??null,publishedAt:s.latest?.issuedAt??null,subscribers:s.clients.size},
   schedule:{cursor:s.schedule?.cursor??null,publishedAt:s.schedule?.issuedAt??null},
   traffic:s.traffic,
  });
  const managed=config.some(c=>c.nexo);
  async function transfer(request,send){
    let s,locked=false;
    try{
     s=stations.get(request.slug);
     if(!s)return send(404,{error:'station_not_found'});
     if(s.busy)return send(429,{error:'station_busy'});
     s.busy=true;locked=true;
     const emergency=request.emergency===true,t=emergency?request.ready?.transfer:request.freeze?.transfer,previous=s.history.at(-1);
     if(previous&&!!previous.emergency===emergency&&JSON.stringify(previous.freeze??null)===JSON.stringify(request.freeze??null)&&JSON.stringify(previous.ready)===JSON.stringify(request.ready))return send(200,stateOf(s));
     const common={current:s.current,ready:request.ready,sourceKey:s.keys[s.current.plan],targetKey:s.keys[t?.to],adminKey};
     if(s.backup&&(emergency||!s.backup.allowed(t?.to)))return send(409,{error:'reserve_not_eligible'});
     const {next,grant}=emergency?planEmergencyTransfer({...common,isolationReference:request.isolationReference,acceptDataLoss:request.acceptDataLoss}):planAuthorityTransfer({...common,freeze:request.freeze});
     const record={current:next,history:[...s.history,{freeze:request.freeze??null,ready:request.ready,grant,emergency,...(emergency?{isolationReference:request.isolationReference,acceptDataLoss:true}:{}),at:Date.now()}],packet:null,schedulePacket:null};
     if(Buffer.byteLength(JSON.stringify(record))>15*1024*1024)throw Error('authority_history_capacity');
     await atomic(s.stateFile,record);
     s.transitions.push({from:t.from,to:t.to,epoch:next.epoch,emergency});
     Object.assign(s,record,{latest:null,schedule:null});s.backup?.refresh();broadcast(s);return send(200,stateOf(s));
    }catch{return send(409,{error:'authority_transfer_rejected'});}
    finally{if(locked)s.busy=false;}
  }
  async function handoff(s){
    const path=s.nexo?.proofDirectory;
    if(!s.backup||!path||s.busy||!isAbsolute(path))return;
    const prefix=join(path,s.tenantId+"."+s.current.epoch);
    const request=JSON.parse(await limited(prefix+".request.json"));
    if(request.slug!==s.slug||request.emergency||request.freeze?.transfer?.epoch!==s.current.epoch)throw Error("invalid_handoff");
    await transfer(request,(status)=>{if(status!==200)throw Error("handoff_refused");});
  }
  const serve=managed?secureServer.bind(null,{
    cert:await limited(env.NEXO_BACKUP_CERT,65536),key:await limited(env.NEXO_BACKUP_KEY,16384),minVersion:'TLSv1.2'
  }):createServer;
  server=serve(async(req,res)=>{
   let traffic;
   const send=(status,data)=>{
    if(res.destroyed||res.headersSent)return;
    const response=JSON.stringify(data);
    if(traffic){traffic.responses++;traffic.responseBytes+=Buffer.byteLength(response);}
    res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    res.end(response);
   };
   const discovery=req.url==='/v1/admin/nexo-backup/discover';
   const nexo=req.url==='/v1/admin/nexo-backup'||discovery;
   const admin=req.url==='/v1/admin/stations'||req.url==='/v1/admin/transfer'||nexo;
   if(admin&&!authorized(req))return send(401,{error:'admin_auth_required'});
   if(nexo){
     if(!managed)return send(404,{error:'not_enabled'});
     if(discovery){
       if(req.method!=="POST")return send(405,{error:"method_not_allowed"});
       let email;
       try{email=(await body(req)).email;}catch{return send(400,{error:"invalid_request"});}
       if(typeof email!=="string"||email.length>254||!/^\S+@[^@\s]+\.[^@\s]+$/.test(email.trim()))return send(400,{error:"invalid_email"});
       const found=[...stations.values()].filter(s=>s.backup?.matches(email));
       return found.length?send(200,{stations:found.map(s=>s.backup.view())}):send(404,{error:"station_not_verified"});
     }
     if(req.method==='GET')return send(200,{version:1,stations:[...stations.values()].filter(s=>s.backup).map(s=>s.backup.view())});
     if(req.method!=='POST')return send(405,{error:'method_not_allowed'});
     let input;
     try{input=await body(req);}catch{return send(400,{error:'invalid_request'});}
     const s=stations.get(input?.slug);
     if(!s?.backup)return send(404,{error:'station_not_found'});
     if(s.busy)return send(429,{error:'station_busy'});
     s.busy=true;
     try{
       const result=await s.backup.command(input);
       if(['enable','disable','sync'].includes(input.action))s.backup.refresh();
       return send(result.queued?202:200,result);
     }catch(e){return send(409,{error:/^[a-z_]+$/.test(e.message)?e.message:'command_failed'});}
     finally{s.busy=false;}
   }
   if(req.method==='GET'&&req.url==='/v1/admin/stations')return send(200,{stations:[...stations.values()].map(stateOf)});
   if(req.method==='POST'&&req.url==='/v1/admin/transfer'){
    try{return await transfer(await body(req),send);}catch{return send(409,{error:'authority_transfer_rejected'});}
   }
   if(await forwardListenerCover(req,res,stations,send))return;
   if(await forwardListenerVote(req,stations,body,send))return;
   if(await forwardCampaignEvent(req,stations,body,send))return;
   if(await forwardCampaigns(req,res,stations,send))return;
   const match=/^\/v1\/stations\/([a-z0-9-]+)\/(music|events|schedule|ingest\/music|ingest\/schedule)$/.exec(req.url??'');
   const s=match&&stations.get(match[1]);
   if(!s)return send(404,{error:'not_found'});
   const schedule=match[2]==='schedule'||match[2]==='ingest/schedule';
   if(match[2]!=='events')traffic=s.traffic[schedule?'schedule':'music'];
   if(req.method==='GET'&&match[2]==='music')return send(200,publicPayload(s));
   if(req.method==='GET'&&match[2]==='schedule'){
    if(!s.schedule||s.schedule.issuedAt>Date.now()+5000||Date.now()-s.schedule.issuedAt>scheduleMaxAge)return send(503,{error:'schedule_unavailable'});
    const {epoch,cursor,programs}=s.schedule;
    return send(200,{slug:s.slug,userId:s.ownerId,epoch,cursor,programs});
   }
   if(req.method==='GET'&&match[2]==='events'){
    if(s.clients.size>=200)return send(429,{error:'subscriber_limit'});
    res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache, no-store','x-accel-buffering':'no','connection':'keep-alive'});
    s.traffic.events.connections++;
    const initial='retry: 3000\ndata: '+JSON.stringify(publicPayload(s))+'\n\n';
    if(!sendFrame(s,res,initial,Buffer.byteLength(initial))){res.destroy();return;}
    s.clients.add(res);res.on('close',()=>s.clients.delete(res));return;
   }
   if(req.method!=='POST'||(match[2]!=='ingest/music'&&match[2]!=='ingest/schedule'))return send(404,{error:'not_found'});
   if(s.busy){traffic.rejected++;return send(429,{error:'station_busy'});}
   s.busy=true;
   const started=performance.now();
   const acknowledge=snapshot=>{
    traffic.accepted++;
    traffic.lastIngestMs=Math.round((performance.now()-started)*100)/100;
    send(200,{epoch:snapshot.epoch,cursor:snapshot.cursor});
   };
   try{
    const packet=await body(req,bytes=>{traffic.ingestBytes+=bytes;});
    if(schedule){
     const snapshot=acceptSchedule(packet,{tenantId:s.tenantId,epoch:s.current.epoch,key:s.keys[s.current.plan],previous:s.schedule});
     const schedulePacket={envelope:snapshot,signature:packet.signature};
     await atomic(s.stateFile,{current:s.current,history:s.history,packet:s.packet,schedulePacket});
     Object.assign(s,{schedule:snapshot,schedulePacket});
     return acknowledge(snapshot);
    }
    const snapshot=acceptPublicMusic(packet,{tenantId:s.tenantId,epoch:s.current.epoch,publicKey:s.keys[s.current.plan],previous:s.latest});
    const record={current:s.current,history:s.history,packet:{envelope:snapshot,signature:packet.signature},schedulePacket:s.schedulePacket??null};
    await atomic(s.stateFile,record);
    s.packet=record.packet;s.latest=snapshot;broadcast(s);
    acknowledge(snapshot);
   }catch(e){traffic.rejected++;send(/rollback|conflict/.test(e.message)?409:403,{error:'gateway_ingest_rejected'});}
   finally{s.busy=false;}
  });
  server.maxConnections=2000;server.requestTimeout=10000;server.headersTimeout=5000;
  heartbeat=setInterval(()=>{for(const s of stations.values()){
    broadcast(s);
    if(s.nexo?.proofDirectory&&!s.handoff)s.handoff=handoff(s).catch(e=>{
      if(e.code!=="ENOENT")console.warn("NEXO_SIGNED_HANDOFF_REJECTED");
    }).finally(()=>{s.handoff=null;});
  }},15000);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  await new Promise(resolve=>{
    let stopping=false;
    const stop=()=>{if(stopping)return;stopping=true;process.stdin.pause();for(const s of stations.values())for(const res of s.clients)res.end();server.close(resolve);};
    if(env.NEXO_BACKUP_SCM==="true"){
      process.stdin.once("end",stop);process.stdin.on("data",b=>{if(b.toString().trim()==="STOP")stop();});
      process.stdout.write("NEXO_READY\n");
    }
    process.once('SIGTERM',stop);process.once('SIGINT',stop);
  });
 }finally{clearInterval(heartbeat);if(server?.listening)await new Promise(resolve=>server.close(resolve));await Promise.all([...stations.values()].map(async s=>{await s.handoff;await s.backup?.close();}));await lock.close();await unlink(lockPath);}
}
main(process.env).catch(e=>{console.error(/^[a-z_]+$/.test(e.message)?e.message:'authority_gateway_failed');process.exitCode=1;});
