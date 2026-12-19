'use strict';
const {app,BrowserWindow,protocol,net,shell,ipcMain,dialog,safeStorage,session:electronSession}=require('electron');
const path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const {resolveRendererRequestPath,isAllowedExternalUrl}=require('./runtime.cjs');
const {createWorkstationPairing,workstationEnvironment}=require('./workstation-pairing.cjs');
const {createLocalProgramApi}=require('./local-program-api.cjs');
const {createLocutorLocalSession}=require('./locutor-local-session.cjs');
const {openLocalJournalReplica}=require('./local-journal-replica.cjs');
const homologation=require('../package.json').name==='housemix-locutor-homologacao';
const productName=homologation?'House Mix Locutor Homologacao':'House Mix - Locutor';
app.setName(productName);
app.setPath('userData',path.join(app.getPath('appData'),productName));
protocol.registerSchemesAsPrivileged([{scheme:'housemix',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}]);
const lock=app.requestSingleInstanceLock();let win;
const entry='housemix://desktop/locutor.html';
function requireLocutor(event){
 if(!win||event.sender!==win.webContents||event.senderFrame!==event.sender.mainFrame||event.senderFrame?.url!==entry)throw Error('untrusted_renderer');
}
if(!lock)app.quit();
app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}});
function create(localSession){
 win=new BrowserWindow({title:productName,width:1440,height:900,minWidth:900,minHeight:600,show:false,autoHideMenuBar:true,icon:path.join(__dirname,'assets','locutor.ico'),webPreferences:{preload:path.join(__dirname,'locutor-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,backgroundThrottling:false,...(localSession?{session:localSession}:{})}});
 win.removeMenu();win.webContents.setWindowOpenHandler(({url})=>{if(isAllowedExternalUrl(url))void shell.openExternal(url);return {action:'deny'}});
 win.webContents.on('will-navigate',(event,url)=>{if(url===entry)return;event.preventDefault();if(isAllowedExternalUrl(url))void shell.openExternal(url)});
 win.once('ready-to-show',()=>{win.maximize();win.show()});win.on('closed',()=>{win=null});void win.loadURL(entry);
}
if(lock)app.whenReady().then(async()=>{
 const root=path.join(app.getAppPath(),'dist');
 const serve=request=>{if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405});const u=new URL(request.url);if(u.hostname!=='desktop'||!path.extname(u.pathname))return new Response('Not found',{status:404});const file=resolveRendererRequestPath(request.url,root,p=>fs.existsSync(p)&&fs.statSync(p).isFile());return file?net.fetch(pathToFileURL(file).href):new Response('Not found',{status:404});};
 protocol.handle('housemix',serve);
 const filename=path.join(app.getPath('userData'),'workstation-pairing.enc');
 let session,pairing,profile,blocked=false,pairingNow=false;
 function connectLocutor(station){
  const api=createLocalProgramApi(workstationEnvironment(station,{}));
  return createLocutorLocalSession(api,station,(api,token,expire)=>{
   const streams=['programs','commercial'];
   const stops=[];
   const cursors=new Map();
   const notify=(state)=>{if(win&&!win.webContents.isDestroyed())win.webContents.send('locutor:local-update',state);};
   try{
    for(const stream of streams){
     const replica=openLocalJournalReplica(path.join(app.getPath('userData'),'local-cursors',station.tenant,stream),safeStorage,{
      scope:station.tenant,applyEvent:()=>[],
     });
     stops.push(api.watch(token,replica,value=>{
      const changed=cursors.get(stream)!==value.cursor;
      cursors.set(stream,value.cursor);
      if(changed)notify({connected:cursors.size===streams.length,changed:true});
     },error=>{
      cursors.delete(stream);
      if(error==='invalid_local_session'){expire();notify({connected:false,expired:true});}
      else notify({connected:false});
     },stream));
    }
   }catch(error){
    for(const stop of stops)stop();
    throw error;
   }
   return ()=>{for(const stop of stops)stop();};
  });
 }
 if(safeStorage.isEncryptionAvailable()){
  pairing=createWorkstationPairing({filename,encryption:safeStorage});
  try{
   profile=await pairing.load();
   if(profile?.status==='paired')session=connectLocutor(profile);
  }catch{blocked=true;}
 }else{
  blocked=fs.existsSync(filename);
 }
 const localSession=profile||blocked||homologation?electronSession.fromPartition('persist:housemix-locutor-local'):null;
 if(localSession){
  localSession.protocol.handle('housemix',serve);
  localSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_details,reply)=>reply({cancel:true}));
 }
 ipcMain.handle('locutor:local',async(event,operation,value)=>{
  requireLocutor(event);
  if(operation==='status')return {state:blocked?'blocked':session?'paired':profile?.status==='pending'||profile?.status==='rejected'?'setup':'unpaired',canPair:!!pairing&&!blocked};
  if(operation==='pair'){
   if(!pairing||blocked||pairingNow)throw Error('locutor_pairing_unavailable');
   pairingNow=true;
   try{
    if(session){
     const confirmation=await dialog.showMessageBox(win,{type:'question',message:'Recuperar o pareamento desta emissora?',buttons:['Confirmar','Cancelar'],defaultId:1,cancelId:1});
     if(confirmation.response!==0)return false;
    }
    const pending=await pairing.pendingAttempt();
    let certificate=pending?.status==='pending'?pending.certificate:null;
    if(!certificate){
     const selected=await dialog.showOpenDialog(win,{title:'Certificado público do servidor da emissora',properties:['openFile'],filters:[{name:'Certificado PEM',extensions:['pem','crt','cer']}]});
     if(selected.canceled||selected.filePaths.length!==1)return false;
     const file=selected.filePaths[0],stat=await fs.promises.lstat(file);
     if(!stat.isFile()||stat.size>16384)throw Error('invalid_station_certificate');
     certificate=await fs.promises.readFile(file,'utf8');
    }
    await pairing.pair({invite:value?.invite,label:value?.label,certificate,replacePrevious:!!session});
    profile=await pairing.load();
    if(profile?.status!=='paired')throw Error('invalid_workstation_pairing_receipt');
    await session?.logout();
    if(!localSession){
     app.relaunch();
     app.quit();
     return true;
    }
    session=connectLocutor(profile);
    return true;
   }finally{pairingNow=false;}
  }
  if(!session)throw Error('locutor_not_paired');
  if(operation==='login')return session.login(value);
  if(operation==='logout')return session.logout();
  return session.run(operation,value);
 });
 ipcMain.handle('locutor:startup-get',event=>{requireLocutor(event);return process.platform==='win32'&&app.isPackaged&&app.getLoginItemSettings({path:process.execPath,args:[]}).openAtLogin;});
 ipcMain.handle('locutor:startup-set',(event,enabled)=>{requireLocutor(event);if(process.platform!=='win32'||!app.isPackaged||typeof enabled!=='boolean')throw Error('Unsupported startup setting');app.setLoginItemSettings({openAtLogin:enabled,path:process.execPath,args:[]});return app.getLoginItemSettings({path:process.execPath,args:[]}).openAtLogin;});
 app.on('before-quit',()=>{void session?.logout();});
 create(localSession);if(app.isPackaged&&!homologation){try{const {autoUpdater}=require('electron-updater');autoUpdater.channel='locutor';autoUpdater.allowDowngrade=false;autoUpdater.autoDownload=true;autoUpdater.autoInstallOnAppQuit=true;autoUpdater.on('error',e=>console.warn('Locutor update:',e.message));void autoUpdater.checkForUpdates().catch(()=>{});const timer=setInterval(()=>void autoUpdater.checkForUpdates().catch(()=>{}),6*60*60*1000);timer.unref()}catch(e){console.warn('Locutor updater unavailable:',e.message)}}
});app.on('window-all-closed',()=>app.quit());
