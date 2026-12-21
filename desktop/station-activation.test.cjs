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
