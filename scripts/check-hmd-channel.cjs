const {NsisUpdater}=require("electron-updater");
const {httpExecutor}=require("builder-util/out/nodeHttpExecutor");
const fs=require("node:fs"), path=require("node:path"),assert=require("node:assert/strict");
const expected=process.argv[2];
const root=fs.mkdtempSync(path.resolve("tmp/channel-"));
const app={version:"1.0.102",isPackaged:true,whenReady:async()=>{},name:"House Mix Desktop",userDataPath:root,baseCachePath:root,
  appUpdateConfigPath:path.resolve("tmp/hmd-official-1.0.102/output/win-unpacked/resources/app-update.yml"),onQuit(){throw Error("unexpected quit hook")}};
const u=new NsisUpdater(null,app);
u.httpExecutor=httpExecutor;
// In Node the builder transport only implements metadata requests.
httpExecutor.download=async(url,destination,options)=>{
  const response=await fetch(url,{redirect:"follow",signal:AbortSignal.timeout(240000)});
  assert.equal(response.status,200);
  await require("node:stream/promises").pipeline(response.body,fs.createWriteStream(destination));
  assert.equal(require("node:crypto").createHash("sha512").update(fs.readFileSync(destination)).digest("base64"),options.sha512);
  return destination;
};
u.autoInstallOnAppQuit=false;
u.autoDownload=false;
u.logger=null;
u.checkForUpdates().then(async r=>{
  console.log(app.version,r.updateInfo.version,r.isUpdateAvailable);
  assert.equal(r.updateInfo.version,expected);
  assert.equal(r.isUpdateAvailable,expected!==app.version);
  const local=path.resolve("tmp/hmd-official-"+expected+"/release/"+r.updateInfo.path);
  assert.equal(r.updateInfo.sha512,require("node:crypto").createHash("sha512").update(fs.readFileSync(local)).digest("base64"));
  if(r.isUpdateAvailable){
    u.disableDifferentialDownload=true;
    const [file]=await u.downloadUpdate();
    assert.equal(require("node:crypto").createHash("sha512").update(fs.readFileSync(file)).digest("base64"),r.updateInfo.sha512);
    console.log("PASS public download SHA512",fs.statSync(file).size);
  }
}).then(()=>process.exit(0)).catch(e=>{console.error(e.message.slice(0,300));process.exit(1)});
