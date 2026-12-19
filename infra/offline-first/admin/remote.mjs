import {createServer} from "node:https";
import {createHash} from "node:crypto";
import {lstat,readFile,realpath,readdir} from "node:fs/promises";
import {isAbsolute,join,relative} from "node:path";

export async function listenRemote(tls,stations,observe=()=>{}){
  const peers=new Map();
  for(const station of stations){
    if(!station.fingerprint256)continue;
    const fp=station.fingerprint256.replaceAll(":","").toLowerCase();
    if(!/^[0-9a-f]{64}$/.test(fp)||peers.has(fp)||!isAbsolute(station.directory)||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(station.tenant))throw Error("invalid_peer");
    peers.set(fp,station);
  }
  if(!peers.size||!tls.host)throw Error("missing_peers");
  const server=createServer({
    cert:await readFile(tls.cert),key:await readFile(tls.key),ca:await readFile(tls.ca),
    minVersion:"TLSv1.3",requestCert:true,rejectUnauthorized:true,handshakeTimeout:7000,
    headersTimeout:8000,requestTimeout:10000,maxHeaderSize:4096
  },async(req,res)=>{
    res.setHeader("Cache-Control","no-store");
    const fail=code=>{res.writeHead(code);res.end()};
    const peer=peers.get(req.socket.getPeerCertificate().fingerprint256?.replaceAll(":","").toLowerCase());
    const route=/^\/v1\/access\/next\/(0|[1-9][0-9]{0,14})\/([a-f0-9]{64})$/.exec(req.url);
    if(!req.socket.authorized||!peer||!route||req.method!=="GET"||req.headers["transfer-encoding"]||req.headers["content-length"])return fail(403);
    const {tenant,directory}=peer,n=Number(route[1]);
    try{
      const folder=join(directory,tenant);
      if(relative(await realpath(folder),folder)!=="")throw Error();
      async function read(i){
        const path=join(folder,i+".json"),stat=await lstat(path);
        if(!stat.isFile()||stat.size>16384)throw Error();
        const data=await readFile(path),packet=JSON.parse(data);
        if(packet.tenant!==tenant||packet.revision!==i||!packet.signature||!packet.body||Object.keys(packet).length!==7)throw Error();
        return data;
      }
      const digest=n?createHash("sha256").update(await read(n)).digest("hex"):"0".repeat(64);
      if(digest!==route[2])return fail(409);
      observe(tenant,{state:"reported",cursor:n,digest});
      let data;
      try{data=await read(n+1)}catch(e){
        if(e.code!=="ENOENT")throw e;
        if((await readdir(folder)).some(x=>/^\d+\.json$/.test(x)&&parseInt(x,10)>n))return fail(409);
        return fail(204);
      }
      if(JSON.parse(data).previous!==digest)return fail(409);
      res.writeHead(200,{"content-type":"application/json","content-length":data.length});res.end(data);
    }catch{fail(503)}
  });
  server.maxConnections=128;
  await new Promise((ok,bad)=>{server.once("error",bad);server.listen(8080,tls.host,ok)});
  return server;
}
