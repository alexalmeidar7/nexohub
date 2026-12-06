'use strict';
const {app,BrowserWindow,protocol,net,shell,ipcMain}=require('electron');
const path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const {resolveRendererRequestPath,isAllowedExternalUrl}=require('./runtime.cjs');
app.setName('House Mix - Locutor');
app.setPath('userData',path.join(app.getPath('appData'),'House Mix - Locutor'));
protocol.registerSchemesAsPrivileged([{scheme:'housemix',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}]);
const lock=app.requestSingleInstanceLock();let win;
if(!lock)app.quit();
app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}});
function create(){
 win=new BrowserWindow({title:'House Mix - Locutor',width:1440,height:900,minWidth:900,minHeight:600,show:false,autoHideMenuBar:true,icon:path.join(__dirname,'assets','locutor.ico'),webPreferences:{preload:path.join(__dirname,'locutor-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,backgroundThrottling:false}});
 win.removeMenu();win.webContents.setWindowOpenHandler(({url})=>{if(isAllowedExternalUrl(url))void shell.openExternal(url);return {action:'deny'}});
 win.webContents.on('will-navigate',(event,url)=>{if(url==='housemix://desktop/locutor.html')return;event.preventDefault();if(isAllowedExternalUrl(url))void shell.openExternal(url)});
 win.once('ready-to-show',()=>{win.maximize();win.show()});win.on('closed',()=>{win=null});void win.loadURL('housemix://desktop/locutor.html');
}
if(lock)app.whenReady().then(()=>{
 const root=path.join(app.getAppPath(),'dist');
 protocol.handle('housemix',request=>{if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405});const u=new URL(request.url);if(u.hostname!=='desktop'||!path.extname(u.pathname))return new Response('Not found',{status:404});const file=resolveRendererRequestPath(request.url,root,p=>fs.existsSync(p)&&fs.statSync(p).isFile());return file?net.fetch(pathToFileURL(file).href):new Response('Not found',{status:404});});
 ipcMain.handle('locutor:startup-get',()=>process.platform==='win32'&&app.isPackaged&&app.getLoginItemSettings({path:process.execPath,args:[]}).openAtLogin);
 ipcMain.handle('locutor:startup-set',(_event,enabled)=>{if(process.platform!=='win32'||!app.isPackaged||typeof enabled!=='boolean')throw Error('Unsupported startup setting');app.setLoginItemSettings({openAtLogin:enabled,path:process.execPath,args:[]});return app.getLoginItemSettings({path:process.execPath,args:[]}).openAtLogin;});
 create();if(app.isPackaged){try{const {autoUpdater}=require('electron-updater');autoUpdater.channel='locutor';autoUpdater.allowDowngrade=false;autoUpdater.autoDownload=true;autoUpdater.autoInstallOnAppQuit=true;autoUpdater.on('error',e=>console.warn('Locutor update:',e.message));void autoUpdater.checkForUpdates().catch(()=>{});const timer=setInterval(()=>void autoUpdater.checkForUpdates().catch(()=>{}),6*60*60*1000);timer.unref()}catch(e){console.warn('Locutor updater unavailable:',e.message)}}
});app.on('window-all-closed',()=>app.quit());
