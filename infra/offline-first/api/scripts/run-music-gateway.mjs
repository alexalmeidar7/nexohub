import {createServer} from 'node:http';
import {createPublicKey,randomUUID} from 'node:crypto';
import {mkdir,readFile,open,rename,unlink,lstat} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {acceptPublicMusic,readPublicMusic} from '../gateway-music.mjs';

// Single tenant / process. Bind loopback behind a separately administered HTTPS
// reverse proxy with request limits. No PostgreSQL credentials or private key.
async function main(env){
  if(env.HOUSEMIX_GATEWAY_RECEIVER_APPROVED!=='true')throw Error('gateway_receiver_not_approved');
  const tenantId=env.HOUSEMIX_GATEWAY_TENANT_ID,epoch=env.HOUSEMIX_GATEWAY_EPOCH;
  const directory=env.HOUSEMIX_GATEWAY_STATE_DIR,port=Number(env.HOUSEMIX_GATEWAY_RECEIVER_PORT??'8788');
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenantId??'')||!/^[1-9]\d{0,18}$/.test(epoch??'')||
    !directory||!isAbsolute(directory)||!Number.isInteger(port)||port<1024||port>65535)throw Error('invalid_gateway_configuration');
  const keyInfo=await lstat(env.HOUSEMIX_GATEWAY_PUBLIC_KEY_FILE);
  if(!keyInfo.isFile()||keyInfo.size>16384)throw Error('invalid_gateway_key');
  const publicKey=createPublicKey(await readFile(env.HOUSEMIX_GATEWAY_PUBLIC_KEY_FILE));
  if(publicKey.asymmetricKeyType!=='ed25519')throw Error('invalid_gateway_key');
  await mkdir(directory,{recursive:true,mode:0o700});
  const file=join(directory,tenantId+'.'+epoch+'.json'),lockPath=file+'.lock';
  const lock=await open(lockPath,'wx',0o600);
  let latest=null,writing=false,server;
  try{
    try{
      const info=await lstat(file);if(!info.isFile()||info.size>65536)throw Error('invalid_gateway_state');
      const packet=JSON.parse(await readFile(file,'utf8'));
      // Reverify archived signature without extending freshness.
      latest=acceptPublicMusic(packet,{tenantId,epoch,publicKey,now:packet.envelope.issuedAt});
    }catch(e){if(e.code!=='ENOENT')throw e;}
    server=createServer(async(req,res)=>{
      const send=(code,data)=>{res.writeHead(code,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(data));};
      if(req.method==='GET'&&req.url==='/v1/public/music')return send(200,readPublicMusic(latest));
      if(req.method!=='POST'||req.url!=='/v1/ingest/music')return send(404,{error:'not_found'});
      if(writing)return send(429,{error:'gateway_busy'});
      writing=true;
      let temp;
      try{
        let size=0;const chunks=[];
        for await(const chunk of req){size+=chunk.length;if(size>65536){req.destroy();return;}chunks.push(chunk);}
        const packet=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const snapshot=acceptPublicMusic(packet,{tenantId,epoch,publicKey,previous:latest});
        temp=file+'.'+randomUUID()+'.tmp';
        const f=await open(temp,'wx',0o600);try{await f.writeFile(JSON.stringify({envelope:snapshot,signature:packet.signature}));await f.sync();}finally{await f.close();}
        await rename(temp,file);temp=null;latest=snapshot;
        send(200,{cursor:snapshot.cursor,epoch});
      }catch(error){if(!res.destroyed&&!res.headersSent)send(/rollback|conflict/.test(error.message)?409:/signature|expired/.test(error.message)?403:503,{error:'gateway_ingest_rejected'});}
      finally{if(temp)await unlink(temp).catch(()=>{});writing=false;}
    });
    server.maxConnections=64;server.requestTimeout=10000;server.headersTimeout=5000;
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
    await new Promise(resolve=>{
      const stop=()=>server.close(resolve);
      process.once('SIGTERM',stop);process.once('SIGINT',stop);
    });
  }finally{if(server?.listening)await new Promise(resolve=>server.close(resolve));await lock.close();await unlink(lockPath);}
}
main(process.env).catch(error=>{console.error(/^[a-z_]+$/.test(error.message)?error.message:'gateway_receiver_failed');process.exitCode=1;});
