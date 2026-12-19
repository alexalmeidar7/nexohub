"use strict";
const crypto=require("node:crypto"),net=require("node:net"),path=require("node:path");
async function offerBackupKeys(payload,dir){
  const nonce=crypto.randomBytes(32);
  const id=crypto.randomUUID();
  const endpoint=process.platform==="win32"?"\\\\.\\pipe\\housemix-"+id:path.join(dir,id+".sock");
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv("aes-256-gcm",nonce,iv);
  const body=Buffer.concat([iv,cipher.update(JSON.stringify(payload)),cipher.final(),cipher.getAuthTag()]);
  const proof=crypto.createHmac("sha256",nonce).update(endpoint).digest();
  const server=net.createServer(socket=>{
    let data=Buffer.alloc(0);
    socket.on("error",()=>{});
    socket.setTimeout(3000,()=>socket.destroy());
    socket.on("data",chunk=>{
      data=Buffer.concat([data,chunk]);
      if(data.length<32)return;
      if(!open||data.length!==32||!crypto.timingSafeEqual(proof,data))return socket.destroy();
      close();socket.end(body);
    });
  });
  let open=true,timer;
  function close(){
    if(!open)return;
    open=false;clearTimeout(timer);server.close();nonce.fill(0);
  }
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(endpoint,resolve);});
  timer=setTimeout(close,60000);timer.unref();server.unref();
  return {env:{HOUSEMIX_NEXO_PIPE:endpoint,HOUSEMIX_NEXO_NONCE:nonce.toString("hex")},close};
}
module.exports={offerBackupKeys};
