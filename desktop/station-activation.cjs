"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),tls=require("node:tls"),os=require("node:os");
const {spawn,execFile}=require("node:child_process"),{promisify}=require("node:util");
const {getDesktopDeviceIdentity}=require("./device-identity.cjs");
const lock=require("./plan-a-activation-lock.cjs");
const {createDiskReader,suggestStorage}=require("./local-disks.cjs");
const {moveDatabase}=require("./database-move.cjs");
const run=promisify(execFile);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function ensure(ok,code){if(!ok)throw Error(code)}
function stateOf(root){
  const marker=path.join(root,"activation-path.json");
  const config=fs.existsSync(marker)?JSON.parse(fs.readFileSync(marker,"utf8")):null;
  const database=config?.database||root,media=config?.media||path.join(root,"media");
  const db=path.join(database,"managed-postgres");
  const credential=fs.existsSync(path.join(root,"database-credential.bin"));
  const cluster=fs.existsSync(path.join(db,"data","PG_VERSION"));
  const other=database!==root&&fs.existsSync(path.join(root,"managed-postgres"));
  const interrupted=!!config&&!other&&!credential&&fs.existsSync(db)&&
    ["setup-admin.bin","setup-runtime.bin"].every(name=>fs.existsSync(path.join(db,name)))&&
    (cluster||!fs.existsSync(path.join(db,"data")));
  const state=interrupted?"resume":other||credential!==cluster||!cluster&&fs.existsSync(db)?"partial":credential?"prepared":"new";
  return {database,media,config,state,certificate:fs.existsSync(path.join(root,"station-lan-certificate.pem"))};
}
async function healthy(){
  try{
    const r=await fetch("http://127.0.0.1:8787/health",{redirect:"error",signal:AbortSignal.timeout(2000)});
    const b=await r.json();return r.ok&&b.ok&&b.service==="housemix-local-api"&&!!r.headers.get("X-HouseMix-Local-Process");
  }catch{return false}
}
async function lanReady(root){
  try{
    const cert=new crypto.X509Certificate(fs.readFileSync(path.join(root,"station-lan-certificate.pem")));
    const addresses=Object.values(os.networkInterfaces()).flat().filter(x=>x.family==="IPv4"&&!x.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address));
    return (await Promise.all(addresses.map(({address})=>new Promise(resolve=>{
      const socket=tls.connect({host:address,port:8787,rejectUnauthorized:false,minVersion:"TLSv1.2"});
      const end=ok=>{socket.destroy();resolve(ok)};
      socket.setTimeout(1600,()=>end(false));
      socket.once("error",()=>end(false));
      socket.once("close",()=>end(false));
      socket.once("secureConnect",()=>end(socket.getPeerCertificate()?.fingerprint256===cert.fingerprint256&&Date.parse(cert.validTo)>Date.now()));
    })))).some(Boolean);
  }catch{return false}
}
function sessionEnv(profile){
  const api="http://127.0.0.1:8787",key=profile.deviceKey;
  return {HOUSEMIX_ENABLE_LOCAL_PROGRAMS:"true",HOUSEMIX_ENABLE_LOCAL_MUSIC:"true",
    HOUSEMIX_MUSIC_OPERATIONAL_APPROVED:"true",HOUSEMIX_PROGRAMS_OWNER_ID:profile.tenant,
    HOUSEMIX_PROGRAMS_API_URL:api,HOUSEMIX_PROGRAMS_DEVICE_KEY:key,HOUSEMIX_MUSIC_DEVICE_KEY:key,
    HOUSEMIX_MUSIC_API_URL:api,HOUSEMIX_MUSIC_TENANT_ID:profile.tenant,
    HOUSEMIX_MUSIC_SOURCE_OWNER_ID:profile.owner,HOUSEMIX_MUSIC_STATION_SLUG:profile.slug};
}
// A worker that stops reporting is ended, so an interrupted import never leaves
// the activation busy (and the password fields disabled) until the HMD restarts.
const WORKER_IDLE_MS=15*60*1000;
// The provisioner starts the Node worker as its own child: end the whole tree,
// otherwise the import would keep running after a cancel or a timeout.
function endTree(child){
  if(process.platform==="win32"&&child.pid)execFile("taskkill",["/PID",String(child.pid),"/T","/F"],{windowsHide:true},()=>{});
  else child.kill();
}
function executeWorker(exe,input,onProgress,idleMs=WORKER_IDLE_MS,args=["--activation-worker"],signal){
  return new Promise((resolve,reject)=>{
    const child=spawn(exe,args,{stdio:["pipe","pipe","ignore"],windowsHide:true});
    let buf="",result,error,idle;
    const watch=()=>{clearTimeout(idle);idle=setTimeout(()=>{error="runtime";endTree(child)},idleMs)};
    const abort=()=>{error="cancelled";endTree(child)};
    if(signal?.aborted)abort();else signal?.addEventListener("abort",abort,{once:true});
    child.on("close",()=>signal?.removeEventListener("abort",abort));
    watch();
    child.on("close",()=>clearTimeout(idle));
    child.on("error",()=>reject(Error("runtime")));
    child.stdin.on("error",()=>reject(Error("runtime")));
    child.stdout.setEncoding("utf8").on("data",chunk=>{
      buf+=chunk;watch();
      while(buf.includes("\n")){
        const idx=buf.indexOf("\n"),line=buf.slice(0,idx);buf=buf.slice(idx+1);
        try{const msg=JSON.parse(line);if(msg.progress)onProgress(msg.progress);
          if(msg.result)result=msg.result;if(msg.error)error=msg.error;
        }catch{error="runtime"}
      }
    });
    child.on("close",code=>code===0&&result&&!error?resolve(result):reject(Error(error||"runtime")));
    child.stdin.end(JSON.stringify(input));
  });
}
const freeBytes=folder=>{const info=fs.statfsSync(path.parse(folder).root);return info.bavail*info.bsize};
function createActivation({root,runtime,app,dialog,safeStorage,ready,start,stop=async()=>{},paired,allowed=lock.planAActivationAllowedFor,
  worker=executeWorker,disks=createDiskReader(),free=freeBytes,systemRoot=process.env.SystemRoot,now=Date.now}){
  const exe=path.join(runtime,"provisioner","HouseMix.OfflineFirst.Provisioner.exe");
  const tools=path.join(runtime,"tools"),profileFile=path.join(root,"plan-a.bin");
  const selected={},progress={};
  let busy=false,controller=null,cancellable=false;
  // Every long operation reports into one record the wizard turns into a progress panel.
  const begin=(owner,operation)=>{const at=now();progress[owner]={operation,phase:operation==="move"?"move-check":"source",startedAt:at,updatedAt:at};};
  const finish=(owner,value)=>{progress[owner]={...progress[owner],...value,finishedAt:now(),updatedAt:now()};};
  async function resume(){
    void start();
    for(let i=0;i<90&&!(ready()&&await healthy());i++)await delay(1000);
    ensure(ready()&&await healthy(),"runtime");
  }
  async function inventory(){
    const result=await worker(exe,{action:"inventory"},()=>{});
    ensure(result?.counts&&typeof result.counts==="object","runtime");
    return result.counts;
  }
  function unseal(file){return JSON.parse(safeStorage.decryptString(fs.readFileSync(file)))}
  function save(file,value){
    const tmp=file+"."+crypto.randomUUID()+".tmp";
    fs.writeFileSync(tmp,safeStorage.encryptString(JSON.stringify(value)),{flag:"wx",flush:true});
    fs.renameSync(tmp,file);
  }
  const identity=()=>getDesktopDeviceIdentity(app.getPath("userData"));
  function load(){
    if(!fs.existsSync(profileFile))return;
    const saved=unseal(profileFile);
    ensure(saved.deviceId===identity().deviceId&&stateOf(root).state==="prepared","existing");
    return saved;
  }
  async function status(owner,email){
    const s=stateOf(root),bound=!s.config||s.config.owner===owner;
    const active=bound&&fs.existsSync(profileFile);
    const ok=s.state==="prepared"&&ready()&&await healthy();
    const fixed=bound?await disks():[];
    // New installations default to the fixed disk with the most free space.
    if(bound&&s.state==="new"&&!selected[owner]?.database){
      const suggestion=suggestStorage(fixed,systemRoot);
      if(suggestion&&!fs.existsSync(suggestion.database)&&!fs.existsSync(suggestion.media))
        selected[owner]={...selected[owner],database:suggestion.database,media:selected[owner]?.media||suggestion.media,suggested:true};
    }
    return {disks:fixed,canMove:bound&&s.state==="prepared"&&!active&&!paired(),cancellable:busy&&cancellable,
      state:!bound||paired()?"other":s.state,api:!!ok,lan:!!ok&&s.certificate&&await lanReady(root),certificate:s.certificate,
      suggested:!!selected[owner]?.suggested,database:bound?(selected[owner]?.database||s.database):"",media:bound?(selected[owner]?.media||s.media):"",
      locked:!!s.config,active,busy,progress:progress[owner],activationAllowed:allowed(email)};
  }
  async function handle(win,action,args){
    const owner=args?.owner;
    ensure(typeof owner==="string"&&/^[0-9a-f-]{36}$/.test(owner),"identity");
    if(action==="status")return status(owner,args?.email);
    // Cancelling only stops local work: the cloud is read, never written.
    if(action==="cancel"){if(busy&&cancellable)controller?.abort();return;}
    ensure(!busy&&!paired()&&!fs.existsSync(profileFile),"busy");
    busy=true;controller=new AbortController();cancellable=false;
    try{
      const s=stateOf(root),device=identity();
      ensure(!s.config||s.config.owner===owner&&s.config.deviceId===device.deviceId,"existing");
      ensure(s.state!=="partial","partial");
      if(["database","media"].includes(action)){
        ensure(!s.config&&(action==="media"||s.state==="new"),"existing");
        const choice=await dialog.showOpenDialog(win,{title:action==="database"?"Pasta do PostgreSQL":"Pasta das mídias",properties:["openDirectory","createDirectory"]});
        if(choice.canceled)return;
        const folder=choice.filePaths[0];
        ensure(/^[a-z]:\\/i.test(folder)&&fs.realpathSync.native(folder).toLowerCase()===folder.toLowerCase(),"path");
        const dir=path.join(folder,action==="database"?"HouseMix-Dados":"HouseMix-Midias");
        ensure(!fs.existsSync(dir),"existing");
        selected[owner]={...selected[owner],[action]:dir,suggested:false};
        return;
      }
      if(action==="move"){
        ensure(s.state==="prepared"&&ready()&&await healthy(),"runtime");
        const choice=await dialog.showOpenDialog(win,{title:"Nova pasta do banco local",properties:["openDirectory","createDirectory"]});
        if(choice.canceled)return;
        const folder=choice.filePaths[0];
        ensure(/^[a-z]:\\/i.test(folder)&&fs.realpathSync.native(folder).toLowerCase()===folder.toLowerCase(),"path");
        const destination=path.join(folder,"HouseMix-Dados");
        ensure(!fs.existsSync(destination),"existing");
        const confirmation=await dialog.showMessageBox(win,{type:"question",defaultId:0,cancelId:0,
          message:"Mover o banco local para "+destination+"?",
          detail:"O PostgreSQL local fica parado durante a cópia. A pasta atual só é apagada depois que a cópia for conferida arquivo por arquivo e o banco abrir no novo local com as mesmas contagens. Nada é alterado no Supabase.",
          buttons:["Cancelar","Mover banco"]});
        if(confirmation.response!==1)return;
        begin(owner,"move");
        cancellable=true;
        const update=msg=>{if(msg.phase==="move-switch")cancellable=false;progress[owner]={...progress[owner],...msg,updatedAt:now()}};
        try{
          const result=await moveDatabase({root,destination,stop,resume,inventory,freeBytes:free,report:update,signal:controller.signal,now});
          finish(owner,{...result,phase:"moved",media:s.media});
        }catch(error){
          finish(owner,{phase:error.message==="cancelled"?"cancelled":"failed",reason:error.message,keptCopy:error.keptCopy});
        }
        return;
      }
      ensure(["prepare","import","activate","lan"].includes(action),"identity");
      const {cloudReader}=require(path.join(tools,"activation-cloud.cjs"));
      const cloud={...JSON.parse(fs.readFileSync(path.join(tools,"cloud.json"),"utf8")),owner,deviceId:device.deviceId,accessToken:args.token};
      const identityData=await cloudReader(cloud).identify();
      ensure(!s.config||s.config.station===identityData.station,"station");
      const update=msg=>{progress[owner]={...progress[owner],...msg,updatedAt:now()}};
      const before=progress[owner];
      if(action==="activate"){
        // The allow list is checked against the e-mail confirmed by the cloud token.
        ensure(allowed(identityData.email),"locked");
        ensure(before?.phase==="verified","review");
      }
      const confirmation=await dialog.showMessageBox(win,{type:"question",defaultId:0,cancelId:0,
        message:identityData.name+" • "+device.deviceName,
        detail:{prepare:"Preparar o PostgreSQL neste computador? A operação continuará online.",
          import:"Importar a cópia local com a conta autenticada? O Supabase continuará ativo.",
          activate:before?.recovered?"O Plano A já está registrado. Recuperar o perfil protegido neste computador sem repetir a importação?":"Confirmar o Plano A neste computador após nova conferência? Reinicie o HMD fora do horário ao vivo para abrir o ambiente local. Evite lançamentos simultâneos na nuvem.",
          lan:"Autorizar o pareamento na rede privada? Reinicie o HMD após preparar o certificado."}[action],
        buttons:["Cancelar",action==="activate"?(before?.recovered?"Recuperar perfil":"Ativar Plano A"):"Continuar"]});
      if(confirmation.response!==1)return;
      ensure(safeStorage.isEncryptionAvailable(),"runtime");
      if(action==="prepare"){
        ensure(["new","resume"].includes(s.state),"existing");
        const {suggested:_suggested,...chosen}=selected[owner]||{};
        const config=s.config||{owner,station:identityData.station,deviceId:device.deviceId,database:s.database,media:s.media,...chosen};
        fs.mkdirSync(root,{recursive:true});
        if(!s.config){
          for(const key of ["database","media"])if(selected[owner]?.[key])fs.mkdirSync(selected[owner][key],{recursive:!!selected[owner].suggested});
          fs.writeFileSync(path.join(root,"activation-path.json"),JSON.stringify(config),{flag:"wx",flush:true});
        }
        begin(owner,"prepare");update({phase:"prepare"});
        await run(exe,["--managed",identityData.name],{windowsHide:true,timeout:300000});
        void start();
        for(let i=0;i<45&&!ready();i++)await delay(1000);
        ensure(ready()&&await healthy(),"runtime");
        finish(owner,{phase:"ready",database:config.database,media:config.media});return;
      }
      ensure(s.state==="prepared"&&ready()&&await healthy(),"runtime");
      if(action==="lan"){
        ensure(!s.certificate,"existing");
        await run(exe,["--prepare-station-lan"],{windowsHide:true,timeout:30000});
        return;
      }
      ensure(typeof args.password==="string"&&args.password.length>=10&&args.password.length<=128,"password");
      if(!s.config){
        if(selected[owner]?.media)fs.mkdirSync(selected[owner].media);
        fs.writeFileSync(path.join(root,"activation-path.json"),JSON.stringify({owner,deviceId:device.deviceId,station:identityData.station,database:s.database,media:selected[owner]?.media||s.media}),{flag:"wx",flush:true});
      }
      const pending=path.join(root,"activation-key.bin");
      if(!fs.existsSync(pending))save(pending,{owner,deviceKey:crypto.randomBytes(32).toString("base64url")});
      const secret=unseal(pending);ensure(secret.owner===owner,"existing");
      const backup=path.join(root,"nexo-backup");
      fs.mkdirSync(backup,{recursive:true});
      const keyFile=path.join(root,"activation-backup.bin");
      if(!fs.existsSync(keyFile)){
        const pair=crypto.generateKeyPairSync("ed25519");
        save(keyFile,{owner,privateKey:pair.privateKey.export({type:"pkcs8",format:"pem"}),streamKey:crypto.randomBytes(32).toString("hex")});
      }
      const keys=unseal(keyFile);ensure(keys.owner===owner,"existing");
      const publicKey=crypto.createPublicKey(keys.privateKey).export({type:"spki",format:"pem"});
      const publicFile=path.join(backup,"A.pub");
      if(!fs.existsSync(publicFile))fs.writeFileSync(publicFile,publicKey,{flag:"wx"});
      ensure(fs.readFileSync(publicFile,"utf8")===publicKey,"existing");
      // Keep the last consent receipt if the OS stops after PostgreSQL commits
      // but before Electron can persist the encrypted launch profile.
      const intentFile=path.join(root,"plan-a-confirmation.bin");
      if(action==="activate"){
        const {tenant,slug,fingerprint,archiveId,rows,bytes,mediaBytes,files}=before;
        save(intentFile,{owner,station:identityData.station,deviceId:device.deviceId,
          tenant,slug,fingerprint,archiveId,rows,bytes,mediaBytes,files});
      }
      const receipt=fs.existsSync(intentFile)?unseal(intentFile):undefined;
      begin(owner,action);cancellable=true;
      const result=await worker(exe,{...cloud,action,label:device.deviceName,station:identityData.station,media:stateOf(root).media,
        deviceKey:secret.deviceKey,password:args.password,fingerprint:before?.fingerprint,receipt},update,WORKER_IDLE_MS,undefined,controller.signal);
      cancellable=false;
      const where={database:stateOf(root).database,media:stateOf(root).media};
      if(action==="activate"){
        save(profileFile,{...secret,...result,deviceId:device.deviceId});
        finish(owner,{...result,...where,phase:"active"});
      }else finish(owner,{...result,...where,phase:"verified"});
    }catch(e){
      const reason=/^(locked|review|station|identity|source|integrity|media|existing|path|archive|authority|partial|changed|principal|count|quota|settings|password|capacity|runtime|cancelled|space|running)$/.test(e.message)?e.message:"runtime";
      progress[owner]={...progress[owner],phase:reason==="cancelled"?"cancelled":"failed",reason,finishedAt:now(),updatedAt:now()};
    }finally{busy=false;cancellable=false;controller=null}
  }
  return {load,handle,status,isBusy:()=>busy};
}
module.exports={createActivation,stateOf,sessionEnv,executeWorker};
