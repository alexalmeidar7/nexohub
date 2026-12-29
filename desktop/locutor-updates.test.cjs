"use strict";
const assert=require("node:assert/strict"),{test}=require("node:test"),{EventEmitter}=require("node:events");
const {createLocutorUpdates}=require("./locutor-updates.cjs");
test("the button looks, installs and never loses the version it offered",async()=>{
  const tool=Object.assign(new EventEmitter(),{found:{isUpdateAvailable:false,updateInfo:{version:"1.0.136"}},checkForUpdates:async()=>{if(!tool.found)throw Error("offline");return tool.found;},
    downloadUpdate:async()=>{tool.emit("download-progress",{percent:50});},quitAndInstall:(...a)=>{tool.installed=a;}}),seen=[];
  const updates=createLocutorUpdates({version:"1.0.136",updater:()=>tool,publish:s=>seen.push(s.state)});
  assert.equal((await updates.run("check")).state,"current");
  assert.deepEqual([tool.autoDownload,tool.autoInstallOnAppQuit,tool.channel],[false,false,"locutor"]);
  tool.found={isUpdateAvailable:true,updateInfo:{version:"1.0.140"}};assert.deepEqual(await updates.run("check"),{version:"1.0.136",state:"available",next:"1.0.140"});
  tool.found=null;assert.equal((await updates.run("check")).state,"available");
  assert.equal((await updates.run("install")).state,"installing");assert.ok(seen.includes("downloading"));
  await new Promise(r=>setTimeout(r,700));assert.deepEqual(tool.installed,[true,true]);
  assert.throws(()=>updates.run("outra"));
});
test("no internet: says it and keeps working",async()=>{
  const tool=Object.assign(new EventEmitter(),{checkForUpdates:async()=>{throw Error("offline");}});
  assert.equal((await createLocutorUpdates({version:"1",updater:()=>tool,publish(){}}).run("check")).state,"error");
});
