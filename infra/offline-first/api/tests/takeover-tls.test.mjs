import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {createServer} from "node:https";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pinnedJsonRequest,watchSuccessor,createPeerMonitor} from "../station-takeover.mjs";

const fixture=name=>{
  const dir=mkdtempSync(join(tmpdir(),"housemix-takeover-"+name+"-"));
  execFileSync(process.env.HOUSEMIX_TEST_OPENSSL||"openssl",["req","-x509","-newkey","rsa:2048","-nodes",
    "-keyout",join(dir,"key.pem"),"-out",join(dir,"cert.pem"),"-days","1","-subj","/CN=standby",
    "-addext","subjectAltName=IP:127.0.0.1"],{stdio:"ignore"});
  return {dir,cert:readFileSync(join(dir,"cert.pem"),"utf8"),key:readFileSync(join(dir,"key.pem"),"utf8")};
};
const right=fixture("right"),wrong=fixture("wrong");
let served=0,up=true;
const server=createServer({cert:right.cert,key:right.key},(req,res)=>{
  served++;
  if(req.url==="/health"){res.writeHead(up?200:503);return res.end("{}")}
  res.writeHead(200,{"content-type":"application/json"});
  res.end(JSON.stringify({plan:"B",epoch:"2",takeover:{takeover:true,proof:{transfer:{to:"B"}}}}));
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const url=new URL(`https://127.0.0.1:${server.address().port}/`);
try{
  const ok=await pinnedJsonRequest(right.cert)(new URL("/v1/authority/state",url));
  assert.equal(ok.status,200);assert.equal(ok.json.epoch,"2");
  await assert.rejects(pinnedJsonRequest(wrong.cert)(new URL("/health",url)));
  console.log("PASS LAN request is pinned to the configured certificate");

  const accepted=[];
  const stop=watchSuccessor({fetchJson:pinnedJsonRequest(right.cert),url,accept:async r=>accepted.push(r),intervalMs:60_000});
  await new Promise(r=>setTimeout(r,500));
  stop();
  assert.equal(accepted.length,1);assert.equal(accepted[0].takeover,true);
  // An unreachable successor changes nothing on the former writer.
  const none=[];
  const stopNone=watchSuccessor({fetchJson:async()=>{throw Error("ECONNREFUSED")},url,accept:async r=>none.push(r),intervalMs:60_000});
  await new Promise(r=>setTimeout(r,100));stopNone();
  assert.equal(none.length,0);
  console.log("PASS former writer learns the successor proof and ignores an unreachable successor");

  let clock=0;
  const probe=pinnedJsonRequest(right.cert);
  const monitor=createPeerMonitor({probe:async()=>(await probe(new URL("/health",url))).status===200,now:()=>clock});
  await monitor.tick();assert.equal(monitor.downSince,null);
  up=false;clock=1000;await monitor.tick();assert.equal(monitor.downSince,1000);
  clock=5000;await monitor.tick();assert.equal(monitor.downSince,1000);
  up=true;await monitor.tick();assert.equal(monitor.downSince,null);
  console.log("PASS peer monitor measures continuous absence and resets on recovery");
}finally{
  server.close();
  rmSync(right.dir,{recursive:true,force:true});rmSync(wrong.dir,{recursive:true,force:true});
}
