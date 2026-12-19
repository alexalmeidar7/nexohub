import {request} from "node:https";
import {readFile} from "node:fs/promises";
import {isAbsolute} from "node:path";

export function validateRemote(remote){
  const url=new URL(remote.origin);
  if(url.origin!==remote.origin||url.protocol!=="https:"||url.port!=="8080"||
    ![remote.ca,remote.cert,remote.key].every(p=>typeof p==="string"&&isAbsolute(p)&&!p.startsWith("\\\\")))
    throw Error("invalid_remote");
  return {origin:url.origin,ca:remote.ca,cert:remote.cert,key:remote.key};
}

// A request for the next revision also reports the last committed database cursor.
export async function nextAccess(remote,head){
  const {origin,ca,cert,key}=validateRemote(remote);
  const tls={ca:await readFile(ca),cert:await readFile(cert),key:await readFile(key)};
  return new Promise((resolve,reject)=>{
    const req=request(origin+"/v1/access/next/"+head.revision+"/"+head.digest,{
      ...tls,agent:false,method:"GET",rejectUnauthorized:true,minVersion:"TLSv1.3",
      signal:AbortSignal.timeout(12000)
    },async res=>{
      try{
        if(res.statusCode===204){res.resume();resolve(null);return}
        if(res.statusCode!==200)throw Error("access_remote_rejected");
        const chunks=[];let length=0;
        for await(const block of res){
          length+=block.length;
          if(length>16384)throw Error("access_remote_limit");
          chunks.push(block);
        }
        const data=Buffer.concat(chunks);
        const packet=JSON.parse(data);
        if(!Buffer.from(JSON.stringify(packet)).equals(data))throw Error("invalid_packet");
        resolve(packet);
      }catch(e){res.destroy();reject(e)}
    });
    req.on("error",reject);req.end();
  });
}
