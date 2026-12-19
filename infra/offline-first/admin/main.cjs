const {app,BrowserWindow,ipcMain,dialog}=require("electron");
const {join,resolve,dirname,isAbsolute}=require("node:path");
const {pathToFileURL}=require("node:url");
const fs=require("node:fs/promises");
const {randomUUID}=require("node:crypto");
const entry=pathToFileURL(join(__dirname,"index.html")).href;
app.whenReady().then(async()=>{
  const {localAdmin}=await import("../api/access-vault.mjs");
  const {modules}=await import("../api/central-access.mjs");
  const win=new BrowserWindow({title:"House Mix • Super Admin",width:940,height:800,autoHideMenuBar:true,
    webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,preload:join(__dirname,"preload.cjs"),partition:"hm-central"}});
  win.webContents.setWindowOpenHandler(()=>({action:"deny"}));
  win.webContents.on("will-navigate",e=>e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_w,_p,respond)=>respond(false));
  const file=resolve(app.getPath("userData"),"central.json");
  let busy=false;
  ipcMain.handle("central",async(event,input)=>{
    if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||event.senderFrame.url!==entry||busy)throw Error("denied");
    busy=true;
    try{
      const registry=JSON.parse(await fs.readFile(file,"utf8"));
      if(!isAbsolute(registry.vault)||!Array.isArray(registry.stations))throw Error();
      const stations=registry.stations.map(({name,tenant})=>({name,tenant}));
      if(new Set(stations.map(s=>s.tenant)).size!==stations.length)throw Error();
      if(input.action==="list")return {stations,modules};
      const station=registry.stations.find(s=>s.tenant===input.tenant);
      if(!station||!isAbsolute(station.directory))throw Error();
      const params={file:registry.vault,account:input.account,secret:input.secret,tenant:station.tenant,directory:station.directory};
      const head=await localAdmin({...params,action:"directory"});
      if(input.action==="directory")return head;
      if(input.action!=="issue"||input.digest!==head.digest||input.revision!==head.revision)throw Error();
      const c=input.change;
      if(c.kind==="create"){
        if(head.accounts.some(a=>a.email===c.email.trim().toLowerCase()))throw Error();
        c.subject=randomUUID();
      }
      const who=head.accounts.find(a=>a.subject===c.subject);
      if(!who&&!["license","create"].includes(c.kind))throw Error();
      const confirmation=await dialog.showMessageBox(win,{type:"question",buttons:["Cancelar","Autorizar"],defaultId:0,cancelId:0,
        message:"Confirmar alteração em "+station.name+"?",detail:[c.kind,who?.email||c.email||c.subject,c.role,c.modules?.join(", "),c.kind==="license"?(c.enabled?"Licença ativa":"Licença bloqueada"):"",c.until].filter(Boolean).join(" · ")});
      if(confirmation.response!==1)return {cancelled:true};
      return await localAdmin({...params,action:"issue",previous:head.digest,revision:head.revision+1,change:c});
    }catch{return {error:true}}finally{busy=false}
  });
  await win.loadURL(entry);
});
app.on("window-all-closed",()=>app.quit());
