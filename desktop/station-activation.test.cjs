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
 const service=createActivation({root,runtime,app:{getPath:()=>root},dialog,paired:()=>false,ready:()=>false,allowed});
 delete require.cache[path.join(tools,"activation-cloud.cjs")];
 process.env.HMD_TEST_EMAIL="outra@example.invalid";
 await service.handle(null,"activate",{owner,token:"t"});
 assert.equal((await service.status(owner)).progress.reason,"locked");
 assert.equal((await service.status(owner,"outra@example.invalid")).activationAllowed,false);
 process.env.HMD_TEST_EMAIL="titular@example.invalid";
 await service.handle(null,"activate",{owner,token:"t"});
 // Allowed account passes the lock and stops at the next check: the import was not verified.
 assert.equal((await service.status(owner)).progress.reason,"review");
 assert.equal((await service.status(owner,"titular@example.invalid")).activationAllowed,true);
 assert.equal((await service.status(owner)).busy,false);
 delete process.env.HMD_TEST_EMAIL;
});
test("a worker that stops reporting is ended, so the activation does not stay busy",async()=>{
 const {executeWorker}=require("./station-activation.cjs");
 const started=Date.now();
 await assert.rejects(executeWorker(process.execPath,{},()=>{},300,["-e","setTimeout(()=>{},60000)"]),/runtime/);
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
