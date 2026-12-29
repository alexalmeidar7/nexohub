'use strict';
// Updates of the House Mix Locutor, asked by the button of its own screen.
function createLocutorUpdates({version,updater,channel='locutor',publish,log=()=>{},every=6*60*60*1000}){
 let state={version,state:'idle'},engine,busy;
 const set=next=>{state={version,...next};publish(state);return state;};
 const get=()=>{
  if(engine||!updater)return engine;
  engine=updater();engine.channel=channel;engine.allowDowngrade=false;engine.autoDownload=false;engine.autoInstallOnAppQuit=false;
  engine.on('error',error=>log(String(error?.message??error).slice(0,200)));
  engine.on('download-progress',info=>{if(state.state==='downloading')set({state:'downloading',next:state.next,percent:info?.percent??0});});
  return engine;
 };
 const once=task=>busy??=task().finally(()=>{busy=undefined;});
 const check=()=>once(async()=>{
  const tool=get();if(!tool)return set({state:'current'});
  const known=state.state==='available'?state:null;
  if(!known)set({state:'checking'});
  try{const found=await tool.checkForUpdates();return found?.isUpdateAvailable?set({state:'available',next:found.updateInfo.version}):set({state:'current'});}
  catch{return known??set({state:'error'});}
 });
 const install=()=>once(async()=>{
  const tool=get(),next=state.next;if(!tool||state.state!=='available')return state;
  set({state:'downloading',next,percent:0});
  try{await tool.downloadUpdate();}catch{set({state:'available',next});throw Error('locutor_update_failed');}
  set({state:'installing',next});
  setTimeout(()=>tool.quitAndInstall(true,true),600);
  return state;
 });
 return {
  run(operation){if(operation==='status')return state;if(operation==='check')return check();if(operation==='install')return install();throw Error('invalid_locutor_update');},
  start(){if(!updater)return;const quiet=()=>void check().catch(()=>{});setTimeout(quiet,8000).unref?.();setInterval(quiet,every).unref?.();},
 };
}
module.exports={createLocutorUpdates};
