import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,writeFile,mkdir,readFile,copyFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import {generateKeyPairSync,randomUUID,randomBytes,sign} from "node:crypto";
import {request} from "node:https";
import {fileURLToPath} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import {spawnGatewayFixture,stopGatewayFixture} from "./gateway-process-fixture.mjs";
import {signAuthority} from "../authority-control.mjs";
import {capturePoint} from "../nexo-stream.mjs";
import {evidencePublisher} from "../nexo-evidence.mjs";
import {EventEmitter} from "node:events";

test("Nexo Backup TLS, policy persistence, tenant isolation, serving guard and replay",{timeout:120000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),"nexo-backup-"));
 const cert=join(dir,"cert.pem"),key=join(dir,"key.pem"),admin=join(dir,"admin.pem");
 execFileSync(process.env.HOUSEMIX_TEST_OPENSSL||"openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1",
   "-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.1,IP:127.0.0.2","-keyout",key,"-out",cert],{stdio:"ignore"});
 const ca=await readFile(cert),token=randomBytes(40).toString("base64url");
 await writeFile(admin,generateKeyPairSync("ed25519").privateKey.export({type:"pkcs8",format:"pem"}));
 const privateKeys={},config=[];
 for(const slug of ["first","second"]){
   const keys={};
   for(const plan of ["A","B","C"]){
     const pair=generateKeyPairSync("ed25519");
     privateKeys[slug+plan]=pair.privateKey;
     keys[plan]=join(dir,slug+plan+".pem");
     await writeFile(keys[plan],pair.publicKey.export({type:"spki",format:"pem"}));
   }
   const source=join(dir,slug),keyFile=join(dir,slug+".key");
   await mkdir(source);await writeFile(keyFile,randomBytes(32).toString("hex"));
   config.push({slug,keys,tenantId:randomUUID(),ownerId:randomUUID(),nexo:{storage:{volume:dir},source,keyFile,proofDirectory:dir}});
 }
 const settings=join(dir,"stations.json");
 const [first,second]=config;
 const signing=join(dir,"evidence.key");
 await writeFile(signing,privateKeys.firstA.export({type:"pkcs8",format:"pem"}));
 const identityFile=join(dir,"A.json");
 first.nexo.evidence={A:identityFile};first.nexo.identityFile=identityFile;
 const publisher=evidencePublisher(async()=>[{id:first.tenantId,slug:first.slug,source_owner_id:first.ownerId,
   plan:"A",epoch:"1",frozen:false,owners:["test@example.invalid"]}],
   {NEXO_BACKUP_SLUG:first.slug,NEXO_BACKUP_EVIDENCE_DIR:dir,HOUSEMIX_AUTHORITY_PLAN:"A",
    NEXO_BACKUP_SIGNING_KEY_FILE:signing,NEXO_BACKUP_STREAM_KEY_FILE:first.nexo.keyFile});
 await publisher.publish();
 assert.ok(!(await readFile(identityFile,"utf8")).includes("test@example.invalid"));
 await writeFile(settings,JSON.stringify([{keys:first.keys,nexo:first.nexo},second]));
 const port=Number(process.env.HOUSEMIX_API_TEST_PORT||8080);
 const env={...process.env,HOUSEMIX_AUTHORITY_PORT:String(port),HOUSEMIX_AUTHORITY_GATEWAY_APPROVED:"true",
   HOUSEMIX_AUTHORITY_INITIAL_A_APPROVED:"true",HOUSEMIX_AUTHORITY_STATE_DIR:dir,HOUSEMIX_AUTHORITY_ADMIN_TOKEN:token,
   HOUSEMIX_AUTHORITY_ADMIN_PRIVATE_KEY_FILE:admin,HOUSEMIX_AUTHORITY_STATIONS_FILE:settings,NEXO_BACKUP_CERT:cert,NEXO_BACKUP_KEY:key};
 let child;
 const call=(body,path="/v1/admin/nexo-backup",auth=true)=>new Promise((resolve,reject)=>{
   const req=request({hostname:process.env.HOUSEMIX_TEST_ISOLATED_LOOPBACK==="true"?"127.0.0.2":"127.0.0.1",port,ca,path,method:body?"POST":"GET",agent:false,
     headers:auth?{authorization:"Bearer "+token}:{}},res=>{
     let data="";res.on("data",chunk=>data+=chunk);res.on("end",()=>resolve({status:res.statusCode,...JSON.parse(data)}));
   });
   req.on("error",reject);req.end(body&&JSON.stringify(body));
 });
 async function start(){
   const stage=process.env.HOUSEMIX_TEST_R4_STAGE;
   if(stage&&!/^[a-f0-9]{32}$/.test(stage))throw Error("invalid laboratory stage");
   child=spawnGatewayFixture(stage?join(process.cwd(),"tmp","housemix-bloco2-"+stage,"nexo-backup.mjs"):
     fileURLToPath(new URL("../scripts/run-authority-gateway.mjs",import.meta.url)),env);
   for(let i=0;i<100;i++){try{if((await call()).version===1)return;}catch{}await sleep(100);}
   throw Error("gateway not ready");
 }
 const cmd=(action,revision,data={})=>call({slug:"first",plan:"B",action,revision,...data});
 // Use real encrypted chunks for the transport fixture. PostgreSQL capture
 // is covered separately in station-database-backup.test.mjs.
 const {tenantId,slug,nexo}=config[0];
 const media=join(dir,"media");
 await mkdir(join(media,slug),{recursive:true});
 const db={begin:async(_,fn)=>fn(parts=>parts[0].includes("FROM tenants")?[{id:tenantId,slug}]:
   parts[0].includes("FROM housemix_local_authority")?[{plan:"A",epoch:"1",frozen:false}]:[])};
 const capture=async version=>{
   await writeFile(join(media,slug,"test.xml"),"<fixture>"+version+"</fixture>");
   return capturePoint({db,root:nexo.source,tenant:tenantId,slug,media,key:Buffer.from(await readFile(nexo.keyFile,"utf8"),"hex")});
 };
 const waitForCursor=async expected=>{
   for(let n=0;n<80;n++){
     const state=(await call()).stations[0].B;
     if(state.cursor===expected&&!state.running)return state;
     await sleep(100);
   }
   throw Error("cursor not reached");
 };
 try{
   await start();
   const path="/v1/admin/nexo-backup/discover",lookup={email:" Test@EXAMPLE.invalid "};
   assert.equal((await call(lookup,path,false)).status,401);
   assert.equal((await call({email:"other@example.invalid"},path)).status,404);
   const discovered=await call(lookup,path);
   assert.equal(discovered.stations.length,1);
   assert.equal(discovered.stations[0].tenantId,first.tenantId);
   assert.equal(discovered.stations[0].serving.state,"unknown");
   const response=new EventEmitter();response.statusCode=200;
   publisher.observe({device:{tenant_id:first.tenantId,device_role:"workstation"},operatorVerified:true,path:"/v1/programs"},response);
   response.emit("finish");
   await publisher.publish();
   for(let i=0;i<40;i++){if((await call()).stations[0].serving.state==="observed")break;await sleep(200);}
   assert.equal((await call()).stations[0].serving.plan,"A");
   assert.equal((await call(null,undefined,false)).status,401);
   assert.equal((await cmd("disable",0,{plan:"A"})).error,"immutable_plan");
   assert.equal((await cmd("enable",0)).status,409);
   assert.equal((await cmd("configure",0,{storageId:"volume",folder:"../bad",budget:1e8})).status,409);
   const {payload}=await cmd("challenge",0);
   const signature=sign(null,Buffer.from(payload),privateKeys.firstB).toString("base64url");
   assert.equal((await cmd("pair",0,{signature})).revision,1);
   assert.equal((await cmd("pair",1,{signature})).status,409);
   assert.equal((await cmd("configure",1,{storageId:"volume",folder:"reserve",budget:1e8})).revision,2);
   const transfer={tenantId:config[0].tenantId,from:"A",to:"B",epoch:"1",digest:"a".repeat(64)};
   const proofs={slug:"first",freeze:signAuthority("frozen",transfer,privateKeys.firstA),ready:signAuthority("ready",transfer,privateKeys.firstB)};
   assert.equal((await call(proofs,"/v1/admin/transfer")).error,"reserve_not_eligible");
   await capture(1);
   assert.equal((await cmd("enable",2)).B.enabled,true);
   const progress=await waitForCursor(1);
   assert.equal(progress.progress.kind,"initial");
   assert.equal(progress.progress.percent,100);
   assert.equal(progress.progress.pendingFiles,0);
   assert.equal(progress.progress.transferredBytes,progress.writtenBytes);
   assert.equal(progress.progress.totalBytes,progress.writtenBytes);
   assert.ok(progress.progress.bytesPerSecond>0);
   assert.ok(progress.readBytes>0&&progress.writtenBytes===progress.readBytes);
   assert.equal((await cmd("disable",3)).B.enabled,false);
   await capture(2);await capture(3);
   const local=join(dir,"reserve",tenantId);
   assert.equal(JSON.parse(await readFile(join(local,"latest.json"))).record.cursor,1);
   assert.equal((await cmd("sync",4)).status,409);
   assert.equal((await cmd("enable",4)).revision,5);
   assert.ok((await waitForCursor(3)).writtenBytes>progress.writtenBytes);
   assert.equal((await call()).stations[0].B.progress.kind,"incremental");
   assert.equal(JSON.parse(await readFile(join(local,"point-2.json"))).record.cursor,2);
   assert.equal((await cmd("sync",5)).status,202);
   assert.equal((await call(proofs,"/v1/admin/transfer")).plan,"B");
   assert.equal((await call()).stations[0].serving.state,"conflict");
   assert.equal((await cmd("disable",5)).error,"reserve_serving");
   await stopGatewayFixture(child);
   if(process.env.HOUSEMIX_TEST_R4_STAGE && process.platform==="win32"){
     const folder=join(process.cwd(),"tmp","housemix-bloco2-"+process.env.HOUSEMIX_TEST_R4_STAGE);
     const exe=join(dir,"NexoBackupService.exe");
     await copyFile(join(folder,"pacote","NexoBackupService.exe"),exe);
     await copyFile(join(folder,"nexo-backup.mjs"),join(dir,"nexo-backup.mjs"));
     await copyFile(process.execPath,join(dir,"node.exe"));
     const cfg=Object.fromEntries(["HOUSEMIX_AUTHORITY_STATE_DIR","HOUSEMIX_AUTHORITY_STATIONS_FILE",
       "HOUSEMIX_AUTHORITY_ADMIN_PRIVATE_KEY_FILE","HOUSEMIX_AUTHORITY_ADMIN_TOKEN","HOUSEMIX_AUTHORITY_PORT",
       "NEXO_BACKUP_CERT","NEXO_BACKUP_KEY","HOUSEMIX_AUTHORITY_GATEWAY_APPROVED"].map(k=>[k,env[k]]));
     await writeFile(join(dir,"service.json"),JSON.stringify(cfg),{mode:0o600,flag:"wx"});
     for(const action of ["--check","--probe"])execFileSync(exe,[action],{windowsHide:true,timeout:65000,stdio:"pipe"});
     console.log("PASS: Windows host configuration, TLS startup and shutdown");
   }
   await start();
   const {stations}=await call();
   assert.equal(stations[0].writer,"B");assert.equal(stations[0].revision,5);
   assert.equal(stations[1].B.enabled,false);assert.equal(stations[0].C.enabled,false);
   assert.equal((await cmd("configure",5,{plan:"C",endpoint:"https://example.invalid",credentialRef:"future",timeoutMs:5000})).revision,6);
   const back={...transfer,from:"B",to:"A",epoch:"2"};
   await writeFile(join(dir,config[0].tenantId+".2.request.json"),JSON.stringify({slug:"first",
     freeze:signAuthority("frozen",back,privateKeys.firstB),ready:signAuthority("ready",back,privateKeys.firstA)}));
   for(let i=0;i<40;i++){if((await call()).stations[0].writer==="A")break;await sleep(500);}
   assert.equal((await call()).stations[0].epoch,"3");
   assert.equal((await cmd("disable",6)).B.enabled,false);
 }finally{await stopGatewayFixture(child);}
});
