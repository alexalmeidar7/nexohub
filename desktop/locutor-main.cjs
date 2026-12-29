'use strict';
const {app,BrowserWindow,protocol,net,shell,ipcMain,dialog,safeStorage,session:electronSession}=require('electron');
const path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const {resolveRendererRequestPath,isAllowedExternalUrl}=require('./runtime.cjs');
const {createWorkstationPairing,workstationEnvironment}=require('./workstation-pairing.cjs');
const {joinTeam}=require('./team-link.cjs');
const {createLocalProgramApi}=require('./local-program-api.cjs');
const {createLocutorLocalSession}=require('./locutor-local-session.cjs');
const {createLocutorUpdates}=require('./locutor-updates.cjs');
const {closeAtOnce}=require('./close-now.cjs');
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
app.on('second-instance',()=>{if(win&&!win.houseMixClosing){if(win.isMinimized())win.restore();win.focus()}});
function create(localSession){
 win=new BrowserWindow({title:productName,width:1440,height:900,minWidth:900,minHeight:600,show:false,autoHideMenuBar:true,icon:path.join(__dirname,'assets','locutor.ico'),webPreferences:{preload:path.join(__dirname,'locutor-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,backgroundThrottling:false,...(localSession?{session:localSession}:{})}});
 win.removeMenu();win.webContents.setWindowOpenHandler(({url})=>{if(isAllowedExternalUrl(url))void shell.openExternal(url);return {action:'deny'}});
 win.webContents.on('will-navigate',(event,url)=>{if(url===entry)return;event.preventDefault();if(isAllowedExternalUrl(url))void shell.openExternal(url)});
 win.once('ready-to-show',()=>{win.maximize();win.show()});const own=win;own.on('close',event=>{if(!event.defaultPrevented)closeAtOnce(own,message=>console.warn('Locutor:',message));});own.on('closed',()=>{win=null});void win.loadURL(entry);
}
if(lock)app.whenReady().then(async()=>{
 const root=path.join(app.getAppPath(),'dist');
 const serve=request=>{if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405});const u=new URL(request.url);if(u.hostname!=='desktop'||!path.extname(u.pathname))return new Response('Not found',{status:404});const file=resolveRendererRequestPath(request.url,root,p=>fs.existsSync(p)&&fs.statSync(p).isFile());return file?net.fetch(pathToFileURL(file).href):new Response('Not found',{status:404});};
 protocol.handle('housemix',serve);
 const filename=path.join(app.getPath('userData'),'workstation-pairing.enc');
 let session,pairing,profile,blocked=false,pairingNow=false;
 // The way back in, without the password: kept encrypted by Windows, for this station only.
 const rememberFile=path.join(app.getPath('userData'),'locutor-session.enc');
 const remembered=()=>{try{const value=JSON.parse(safeStorage.decryptString(fs.readFileSync(rememberFile)));return typeof value?.resume==='string'&&value.tenant===profile?.tenant?value:null;}catch{return null;}};
 const forget=()=>fs.rmSync(rememberFile,{force:true});
 const entered=value=>{const {resume,email,...safe}=value;if(typeof resume==='string')try{fs.writeFileSync(rememberFile,safeStorage.encryptString(JSON.stringify({resume,email,tenant:profile.tenant})));}catch{/* the password is asked next time */}return safe;};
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
 // The station comes from the principal through this process. From the internet, only the public weather forecast.
 const localSession=electronSession.fromPartition('persist:housemix-locutor-local');
 if(localSession){
  localSession.protocol.handle('housemix',serve);
  localSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(details,reply)=>reply({cancel:!details.url.startsWith('https://api.open-meteo.com/v1/forecast?')}));
 }
 ipcMain.handle('locutor:local',async(event,operation,value)=>{
  requireLocutor(event);
  if(operation==='status'){const kept=remembered();return {state:blocked?'blocked':session?'paired':'unpaired',canPair:!!pairing&&!blocked,remembered:!!kept,email:kept?.email??(profile?.team&&profile.slug?`${profile.team}.${profile.slug.toLowerCase().replace(/[^a-z0-9]/g,'')}@housemix.net`:undefined)};}
  if(operation==='join'){
   if(!pairing||blocked||pairingNow)throw Error('locutor_pairing_unavailable');
   pairingNow=true;
   try{
    const label=require('node:os').hostname().replace(/[\p{Cc}\p{Cf}]/gu,'').trim().slice(0,110)||'Computador';
    const joined=await joinTeam({email:value?.email,key:value?.key,label:label+' (Locutor)'});
    await pairing.adopt(joined);
    await session?.logout();forget();
    profile=await pairing.load();session=connectLocutor(profile);
    return true;
   }finally{pairingNow=false;}
  }
  if(operation==='forget'){
   if(!pairing||pairingNow)throw Error('locutor_pairing_unavailable');
   const confirmation=await dialog.showMessageBox(win,{type:'question',title:'House Mix Locutor',message:'Trocar a rádio deste Locutor?',detail:'Será preciso digitar de novo o e-mail, a senha e a chave. Nenhum dado da rádio é apagado.',buttons:['Trocar de rádio','Cancelar'],defaultId:1,cancelId:1});
   if(confirmation.response!==0)return false;
   await session?.logout();forget();await pairing.remove();
   session=undefined;profile=null;blocked=false;
   return true;
  }
  if(!session)throw Error('locutor_not_paired');
  if(operation==='login')return entered(await session.login({email:value?.email,password:value?.password,remember:true}));
  if(operation==='resume'){const kept=remembered();if(!kept)throw Error('invalid_local_session');
   try{return entered({...await session.login({resume:kept.resume}),email:kept.email});}catch(error){if(/invalid_local_session/.test(error.message))forget();throw error;}}
  if(operation==='logout'){forget();return session.logout();}
  return session.run(operation,value);
 });
 ipcMain.handle('locutor:startup-get',event=>{requireLocutor(event);return process.platform==='win32'&&app.isPackaged&&app.getLoginItemSettings({path:process.execPath,args:[]}).openAtLogin;});
 ipcMain.handle('locutor:startup-set',(event,enabled)=>{requireLocutor(event);if(process.platform!=='win32'||!app.isPackaged||typeof enabled!=='boolean')throw Error('Unsupported startup setting');app.setLoginItemSettings({openAtLogin:enabled,path:process.execPath,args:[]});return app.getLoginItemSettings({path:process.execPath,args:[]}).openAtLogin;});
 app.on('before-quit',()=>{void session?.logout();});
 // The Locutor has its own version (desktop/locutor-version.json) and never updates alone: it looks for a new one and
 // the button of the screen installs it.
 const updates=createLocutorUpdates({version:app.getVersion(),updater:app.isPackaged&&!homologation?()=>require('electron-updater').autoUpdater:null,
  publish:state=>{if(win&&!win.webContents.isDestroyed())win.webContents.send('locutor:update-state',state);},log:message=>console.warn('Locutor update:',message)});
 ipcMain.handle('locutor:update',(event,operation)=>{requireLocutor(event);return updates.run(operation);});
 create(localSession);updates.start();
});app.on('window-all-closed',()=>{setTimeout(()=>app.exit(0),5000).unref?.();app.quit();});
