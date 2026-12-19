"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),tls=require("node:tls"),os=require("node:os");
const {spawn,execFile}=require("node:child_process"),{promisify}=require("node:util");
const {getDesktopDeviceIdentity}=require("./device-identity.cjs");
const {stationFolders}=require("./station-xml-paths.cjs");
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
function executeWorker(exe,input,onProgress){
  return new Promise((resolve,reject)=>{
    const child=spawn(exe,["--activation-worker"],{stdio:["pipe","pipe","ignore"],windowsHide:true});
    let buf="",result,error;
    child.on("error",()=>reject(Error("runtime")));
    child.stdin.on("error",()=>reject(Error("runtime")));
    child.stdout.setEncoding("utf8").on("data",chunk=>{
      buf+=chunk;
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
function createActivation({root,runtime,app,dialog,safeStorage,ready,start,paired}){
  const exe=path.join(runtime,"provisioner","HouseMix.OfflineFirst.Provisioner.exe");
  const tools=path.join(runtime,"tools"),profileFile=path.join(root,"plan-a.bin");
  const selected={},progress={};
  let busy=false;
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
  async function status(owner){
    const s=stateOf(root),bound=!s.config||s.config.owner===owner;
    const active=bound&&fs.existsSync(profileFile);
    const ok=s.state==="prepared"&&ready()&&await healthy();
    return {state:!bound||paired()?"other":s.state,api:!!ok,lan:!!ok&&s.certificate&&await lanReady(root),certificate:s.certificate,
      database:bound?(selected[owner]?.database||s.database):"",media:bound?(selected[owner]?.media||s.media):"",
      locked:!!s.config,active,busy,progress:progress[owner]};
  }
  async function handle(win,action,args){
    const owner=args?.owner;
    ensure(typeof owner==="string"&&/^[0-9a-f-]{36}$/.test(owner),"identity");
    if(action==="status")return status(owner);
    ensure(!busy&&!paired()&&!fs.existsSync(profileFile),"busy");
    busy=true;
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
        (selected[owner]??={})[action]=dir;
        return;
      }
      ensure(["prepare","import","activate","lan"].includes(action),"identity");
      const {cloudReader}=require(path.join(tools,"activation-cloud.cjs"));
      const cloud={...JSON.parse(fs.readFileSync(path.join(tools,"cloud.json"),"utf8")),owner,deviceId:device.deviceId,accessToken:args.token};
      const identityData=await cloudReader(cloud).identify();
      const xmlFolders=action==="activate"?stationFolders(owner,identityData.name,
        JSON.parse(fs.readFileSync(path.join(__dirname,"../dist/xml-paths.json"),"utf8"))):[];
      ensure(!s.config||s.config.station===identityData.station,"station");
      const update=msg=>{progress[owner]={...progress[owner],...msg}};
      const before=progress[owner];
      if(action==="activate")ensure(before?.phase==="verified","review");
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
        const config=s.config||{owner,station:identityData.station,deviceId:device.deviceId,database:s.database,media:s.media,...selected[owner]};
        fs.mkdirSync(root,{recursive:true});
        if(!s.config){
          for(const dir of Object.values(selected[owner]||{}))fs.mkdirSync(dir);
          fs.writeFileSync(path.join(root,"activation-path.json"),JSON.stringify(config),{flag:"wx",flush:true});
        }
        update({phase:"prepare"});
        await run(exe,["--managed",identityData.name],{windowsHide:true,timeout:300000});
        void start();
        for(let i=0;i<45&&!ready();i++)await delay(1000);
        ensure(ready()&&await healthy(),"runtime");
        update({phase:"ready"});return;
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
      progress[owner]={phase:"source"};
      const result=await executeWorker(exe,{...cloud,action,label:device.deviceName,station:identityData.station,media:stateOf(root).media,
        deviceKey:secret.deviceKey,password:args.password,fingerprint:before?.fingerprint,receipt},update);
      if(action==="activate"){
        save(profileFile,{...secret,...result,deviceId:device.deviceId,xmlFolders});
        update({...result,phase:"active"});
      }else progress[owner]={...result,phase:"verified"};
    }catch(e){
      const reason=/^(review|station|identity|source|integrity|media|existing|path|archive|authority|partial|changed|principal|count|quota|settings|password|capacity|runtime)$/.test(e.message)?e.message:"runtime";
      progress[owner]={...progress[owner],phase:"failed",reason};
    }finally{busy=false}
  }
  async function backupChannel(profile){
    const saved=load();
    ensure(saved&&saved.tenant===profile.tenant&&saved.owner===profile.owner&&saved.slug===profile.slug,"existing");
    const keys=unseal(path.join(root,"activation-backup.bin"));
    const base=path.join(root,"nexo-backup");
    ensure(keys.owner===saved.owner&&crypto.createPublicKey(keys.privateKey).export({type:"spki",format:"pem"})===
      fs.readFileSync(path.join(base,"A.pub"),"utf8"),"existing");
    const channel=await require("./backup-key-channel.cjs").offerBackupKeys({...keys,tenant:saved.tenant,slug:saved.slug},base);
    Object.assign(channel.env,{HOUSEMIX_AUTHORITY_PLAN:"A",NEXO_BACKUP_TENANT_ID:saved.tenant,
      NEXO_BACKUP_SLUG:saved.slug,NEXO_BACKUP_EVIDENCE_DIR:base,
      NEXO_BACKUP_OUTBOX:path.join(base,"outbox"),NEXO_BACKUP_MEDIA:stateOf(root).media});
    return channel;
  }
  return {load,handle,status,backupChannel,isBusy:()=>busy};
}
module.exports={createActivation,stateOf,sessionEnv};
