const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {stateOf,sessionEnv,createActivation}=require("./station-activation.cjs");
const {createLocalProgramApi}=require("./local-program-api.cjs");
const make=()=>fs.mkdtempSync(path.join(os.tmpdir(),"station-activation-"));
test("existing profiles, partial installation and recovery stay distinct",()=>{
 const root=make(),database=make(),media=make(),dir=path.join(database,"managed-postgres");
 assert.equal(stateOf(root).state,"new");
 fs.writeFileSync(path.join(root,"activation-path.json"),JSON.stringify({database,media}));
 fs.mkdirSync(path.join(dir,"data"),{recursive:true});
 assert.equal(stateOf(root).state,"partial");
 fs.writeFileSync(path.join(dir,"data","PG_VERSION"),"17");
 for(const file of ["setup-admin.bin","setup-runtime.bin"])fs.writeFileSync(path.join(dir,file),"pending");
 assert.equal(stateOf(root).state,"resume");
 fs.writeFileSync(path.join(root,"database-credential.bin"),"sealed");
 assert.equal(stateOf(root).state,"prepared");
 fs.mkdirSync(path.join(root,"managed-postgres"));
 assert.equal(stateOf(root).state,"partial");
});
test("active primary uses loopback and the local tenant",()=>{
 const tenant=crypto.randomUUID(),env=sessionEnv({tenant,owner:crypto.randomUUID(),deviceKey:crypto.randomBytes(32).toString("base64url")});
 const api=createLocalProgramApi(env);
 assert.equal(api.owner,tenant);assert.equal(api.localWriterAllowed,true);
 assert.equal(env.HOUSEMIX_MUSIC_API_URL,"http://127.0.0.1:8787");
});
test("other owner may not inspect paths, select a directory or start setup",async()=>{
 const root=make(),owner=crypto.randomUUID(),foreign=crypto.randomUUID();
 fs.writeFileSync(path.join(root,"activation-path.json"),JSON.stringify({database:root,media:root,owner:foreign}));
 const service=createActivation({root,runtime:root,app:{getPath:()=>root},paired:()=>false,ready:()=>false});
 assert.equal((await service.status(owner)).database,"");
 await service.handle(null,"prepare",{owner});
 assert.equal((await service.status(owner)).progress.reason,"existing");
 assert.equal(stateOf(root).state,"new");
});
test("activate is refused for an account outside the allow list, using the e-mail confirmed by the cloud",async()=>{
 const root=make(),runtime=make(),tools=path.join(runtime,"tools"),owner=crypto.randomUUID();
 fs.mkdirSync(tools);
 fs.writeFileSync(path.join(tools,"cloud.json"),"{}");
 fs.writeFileSync(path.join(tools,"activation-cloud.cjs"),
  "exports.cloudReader=()=>({identify:async()=>({station:'s',name:'Rádio',email:process.env.HMD_TEST_EMAIL})});");
 const dialog={showMessageBox:async()=>{throw Error("dialog must not open before the lock")}};
 const {createAllowList}=require("./plan-a-activation-lock.cjs");
 const allowed=createAllowList([crypto.createHash("sha256").update("titular@example.invalid").digest("hex")]);
 // The mechanism stays ready for a reviewed release: here the final switch is released for the test only.
 const service=createActivation({root,runtime,app:{getPath:()=>root},dialog,paired:()=>false,ready:()=>false,allowed,switchReleased:()=>true});
 delete require.cache[path.join(tools,"activation-cloud.cjs")];
 process.env.HMD_TEST_EMAIL="outra@example.invalid";
 await service.handle(null,"activate",{owner,token:"t"});
 assert.equal((await service.status(owner)).progress.reason,"locked");
 assert.equal((await service.status(owner,"outra@example.invalid")).switchAllowed,false);
 assert.equal((await service.status(owner,"outra@example.invalid")).activationAllowed,true,"copying is open to every station");
 process.env.HMD_TEST_EMAIL="titular@example.invalid";
 await service.handle(null,"activate",{owner,token:"t"});
 // Allowed account passes the lock and stops at the next check: the import was not verified.
 assert.equal((await service.status(owner)).progress.reason,"review");
 assert.equal((await service.status(owner,"titular@example.invalid")).switchAllowed,true);
 assert.equal((await service.status(owner)).busy,false);
 delete process.env.HMD_TEST_EMAIL;
});
test("a worker that stops reporting is ended, so the activation does not stay busy",async()=>{
 const {executeWorker}=require("./station-activation.cjs");
 const started=Date.now();
 // A silent worker is a stopped step ("worker"), not "the database did not answer".
 await assert.rejects(executeWorker(process.execPath,{},()=>{},300,["-e","setTimeout(()=>{},60000)"]),e=>e.message==="worker"&&e.diagnostics.some(l=>/silent/.test(l)));
 assert.ok(Date.now()-started<10000);
});
test("cancel ends the worker tree and reports a cancelled operation",async()=>{
 const {executeWorker}=require("./station-activation.cjs");
 const controller=new AbortController();
 const running=executeWorker(process.execPath,{},()=>{},60000,["-e","setTimeout(()=>{},60000)"],controller.signal);
 setTimeout(()=>controller.abort(),200);
 await assert.rejects(running,/cancelled/);
});
test("new installations suggest the disk with most free space and keep the user's choice",{skip:process.platform!=="win32"&&"Windows drive paths"},async()=>{
 const root=make(),owner=crypto.randomUUID(),disk=fs.mkdtempSync(path.join(os.tmpdir(),"hmd-disk-"));
 const disks=async()=>[{drive:"C:",free:10e9,size:2e11},{drive:"Z:",free:9e11,size:1e12}];
 const service=createActivation({root,runtime:root,app:{getPath:()=>root},paired:()=>false,ready:()=>false,disks,systemRoot:"C:\\Windows"});
 const first=await service.status(owner);
 assert.equal(first.database,"Z:\\HouseMix\\HouseMix-Dados");
 assert.equal(first.media,"Z:\\HouseMix\\HouseMix-Midias");
 assert.equal(first.suggested,true);
 assert.equal(first.disks.length,2);
 assert.equal(first.canMove,false,"nothing to move before the database exists");
 const dialog={showOpenDialog:async()=>({canceled:false,filePaths:[fs.realpathSync.native(disk)]})};
 const chosen=createActivation({root,runtime:root,app:{getPath:()=>root},dialog,paired:()=>false,ready:()=>false,disks,systemRoot:"C:\\Windows"});
 await chosen.status(owner);
 await chosen.handle(null,"database",{owner});
 const after=await chosen.status(owner);
 assert.equal(after.database,path.join(fs.realpathSync.native(disk),"HouseMix-Dados"));
 assert.equal(after.suggested,false);
});
test("move is offered only while Plan A is not active and runs through the wizard",{skip:process.platform!=="win32"&&"Windows drive paths"},async()=>{
 const root=make(),owner=crypto.randomUUID(),data=path.join(root,"managed-postgres","data"),target=fs.mkdtempSync(path.join(os.tmpdir(),"hmd-target-"));
 fs.mkdirSync(data,{recursive:true});fs.writeFileSync(path.join(data,"PG_VERSION"),"17");
 fs.writeFileSync(path.join(root,"database-credential.bin"),"sealed");
 fs.writeFileSync(path.join(root,"activation-path.json"),JSON.stringify({owner,database:root,media:path.join(root,"media"),deviceId:"d"}));
 const identity=require("./device-identity.cjs");
 const device=identity.getDesktopDeviceIdentity(root);
 fs.writeFileSync(path.join(root,"activation-path.json"),JSON.stringify({owner,database:root,media:path.join(root,"media"),deviceId:device.deviceId}));
 const realFetch=global.fetch;
 global.fetch=async()=>new Response(JSON.stringify({ok:true,service:"housemix-local-api"}),{headers:{"X-HouseMix-Local-Process":"1"}});
 try{
  const dialog={showOpenDialog:async()=>({canceled:false,filePaths:[fs.realpathSync.native(target)]}),showMessageBox:async()=>({response:1})};
  const worker=async(_exe,input)=>({counts:{programs:1}});
  const service=createActivation({root,runtime:root,app:{getPath:()=>root},dialog,paired:()=>false,ready:()=>true,start:async()=>{},stop:async()=>{},
   worker,disks:async()=>[],free:()=>1e12});
  assert.equal((await service.status(owner)).canMove,true);
  await service.handle(null,"move",{owner});
  const done=(await service.status(owner)).progress;
  assert.equal(done.phase,"moved",JSON.stringify(done));
  assert.equal(done.database,path.join(fs.realpathSync.native(target),"HouseMix-Dados"));
  assert.ok(done.finishedAt>=done.startedAt);
  assert.equal(stateOf(root).state,"prepared");
  assert.equal(stateOf(root).database,done.database);
  fs.writeFileSync(path.join(root,"plan-a.bin"),"x");
  assert.equal((await service.status(owner)).canMove,false,"never while Plan A is active");
 }finally{global.fetch=realFetch}
});
function cloudTools(runtime){
 const tools=path.join(runtime,"tools");fs.mkdirSync(tools,{recursive:true});
 fs.writeFileSync(path.join(tools,"cloud.json"),"{}");
 fs.writeFileSync(path.join(tools,"activation-cloud.cjs"),"exports.cloudReader=()=>({identify:async()=>({station:'s',name:'Rádio Teste',email:'titular@example.invalid'})});");
 delete require.cache[path.join(tools,"activation-cloud.cjs")];
}
function encryption(){return {isEncryptionAvailable:()=>true,encryptString:t=>Buffer.from(t),decryptString:b=>Buffer.from(b).toString()}}
test("Começar: one confirmation, then prepare, start the server, copy and verify by itself",{skip:process.platform!=="win32"&&"Windows paths"},async()=>{
 const root=make(),runtime=make(),owner=crypto.randomUUID();
 cloudTools(runtime);
 const realFetch=global.fetch;
 global.fetch=async()=>new Response(JSON.stringify({ok:true,service:"housemix-local-api"}),{headers:{"X-HouseMix-Local-Process":"1"}});
 const dialogs=[],workerInputs=[],order=[];
 let isReady=false;
 try{
  const service=createActivation({root,runtime,app:{getPath:()=>root},safeStorage:encryption(),paired:()=>false,
   dialog:{showMessageBox:async(_w,box)=>{dialogs.push(box.detail);return {response:1}}},
   ready:()=>isReady,start:async()=>{order.push("start");isReady=true},disks:async()=>[],free:()=>1e12,
   provision:async args=>{order.push("provision:"+args[0]);
    const db=path.join(root,"managed-postgres","data");fs.mkdirSync(db,{recursive:true});fs.writeFileSync(path.join(db,"PG_VERSION"),"17");
    fs.writeFileSync(path.join(root,"database-credential.bin"),"sealed")},
   worker:async(_exe,input,onProgress)=>{workerInputs.push(input);order.push("worker:"+input.action);
    if(input.action==="password")return {exists:false};
    onProgress({phase:"source",step:1,steps:2});onProgress({phase:"verify",done:1,total:1});return {rows:10,files:1,fingerprint:"f"}}});
  await service.handle(null,"start",{owner,token:"t",password:"senha-de-laboratorio"});
  const done=(await service.status(owner)).progress;
  assert.equal(done.phase,"verified",JSON.stringify(done));
  assert.equal(done.operation,"start");
  assert.equal(dialogs.length,1,"a single confirmation for the whole chain");
  assert.match(dialogs[0],/nada é apagado na nuvem/);
  assert.deepEqual(order,["provision:--managed","start","worker:password","worker:import"]);
  assert.equal(workerInputs[1].password,"senha-de-laboratorio");
  assert.equal(stateOf(root).state,"prepared");
  assert.equal(fs.existsSync(path.join(root,"plan-a.bin")),false,"copying never switches the station");
 }finally{global.fetch=realFetch}
});
// A database that is already created (credential + cluster), with the server answering.
function preparedStation(accounts){
 const root=make(),runtime=make(),owner=crypto.randomUUID();
 cloudTools(runtime);
 const db=path.join(root,"managed-postgres","data");fs.mkdirSync(db,{recursive:true});fs.writeFileSync(path.join(db,"PG_VERSION"),"17");
 fs.writeFileSync(path.join(root,"database-credential.bin"),"sealed");
 const calls=[],userData=make();
 const service=createActivation({root,runtime,app:{getPath:()=>userData},safeStorage:encryption(),paired:()=>false,
  dialog:{showMessageBox:async()=>({response:1})},ready:()=>true,start:async()=>{},disks:async()=>[],free:()=>1e12,
  worker:async(_exe,input)=>{calls.push(input.action);
   if(input.action==="password"){const stored=accounts[owner];return stored===undefined?{exists:false}:input.password===undefined?{exists:true}:{exists:true,matches:input.password===stored}}
   accounts[owner]??=input.password;return {rows:10,files:1,fingerprint:"f"}}});
 return {root,owner,service,calls};
}
async function withHealthyServer(run){
 const realFetch=global.fetch;
 global.fetch=async()=>new Response(JSON.stringify({ok:true,service:"housemix-local-api"}),{headers:{"X-HouseMix-Local-Process":"1"}});
 try{await run()}finally{global.fetch=realFetch}
}
test("banco pronto sem senha: a tela pede para criar a senha, e a primeira cópia a cria",{skip:process.platform!=="win32"&&"Windows paths"},async()=>{
 await withHealthyServer(async()=>{
  const accounts={},{owner,service,calls}=preparedStation(accounts);
  assert.equal((await service.status(owner)).password,false,"no local password yet: create it (two fields)");
  await service.handle(null,"start",{owner,token:"t",password:"senha-nova-local"});
  assert.equal((await service.status(owner)).progress.phase,"verified");
  assert.deepEqual(calls,["password","password","import"]);
  assert.equal(accounts[owner],"senha-nova-local");
  assert.equal((await service.status(owner)).password,true,"from now on it is typed once");
 });
});
test("senha certa: confere antes de copiar e segue",{skip:process.platform!=="win32"&&"Windows paths"},async()=>{
 await withHealthyServer(async()=>{
  const accounts={},{owner,service,calls}=preparedStation(accounts);
  accounts[owner]="senha-certa-local";
  assert.equal((await service.status(owner)).password,true);
  await service.handle(null,"start",{owner,token:"t",password:"senha-certa-local"});
  assert.equal((await service.status(owner)).progress.phase,"verified");
  assert.deepEqual(calls,["password","password","import"]);
 });
});
test("senha errada: para antes de copiar e não muda nada",{skip:process.platform!=="win32"&&"Windows paths"},async()=>{
 await withHealthyServer(async()=>{
  const accounts={},{root,owner,service,calls}=preparedStation(accounts);
  accounts[owner]="senha-certa-local";
  const before=fs.readdirSync(root).sort();
  await service.handle(null,"start",{owner,token:"t",password:"senha-errada-xx"});
  const p=(await service.status(owner)).progress;
  assert.equal(p.phase,"failed");assert.equal(p.reason,"password");
  assert.deepEqual(calls,["password"],"only the check: nothing is imported");
  assert.deepEqual(fs.readdirSync(root).sort(),before,"no file is created");
  assert.equal(accounts[owner],"senha-certa-local");
 });
});
test("Começar without the password or refused in the confirmation changes nothing",async()=>{
 const root=make(),runtime=make(),owner=crypto.randomUUID();
 cloudTools(runtime);
 let provisioned=false;
 const service=createActivation({root,runtime,app:{getPath:()=>root},safeStorage:encryption(),paired:()=>false,ready:()=>false,disks:async()=>[],
   dialog:{showMessageBox:async()=>({response:0})},provision:async()=>{provisioned=true}});
 await service.handle(null,"start",{owner,token:"t",password:"senha-de-laboratorio"});
 assert.equal(provisioned,false);
 assert.equal(fs.existsSync(path.join(root,"activation-path.json")),false);
});
test("disk cards never offer cloud drives or full disks; a click picks the default folders",{skip:process.platform!=="win32"&&"Windows paths"},async()=>{
 const root=make(),owner=crypto.randomUUID();
 const disks=async()=>[{drive:"C:",free:60e9,size:2e11,label:"Sistema",fileSystem:"NTFS"},{drive:"F:",free:1e9,size:5e11,label:"Cheio",fileSystem:"NTFS"},
  {drive:"G:",free:9e11,size:1e12,label:"Google Drive",fileSystem:"FAT32"},{drive:"Y:",free:4e11,size:1e12,label:"Dados",fileSystem:"NTFS"}];
 const service=createActivation({root,runtime:root,app:{getPath:()=>root},paired:()=>false,ready:()=>false,disks,systemRoot:"C:\\Windows"});
 const first=await service.status(owner);
 assert.deepEqual(first.disks.map(d=>d.drive),["C:","Y:"]);
 assert.equal(first.recommended,"Y:");
 assert.equal(first.chosenDrive,"Y:");
 await assert.rejects(service.handle(null,"choose",{owner,drive:"G:"}),/space/);
 await assert.rejects(service.handle(null,"choose",{owner,drive:"F:"}),/space/);
 await service.handle(null,"choose",{owner,drive:"C:"});
 const onSystem=await service.status(owner);
 assert.equal(onSystem.chosenDrive,"C:");
 assert.equal(onSystem.database,root);
 await service.handle(null,"choose",{owner,drive:"Y:"});
 assert.equal((await service.status(owner)).database,"Y:\\HouseMix\\HouseMix-Dados");
 assert.equal((await service.status(owner)).progress,undefined,"a refused choice is not shown as a failed copy");
});
test("Escolher outra pasta refuses Google Drive and OneDrive folders",{skip:process.platform!=="win32"&&"Windows paths"},async()=>{
 const root=make(),owner=crypto.randomUUID(),cloud=path.join(make(),"Meu Drive");
 fs.mkdirSync(cloud);
 const dialog={showOpenDialog:async()=>({canceled:false,filePaths:[fs.realpathSync.native(cloud)]})};
 const service=createActivation({root,runtime:root,app:{getPath:()=>root},dialog,paired:()=>false,ready:()=>false,disks:async()=>[],free:()=>1e12});
 await assert.rejects(service.handle(null,"database",{owner}),/path/);
 assert.equal(fs.existsSync(path.join(cloud,"HouseMix-Dados")),false);
});
test("a scheduled change is only a reminder: stored, read back and cancelled",async()=>{
 const root=make(),owner=crypto.randomUUID();
 let clock=1_000_000;
 fs.writeFileSync(path.join(root,"activation-path.json"),JSON.stringify({owner,database:root,media:root}));
 const service=createActivation({root,runtime:root,app:{getPath:()=>root},paired:()=>false,ready:()=>false,disks:async()=>[],now:()=>clock,switchReleased:()=>true});
 await assert.rejects(service.handle(null,"schedule",{owner,at:clock-1}),/schedule/);
 await assert.rejects(service.handle(null,"schedule",{owner:crypto.randomUUID(),at:clock+3600e3}),/identity/);
 await service.handle(null,"schedule",{owner,at:clock+3600e3});
 assert.equal((await service.status(owner)).schedule.at,clock+3600e3);
 assert.equal(fs.existsSync(path.join(root,"plan-a.bin")),false);
 await service.handle(null,"unschedule",{owner});
 assert.equal((await service.status(owner)).schedule,null);
});
test("1.0.116: copying is open to every station, the final switch is locked for all (schedule and activate refused)",async()=>{
 const root=make(),owner=crypto.randomUUID();
 const clock=1_000_000;
 fs.writeFileSync(path.join(root,"activation-path.json"),JSON.stringify({owner,database:root,media:root}));
 const service=createActivation({root,runtime:root,app:{getPath:()=>root},paired:()=>false,ready:()=>false,disks:async()=>[],now:()=>clock});
 for(const email of ["titular@example.invalid","outra@example.invalid",undefined]){
  const s=await service.status(owner,email);
  assert.equal(s.activationAllowed,true);
  assert.equal(s.switchAllowed,false);
 }
 await assert.rejects(service.handle(null,"schedule",{owner,at:clock+3600e3}),/locked/);
 assert.equal(fs.existsSync(path.join(root,"plan-a-schedule.json")),false);
 assert.equal(fs.existsSync(path.join(root,"plan-a.bin")),false,"nothing switches");
 await service.handle(null,"unschedule",{owner});
});
test("the worker's stderr reaches the error (for the log), without passwords, tokens, keys or e-mails",async()=>{
 const {executeWorker}=require("./station-activation.cjs");
 const script="process.stderr.write('HOUSEMIX_WORKER_CAUSE:PostgresError:28P01:password=segredo-xyz token=abc123 user titular@example.invalid\\n');"+
  "process.stdout.write(JSON.stringify({error:'database'})+'\\n');process.exitCode=1";
 const error=await executeWorker(process.execPath,{},()=>{},10000,["-e",script]).catch(e=>e);
 assert.equal(error.message,"database");
 assert.equal(error.exitCode,1);
 const text=error.diagnostics.join("\n");
 assert.match(text,/HOUSEMIX_WORKER_CAUSE:PostgresError:28P01/);
 for(const secret of ["segredo-xyz","abc123","titular@example.invalid"])assert.ok(!text.includes(secret),secret);
});
test("a launch failure reported by the Provisioner keeps its meaning: no local database is 'database', not 'runtime'",async()=>{
 const {executeWorker}=require("./station-activation.cjs");
 const script="process.stderr.write('HOUSEMIX_WORKER_FAILURE:database_not_provisioned\\n');process.exitCode=2";
 const error=await executeWorker(process.execPath,{},()=>{},10000,["-e",script]).catch(e=>e);
 assert.equal(error.message,"database");
 assert.equal(error.exitCode,2);
});
test("input arrives whole and UTF-8 output (with or without BOM) is read back",async()=>{
 const {executeWorker}=require("./station-activation.cjs");
 const script="let t='';process.stdin.setEncoding('utf8').on('data',c=>t+=c).on('end',()=>{const i=JSON.parse(t);"+
  "process.stdout.write('\\uFEFF'+JSON.stringify({progress:{phase:'source'}})+'\\n'+JSON.stringify({result:{echo:i.name}})+'\\n')})";
 const seen=[];
 const result=await executeWorker(process.execPath,{name:"Rádio Ação ♪"},p=>seen.push(p),10000,["-e",script]);
 assert.deepEqual(result,{echo:"Rádio Ação ♪"});
 assert.deepEqual(seen,[{phase:"source"}]);
});
test("a worker that cannot be started is reported as 'worker'",async()=>{
 const {executeWorker}=require("./station-activation.cjs");
 await assert.rejects(executeWorker(path.join(os.tmpdir(),"nao-existe-"+crypto.randomUUID()+".exe"),{},()=>{},10000),/worker/);
});
