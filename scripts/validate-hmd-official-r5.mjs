import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync, mkdtempSync,copyFileSync,statSync} from "node:fs";
import {resolve,join} from "node:path";
import {createHash} from "node:crypto";
import {gunzipSync} from "node:zlib";
import {runInNewContext} from "node:vm";
const require=createRequire(import.meta.url);
const {NsisUpdater}=require("electron-updater");
const versionWanted=process.argv.includes("--candidate105")?"1.0.105":process.argv.includes("--activation")?"1.0.104":"1.0.102";
const previous=versionWanted==="1.0.105"?"1.0.104":versionWanted==="1.0.104"?"1.0.102":"1.0.101";
const dist=resolve("tmp/hmd-official-"+versionWanted+"/release");
const info=require("js-yaml").load(readFileSync(join(dist,"latest.yml"),"utf8"));
const exe=join(dist,info.path);
assert.equal(info.version,versionWanted);
assert.equal(info.stagingPercentage,undefined);
assert.equal(info.files[0].url,info.path);
assert.equal(statSync(exe).size,info.files[0].size);
const bytes=readFileSync(exe);
assert.equal(bytes.toString("ascii",0,2),"MZ");
assert.equal(createHash("sha512").update(bytes).digest("base64"),info.sha512);
const map=JSON.parse(gunzipSync(readFileSync(exe+".blockmap")));
assert.equal(map.files[0].sizes.reduce((a,b)=>a+b,0),bytes.length);
assert.equal(map.files[0].sizes.length,map.files[0].checksums.length);
const root=mkdtempSync(resolve("tmp/offline-update-"));
for(const version of [previous,...(versionWanted==="1.0.104"?["1.0.103"]:[]),versionWanted,"1.0.106"]){
  const app={version,isPackaged:true,whenReady:async()=>{},name:"House Mix Desktop",userDataPath:root,baseCachePath:root,
    appUpdateConfigPath:join(dist,"../output/win-unpacked/resources/app-update.yml"),onQuit(){throw Error("unexpected installation hook")}};
  const u=new NsisUpdater(null,app);
  u.autoInstallOnAppQuit=false;u.disableDifferentialDownload=true;u.logger=null;
  const url=new URL("https://github.com/alexalmeidar7/nexohub/releases/download/v"+versionWanted+"/"+info.path);
  u.clientPromise=Promise.resolve({setRequestHeaders(){},getLatestVersion:async()=>info,resolveFiles:()=>[{url,info:info.files[0]}]});
  let downloaded=false;
  u.on("update-downloaded",()=>{downloaded=true});
  u.httpExecutor={download:async(src,dest,opts)=>{
    assert.equal(src.href,url.href);assert.equal(opts.sha512,info.sha512);copyFileSync(exe,dest);
  }};
  u.quitAndInstall=()=>{throw Error("unapproved install")};
  const check=await u.checkForUpdates();
  assert.equal(check.isUpdateAvailable,version<versionWanted);
  if(check.downloadPromise)await check.downloadPromise;
  assert.equal(downloaded,version<versionWanted);
}
const source=readFileSync("desktop/main.cjs","utf8");
const handler=source.slice(source.indexOf('ipcMain.handle("housemix:install-update"')).split("\n  });")[0]+"\n  });";
let install=0,fn,choice=0;
const sender={mainFrame:{}};
runInNewContext(handler,{ipcMain:{handle:(id,f)=>fn=f},mainWindow:{webContents:sender},isTrustedDesktopRenderer:()=>true,
  dialog:{showMessageBox:async()=>({response:choice})},latestUpdateStatus:{version:info.version},updateDownloaded:true,
  installingDownloadedUpdate:false,installDownloadedUpdate:()=>++install});
await fn({sender,senderFrame:sender.mainFrame});assert.equal(install,0);
choice=1;await fn({sender,senderFrame:{}});assert.equal(install,0);
await fn({sender,senderFrame:sender.mainFrame});assert.equal(install,1);
console.log("PASS NSIS digest, blockmap, eligibility, local download, no quit hook, manual confirmation, subframe rejection");
