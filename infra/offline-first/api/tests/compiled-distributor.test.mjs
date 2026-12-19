import assert from "node:assert/strict";
import {X509Certificate,randomBytes,randomUUID} from "node:crypto";
import {spawn,execFileSync} from "node:child_process";
import {writeFile,mkdtemp,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import test from "node:test";
import {localAdmin} from "../access-vault.mjs";
import {nextAccess} from "../access-remote.mjs";
import {genesis} from "../central-access.mjs";

test("compiled remote distributor serves a station journal and reports committed cursor",{skip:!process.env.HOUSEMIX_TEST_WORKERS},async()=>{
 const directory=await mkdtemp(join(tmpdir(),"hm-distributor-"));
 const key=join(directory,"tls.key"),cert=join(directory,"tls.pem"),config=join(directory,"registry.json");
 execFileSync(process.env.HOUSEMIX_TEST_OPENSSL||"openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1",
  "-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.2","-keyout",key,"-out",cert],{stdio:"ignore"});
 const fp=new X509Certificate(await readFile(cert)).fingerprint256;
 const tenant=randomUUID(),tls={host:"127.0.0.2",ca:cert,cert,key};
 await writeFile(config,JSON.stringify({tls,stations:[{tenant,directory,fingerprint256:fp}]}),{flag:"wx"});
 const admin={directory,tenant,file:join(directory,"vault.enc"),account:"alex@nexobrasil.net",secret:randomBytes(32).toString("hex")};
 await localAdmin({...admin,action:"initialize"});
 const head=await localAdmin({...admin,action:"issue",revision:1,previous:genesis,change:{kind:"license",modules:["music"],until:null,enabled:true}});
 const proc=spawn(process.execPath,[join(process.env.HOUSEMIX_TEST_WORKERS,"distributor.mjs"),config],{windowsHide:true,stdio:["ignore","pipe","inherit"]});
 let log="";
 proc.stdout.on("data",chunk=>{log+=chunk});
 try{
  const remote={...tls,origin:"https://127.0.0.2:8080"};
  let packet;
  for(let n=0;n<60;n++){
    try{packet=await nextAccess(remote,{revision:0,digest:genesis});break}
    catch(e){if(e.code!=="ECONNREFUSED"||proc.exitCode!==null)throw e;await delay(100)}
  }
  assert.equal(packet.tenant,tenant);
  assert.equal(packet.revision,1);
  assert.equal(await nextAccess(remote,head),null);
  await assert.rejects(nextAccess(remote,{revision:1,digest:genesis}),/access_remote_rejected/);
  await delay(100);
  assert(log.includes(head.digest));
 }finally{if(proc.exitCode===null)proc.kill()}
});
