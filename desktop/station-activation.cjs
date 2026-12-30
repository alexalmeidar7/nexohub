"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),tls=require("node:tls"),os=require("node:os");
const {spawn,execFile}=require("node:child_process"),{promisify}=require("node:util");
const {getDesktopDeviceIdentity}=require("./device-identity.cjs");
const lock=require("./plan-a-activation-lock.cjs");
const {sanitizeLogLine}=require("./local-api-host.cjs");
const {createDiskReader,suggestStorage,storageOn,usable,isCloudFolder,driveOf,MIN_FREE_BYTES}=require("./local-disks.cjs");
const {moveDatabase}=require("./database-move.cjs");
const run=promisify(execFile);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const START_WAIT_MS=160000;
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
// Worker launch failures the Provisioner reports on stderr, and what the screen calls them.
const workerFailures={database_not_provisioned:"database",database_not_local:"database",streams_not_redirected:"worker",node_not_started:"worker"};
// stderr is kept (last lines, no passwords, tokens, keys or e-mails) so the log and "Enviar diagnóstico" show the real cause.
const cleanCause=line=>sanitizeLogLine(line).replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g,"***@***").trim();
function executeWorker(exe,input,onProgress,idleMs=WORKER_IDLE_MS,args=["--activation-worker"],signal){
  return new Promise((resolve,reject)=>{
    let child;
    try{child=spawn(exe,args,{stdio:["pipe","pipe","pipe"],windowsHide:true})}
    catch{return reject(Object.assign(Error("worker"),{diagnostics:["worker could not be started"]}))}
    let buf="",errBuf="",result,error,idle,settled=false;
    const tail=[];
    const keep=line=>{const clean=cleanCause(line);if(clean){tail.push(clean);if(tail.length>20)tail.shift()}};
    const done=(fn,value)=>{if(!settled){settled=true;fn(value)}};
    const failWith=(code,exitCode)=>{
      if(!error){
        const reported=tail.map(l=>/^HOUSEMIX_WORKER_FAILURE:([a-z_]+)/.exec(l)?.[1]).filter(Boolean).at(-1);
        error=(reported&&workerFailures[reported])||"worker";
      }
      done(reject,Object.assign(Error(error),{diagnostics:[...tail],exitCode}));
    };
    const watch=()=>{clearTimeout(idle);idle=setTimeout(()=>{if(!error){error="worker";keep(`worker silent for ${Math.round(idleMs/1000)} s, ended`)}endTree(child)},idleMs)};
    const abort=()=>{error="cancelled";endTree(child)};
    if(signal?.aborted)abort();else signal?.addEventListener("abort",abort,{once:true});
    child.on("close",()=>signal?.removeEventListener("abort",abort));
    watch();
    child.on("close",()=>clearTimeout(idle));
    child.on("error",e=>{keep(`worker start error ${e?.code??""}`);clearTimeout(idle);failWith("worker",null)});
    child.stdin.on("error",e=>keep(`worker input error ${e?.code??""}`));
    child.stderr.setEncoding("utf8").on("data",chunk=>{
      errBuf+=chunk;if(errBuf.length>16384)errBuf=errBuf.slice(-16384);
      const parts=errBuf.split(/\r?\n/);errBuf=parts.pop();for(const line of parts)keep(line);
    });
    child.stdout.setEncoding("utf8").on("data",chunk=>{
      buf+=chunk;watch();
      while(buf.includes("\n")){
        const idx=buf.indexOf("\n"),line=buf.slice(0,idx).replace(/^\uFEFF/,"");buf=buf.slice(idx+1);
        if(!line.trim())continue;
        try{const msg=JSON.parse(line);if(msg.progress)onProgress(msg.progress);
          if(msg.result)result=msg.result;if(msg.error&&!error)error=msg.error;
        }catch{keep(`worker unexpected output: ${line.slice(0,120)}`);if(!error)error="worker"}
      }
    });
    child.on("close",code=>{if(errBuf)keep(errBuf);code===0&&result&&!error?done(resolve,result):failWith(error,code)});
    child.stdin.end(JSON.stringify(input));
  });
}
const freeBytes=folder=>{const info=fs.statfsSync(path.parse(folder).root);return info.bavail*info.bsize};
function createActivation({root,runtime,app,dialog,safeStorage,ready,start,stop=async()=>{},paired,allowed=lock.planAActivationAllowedFor,switchReleased=lock.finalSwitchReleased,
  worker=executeWorker,disks=createDiskReader(),free=freeBytes,systemRoot=process.env.SystemRoot,now=Date.now,provision,log=()=>{},
  onLocalSession=()=>{}}){
  const exe=path.join(runtime,"provisioner","HouseMix.OfflineFirst.Provisioner.exe");
  const tools=path.join(runtime,"tools"),profileFile=path.join(root,"plan-a.bin");
  // A change scheduled by the operator: only a reminder; the switch itself still asks for the
  // password and the native confirmation at that time.
  const scheduleFile=path.join(root,"plan-a-schedule.json");
  const readSchedule=owner=>{try{const v=JSON.parse(fs.readFileSync(scheduleFile,"utf8"));return v.owner===owner&&Number.isFinite(v.at)?v:null}catch{return null}};
  const selected={},progress={};
  // Emergency package chosen on this screen (no cloud): path, key and who it belongs to. Kept in memory only.
  let pkg=null;
  // Whether the local password already exists, read from the database itself (true/false); unknown until it answers.
  const passwordKnown={},passwordAsked={};
  let busy=false,controller=null,cancellable=false;
  // Every long operation reports into one record the wizard turns into a progress panel.
  const begin=(owner,operation)=>{const at=now();progress[owner]={operation,phase:operation==="move"?"move-check":"source",startedAt:at,updatedAt:at};};
  const finish=(owner,value)=>{progress[owner]={...progress[owner],...value,finishedAt:now(),updatedAt:now()};};
  // PostgreSQL may take up to 90 s to start or recover; the server is waited for as long as the supervisor waits (160 s).
  async function resume(){
    void start();
    const until=Date.now()+START_WAIT_MS;
    while(!(ready()&&await healthy())&&Date.now()<until)await delay(1000);
    ensure(ready()&&await healthy(),"runtime");
  }
  async function passwordState(owner,password){
    const result=await worker(exe,password===undefined?{action:"password",owner}:{action:"password",owner,password},()=>{},60000);
    ensure(result&&typeof result.exists==="boolean","worker");
    passwordKnown[owner]=result.exists;
    return result;
  }
  async function inventory(){
    const result=await worker(exe,{action:"inventory"},()=>{});
    ensure(result?.counts&&typeof result.counts==="object","worker");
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
  // Once per computer: images that came in the copy but were left without a link (online addresses ending in "?t=…").
  async function relinkMedia(){
    const done=path.join(root,"media-relink-2.json");
    if(fs.existsSync(done)||!fs.existsSync(profileFile))return null;
    const saved=load(),s=stateOf(root);
    if(!saved?.archiveId||!s.media)return null;
    for(const until=Date.now()+180000;!(ready()&&await healthy())&&Date.now()<until;)await delay(2000);
    if(busy||!ready())return null;
    const r=await worker(exe,{action:"relink-media",owner:saved.owner,station:s.config?.station,deviceId:saved.deviceId,
      deviceKey:saved.deviceKey,media:s.media,archiveId:saved.archiveId},()=>{},600000);
    log(`station images linked records=${r.records} images=${r.images} missing=${r.missing} ${Object.entries(r.domains).map(([k,n])=>k+"="+n).join(" ")}`);
    fs.writeFileSync(done,JSON.stringify({records:r.records,images:r.images,missing:r.missing}));
    return r;
  }
  async function status(owner,email){
    const s=stateOf(root),bound=!s.config||s.config.owner===owner;
    const active=bound&&fs.existsSync(profileFile);
    const ok=s.state==="prepared"&&ready()&&await healthy();
    const fixed=bound?(await disks()).filter(usable):[];
    // New installations default to the fixed disk with the most free space.
    if(bound&&s.state==="new"&&!selected[owner]?.database&&!selected[owner]?.chosen){
      const suggestion=suggestStorage(fixed,systemRoot);
      if(suggestion&&!fs.existsSync(suggestion.database)&&!fs.existsSync(suggestion.media))
        selected[owner]={...selected[owner],database:suggestion.database,media:selected[owner]?.media||suggestion.media,suggested:true};
    }
    // Asked once while the server answers (again after 30 s if the question failed), never during a long operation.
    if(bound&&ok&&!busy&&passwordKnown[owner]===undefined&&!(now()-(passwordAsked[owner]??-Infinity)<30000)){
      passwordAsked[owner]=now();
      try{await passwordState(owner)}catch{}
    }
    const where=selected[owner]?.database||s.database;
    return {password:s.state==="new"?false:s.state==="prepared"?passwordKnown[owner]??null:null,disks:fixed,recommended:suggestStorage(fixed,systemRoot)?.drive||driveOf(s.database)||null,chosenDrive:bound?driveOf(where):null,
      schedule:bound?readSchedule(owner):null,minFree:MIN_FREE_BYTES,canMove:bound&&s.state==="prepared"&&!active&&!paired(),cancellable:busy&&cancellable,
      state:!bound||paired()?"other":s.state,api:!!ok,lan:!!ok&&s.certificate&&await lanReady(root),certificate:s.certificate,
      suggested:!!selected[owner]?.suggested,database:bound?(selected[owner]?.database||s.database):"",media:bound?(selected[owner]?.media||s.media):"",
      locked:!!s.config,active,busy,progress:progress[owner],
      // Copying the data here is open to every station; the final switch only where it was released.
      activationAllowed:true,switchAllowed:switchReleased()&&allowed(email)};
  }
  // The package key is checked later ("Esqueci a senha local") against this hash; the key itself is never stored.
  const keyCheckFile=path.join(root,"package-key-check.json");
  const accountFile=path.join(root,"local-account.json");
  // The station e-mail shown already filled on the login screen (not secret: it is the station's login).
  async function stationEmail(owner){
    try{const v=JSON.parse(fs.readFileSync(accountFile,"utf8"));if(v.owner===owner&&typeof v.email==="string")return v.email}catch{}
    if(!(ready()&&await healthy()))return null;
    try{
      const r=await worker(exe,{action:"local-email",owner},()=>{},30000);
      if(typeof r?.email==="string"){fs.writeFileSync(accountFile,JSON.stringify({owner,email:r.email}));return r.email}
    }catch(e){log(`local account email unavailable ${e.message}`)}
    return null;
  }
  const normalizeKey=key=>String(key??"").toUpperCase().replace(/[^A-Z0-9]/g,"");
  const keyHash=(key,salt)=>crypto.scryptSync(normalizeKey(key),Buffer.from(salt,"hex"),32).toString("hex");
  function saveKeyCheck(owner,key){
    const salt=crypto.randomBytes(16).toString("hex");
    fs.writeFileSync(keyCheckFile,JSON.stringify({owner,salt,hash:keyHash(key,salt)}));
  }
  // One local login (House Mix login screen, or right after the package load). Only the reason is logged.
  async function localLogin(email,password){
    const s=stateOf(root),owner=s.config?.owner;
    ensure(owner&&fs.existsSync(profileFile),"runtime");
    // Opened a moment ago: the local database may still be starting. The login waits for it.
    for(const until=Date.now()+90000;!(ready()&&await healthy())&&Date.now()<until;)await delay(1000);
    ensure(ready()&&await healthy(),"runtime");
    ensure(typeof email==="string"&&typeof password==="string"&&password.length<=256,"local-login");
    const result=await worker(exe,{action:"local-login",owner,email,password},()=>{},60000);
    if(!result?.ok){
      log(`local login failed reason=${String(result?.reason??"unknown").replace(/[^a-z_]/g,"")}`);
      throw Error(result?.locked?"local-login-locked":"local-login");
    }
    log("local login ok");
    try{fs.writeFileSync(accountFile,JSON.stringify({owner,email:result.email}))}catch{}
    onLocalSession({resume:result.resume,email:result.email});
    return {ok:true,email:result.email};
  }
  // First access of a new station: the person already chose everything in the screens, so no box asks again. "sure" exists
  // only inside this file: nothing that comes from a screen can carry it.
  const sure=Symbol("sure");
  async function create({owner,station,name,email,password}){
    ensure(!busy&&stateOf(root).state!=="partial","existing");
    const {writeEmptyPackage,newPackageKey}=require(path.join(tools,"emergency-package.cjs"));
    const key=newPackageKey(),file=path.join(os.tmpdir(),"housemix-"+crypto.randomUUID()+".hmpkg");
    try{
      await writeEmptyPackage(file,{owner,station,name,email,key});
      pkg={path:file,key,identity:{owner,station,name,email,backupAt:new Date(now()).toISOString()}};
      for(const [action,phase] of [["start","verified"],["activate","active"]]){
        await handle(null,action,{owner,package:true,password,[sure]:true});
        if(progress[owner]?.phase!==phase)throw Error(progress[owner]?.reason??"worker");
      }
    }finally{pkg=null;fs.rmSync(file,{force:true});}
  }
  // A new provisional password made by the master for this station (the desktop asked Nexo's site first).
  async function setPassword(owner,password){
    ensure(!busy&&stateOf(root).config?.owner===owner&&fs.existsSync(profileFile),"identity");
    ensure(ready()&&await healthy(),"runtime");
    await worker(exe,{action:"reset-password",owner,password},()=>{},60000);
    log("local password renewed by the station access");
  }
  async function handle(win,action,args){
    if(action==="local-login"){ensure(!busy,"busy");return localLogin(args?.email,args?.password);}
    if(action==="local-account"){
      const s=stateOf(root);
      const available=!!s.config?.owner&&fs.existsSync(profileFile);
      return {available,keyCheck:fs.existsSync(keyCheckFile),email:available?await stationEmail(s.config.owner):null};
    }
    if(action==="reset-password"){
      // "Esqueci a senha local": the package key proves who is asking; only the local password changes.
      ensure(!busy,"busy");
      const s=stateOf(root),owner=s.config?.owner;
      ensure(owner&&fs.existsSync(profileFile),"identity");
      ensure(typeof args?.password==="string"&&args.password.length>=10&&args.password.length<=128,"password");
      let check=null;try{check=JSON.parse(fs.readFileSync(keyCheckFile,"utf8"))}catch{}
      if(check){
        const ok=check.owner===owner&&crypto.timingSafeEqual(Buffer.from(keyHash(args.key,check.salt),"hex"),Buffer.from(check.hash,"hex"));
        if(!ok){log("local password reset refused reason=package_key");throw Error("package-key");}
      }else{
        // Loaded by 1.0.118 (no key check saved yet): the package file itself checks the key.
        ensure(pkg?.path,"package");
        const {readPackageIdentity}=require(path.join(tools,"emergency-package.cjs"));
        let id;
        try{id=await readPackageIdentity(pkg.path,String(args?.key??""))}
        catch(e){log("local password reset refused reason=package_key");throw Error(/^package(-key|-format)?$/.test(e.message)?e.message:"package")}
        ensure(id.owner===owner,"package");
        saveKeyCheck(owner,args.key);
      }
      ensure(ready()&&await healthy(),"runtime");
      await worker(exe,{action:"reset-password",owner,password:args.password},()=>{},60000);
      log("local password reset ok");
      return {ok:true};
    }
    // Before any identity: choose the package file, then check its key (who it belongs to, the backup date).
    if(action==="package-choose"){
      ensure(!busy,"busy");
      const choice=await dialog.showOpenDialog(win,{title:"Pacote da rádio",properties:["openFile"],filters:[{name:"Pacote do House Mix",extensions:["hmpkg"]}]});
      if(choice.canceled)return null;
      pkg={path:choice.filePaths[0]};
      return {file:path.basename(pkg.path)};
    }
    if(action==="package-unlock"){
      ensure(pkg?.path&&!busy,"package");
      const {readPackageIdentity}=require(path.join(tools,"emergency-package.cjs"));
      let id;
      try{id=await readPackageIdentity(pkg.path,String(args?.key??""))}
      catch(e){throw Error(/^package(-key|-format)?$/.test(e.message)?e.message:"package")}
      pkg={path:pkg.path,key:String(args.key),identity:id};
      return {owner:id.owner,name:id.name,backupAt:id.backupAt,counts:id.counts};
    }
    const owner=args?.owner;
    const fromPackage=args?.package===true;
    if(fromPackage)ensure(pkg?.identity?.owner===owner,"package");
    ensure(typeof owner==="string"&&/^[0-9a-f-]{36}$/.test(owner),"identity");
    if(action==="status")return status(owner,args?.email);
    // Cancelling only stops local work: the cloud is read, never written.
    if(action==="cancel"){if(busy&&cancellable)controller?.abort();return;}
    if(action==="schedule"||action==="unschedule"){
      ensure(stateOf(root).config?.owner===owner,"identity");
      if(action==="unschedule"){fs.rmSync(scheduleFile,{force:true});return;}
      ensure(switchReleased(),"locked");
      const at=Number(args?.at);
      ensure(Number.isFinite(at)&&at>now()&&at<now()+30*864e5,"schedule");
      fs.writeFileSync(scheduleFile+".tmp",JSON.stringify({owner,at}));fs.renameSync(scheduleFile+".tmp",scheduleFile);
      return;
    }
    // Loading a package: a computer that already opens in local mode has the station's data (said on screen).
    const packageStart=fromPackage&&action==="start";
    ensure(!busy&&!paired()&&(packageStart||!fs.existsSync(profileFile)),"busy");
    busy=true;controller=new AbortController();cancellable=false;
    try{
      if(packageStart)ensure(!fs.existsSync(profileFile),"package-existing");
      let s=stateOf(root);const device=identity();
      // An older local database (1.0.112 to 1.0.117) is checked below for the package; nothing is refused here.
      if(!packageStart){
        ensure(!s.config||s.config.owner===owner&&s.config.deviceId===device.deviceId,"existing");
        ensure(s.state!=="partial","partial");
      }
      if(action==="choose"){
        // One click on a disk card: the default folders on that disk.
        ensure(!s.config&&s.state==="new","existing");
        const disk=(await disks()).find(d=>d.drive===args?.drive);
        ensure(disk&&usable(disk),"space");
        const where=storageOn(disk.drive,systemRoot,root);
        ensure(where.database===root||!fs.existsSync(where.database)&&!fs.existsSync(where.media),"existing");
        selected[owner]=where.database===root?{suggested:false,chosen:disk.drive}:{database:where.database,media:where.media,suggested:true};
        return;
      }
      if(["database","media"].includes(action)){
        ensure(!s.config&&(action==="media"||s.state==="new"),"existing");
        const choice=await dialog.showOpenDialog(win,{title:action==="database"?"Pasta do PostgreSQL":"Pasta das mídias",properties:["openDirectory","createDirectory"]});
        if(choice.canceled)return;
        const folder=choice.filePaths[0];
        ensure(/^[a-z]:\\/i.test(folder)&&fs.realpathSync.native(folder).toLowerCase()===folder.toLowerCase()&&!isCloudFolder(folder),"path");
        ensure(free(folder)>=MIN_FREE_BYTES,"space");
        const dir=path.join(folder,action==="database"?"HouseMix-Dados":"HouseMix-Midias");
        ensure(!fs.existsSync(dir),"existing");
        selected[owner]={...selected[owner],[action]:dir,suggested:false};
        return;
      }
      if(action==="move"){
        ensure(s.state==="prepared"&&ready()&&await healthy(),"runtime");
        let destination;
        if(args?.drive){
          // A disk card: the default folder on that disk, same checks as a picked folder.
          const disk=(await disks()).find(d=>d.drive===args.drive);
          ensure(disk&&usable(disk)&&disk.drive!==driveOf(s.database),"space");
          destination=path.join(disk.drive+"\\","HouseMix","HouseMix-Dados");
        }else{
          const choice=await dialog.showOpenDialog(win,{title:"Nova pasta do banco local",properties:["openDirectory","createDirectory"]});
          if(choice.canceled)return;
          const folder=choice.filePaths[0];
          ensure(/^[a-z]:\\/i.test(folder)&&fs.realpathSync.native(folder).toLowerCase()===folder.toLowerCase()&&!isCloudFolder(folder),"path");
          destination=path.join(folder,"HouseMix-Dados");
        }
        ensure(!fs.existsSync(destination),"existing");
        const confirmation=await dialog.showMessageBox(win,{type:"question",defaultId:0,cancelId:0,
          message:"Mover o banco local para "+destination+"?",
          detail:"O PostgreSQL local fica parado durante a cópia. A pasta atual só é apagada depois que a cópia for conferida arquivo por arquivo e o banco abrir no novo local com as mesmas contagens. Nada é alterado no Supabase.",
          buttons:["Cancelar","Mover banco"]});
        if(confirmation.response!==1)return;
        if(args?.drive)fs.mkdirSync(path.dirname(destination),{recursive:true});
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
      ensure(["prepare","import","activate","lan","start"].includes(action),"identity");
      // From the package nothing is asked to the cloud: the identity is the package's, on this computer.
      let cloud,identityData;
      if(fromPackage){
        cloud={owner,deviceId:device.deviceId,package:{path:pkg.path,key:pkg.key}};
        identityData={owner,deviceId:device.deviceId,station:pkg.identity.station,name:pkg.identity.name,email:pkg.identity.email};
      }else{
        const {cloudReader}=require(path.join(tools,"activation-cloud.cjs"));
        cloud={...JSON.parse(fs.readFileSync(path.join(tools,"cloud.json"),"utf8")),owner,deviceId:device.deviceId,accessToken:args.token};
        identityData=await cloudReader(cloud).identify();
      }
      if(!packageStart)ensure(!s.config||s.config.station===identityData.station,"station");
      const update=msg=>{progress[owner]={...progress[owner],...msg,updatedAt:now()}};
      const before=progress[owner];
      if(action==="activate"){
        // The allow list is checked against the e-mail confirmed by the cloud token.
        // The final switch is open to every station through its emergency package; the person confirms it below.
        ensure(fromPackage||allowed(identityData.email),"locked");
        ensure(before?.phase==="verified","review");
      }
      const backupDate=fromPackage?new Date(pkg.identity.backupAt).toLocaleString("pt-BR"):"";
      const confirmation=args[sure]?{response:1}:await dialog.showMessageBox(win,{type:"question",defaultId:0,cancelId:0,
        message:identityData.name+" • "+device.deviceName,
        detail:fromPackage?{start:"Carregar neste computador os dados da rádio do backup de "+backupDate+"? Nada é enviado à internet e nada é apagado.",
          activate:"Abrir o House Mix no modo local neste computador? Tudo o que for alterado fica registrado aqui para enviar à nuvem depois."}[action]:{prepare:"Preparar o PostgreSQL neste computador? A operação continuará online.",
          import:"Importar a cópia local com a conta autenticada? O Supabase continuará ativo.",
          start:"Copiar os dados da rádio para este computador? O House Mix continua usando a internet até a mudança, e nada é apagado na nuvem.",
          activate:before?.recovered?"O Plano A já está registrado. Recuperar o perfil protegido neste computador sem repetir a importação?":"Confirmar o Plano A neste computador após nova conferência? Reinicie o HMD fora do horário ao vivo para abrir o ambiente local. Evite lançamentos simultâneos na nuvem.",
          lan:"Autorizar o pareamento na rede privada? Reinicie o HMD após preparar o certificado."}[action],
        buttons:["Cancelar",fromPackage?(action==="activate"?"Abrir no modo local":"Carregar"):action==="activate"?(before?.recovered?"Recuperar perfil":"Ativar Plano A"):action==="start"?"Começar":"Continuar"]});
      if(fromPackage)ensure(["start","activate"].includes(action),"identity");
      if(confirmation.response!==1)return;
      ensure(safeStorage.isEncryptionAvailable(),"runtime");
      // The same package loaded here before (closed before "Abrir no modo local"): the load simply continues.
      let again=false;
      if(packageStart&&s.state!=="new"){
        // A local database already prepared on this computer. With the station's data: nothing is replaced.
        // Without it (only prepared, or interrupted): its folders are set aside under another name, never deleted.
        begin(owner,"start");update({phase:"prepare"});
        if(s.state==="prepared"){
          await resume();
          const counts=await inventory();
          const data=["tenant_memberships","local_operator_accounts","local_devices","housemix_local_authority",
            "housemix_imported_program_sources","housemix_imported_presenters","housemix_music_source_rows","housemix_station_media"]
            .some(table=>(counts[table]??0)>0);
          if(data){
            let mark=null;try{mark=JSON.parse(fs.readFileSync(path.join(root,"package-loaded.json"),"utf8"))}catch{}
            again=!!mark&&mark.owner===owner&&mark.station===pkg.identity.station&&mark.backupAt===pkg.identity.backupAt;
            ensure(again,"package-existing");
          }
        }
      }
      if(packageStart&&s.state!=="new"&&!again){
        await stop();
        // A PostgreSQL left running by an older House Mix (closed by force) still holds the folder: stopped normally.
        const data=path.join(s.database,"managed-postgres","data");
        if(fs.existsSync(path.join(data,"postmaster.pid")))
          await run(path.join(runtime,"postgres","bin","pg_ctl.exe"),["stop","-D",data,"-m","fast","-w","-t","60"],{windowsHide:true,timeout:90000}).catch(()=>{});
        const stamp=new Date(now()).toISOString().replace(/\D/g,"").slice(0,14);
        const folders=[...new Set([root,s.database,s.media].filter(f=>f&&fs.existsSync(f)&&!f.startsWith(root+path.sep)))];
        for(const folder of folders){
          const aside=folder+".anterior-"+stamp;
          ensure(!fs.existsSync(aside),"existing");
          let moved=false;
          for(let i=0;i<30&&!moved;i++){try{fs.renameSync(folder,aside);moved=true}catch{await delay(1000)}}
          ensure(moved,"running");
          log(`package: older local folder set aside ${folder} -> ${aside}`);
        }
        s=stateOf(root);
        ensure(s.state==="new","existing");
      }
      // "Começar": one confirmation, then prepare (when needed), start the server, import and verify.
      if(action==="start"){
        ensure(typeof args.password==="string"&&args.password.length>=10&&args.password.length<=128,"password");
        begin(owner,"start");
        if(["new","resume"].includes(s.state)){update({phase:"prepare"});await prepareStation(owner,s,identityData,device);}
        update({phase:"start-runtime"});
        await resume();
        // A wrong password stops here, before anything is downloaded or written.
        const check=await passwordState(owner,args.password);
        ensure(!check.exists||check.matches===true,"password");
      }
      if(action==="prepare"){
        ensure(["new","resume"].includes(s.state),"existing");
        begin(owner,"prepare");update({phase:"prepare"});
        const config=await prepareStation(owner,s,identityData,device);
        await resume();
        finish(owner,{phase:"ready",database:config.database,media:config.media});return;
      }
      async function prepareStation(owner,s,identityData,device){
        const {suggested:_suggested,...chosen}=selected[owner]||{};
        const config=s.config||{owner,station:identityData.station,deviceId:device.deviceId,database:s.database,media:s.media,...chosen};
        fs.mkdirSync(root,{recursive:true});
        if(!s.config){
          for(const key of ["database","media"])if(selected[owner]?.[key])fs.mkdirSync(selected[owner][key],{recursive:!!selected[owner].suggested});
          fs.writeFileSync(path.join(root,"activation-path.json"),JSON.stringify(config),{flag:"wx",flush:true});
        }
        await (provision?provision(["--managed",identityData.name]):run(exe,["--managed",identityData.name],{windowsHide:true,timeout:300000}));
        return config;
      }
      const current=stateOf(root);
      ensure(current.state==="prepared"&&ready()&&await healthy(),"runtime");
      if(action==="lan"){
        ensure(!current.certificate,"existing");
        await run(exe,["--prepare-station-lan"],{windowsHide:true,timeout:30000});
        return;
      }
      ensure(typeof args.password==="string"&&args.password.length>=10&&args.password.length<=128,"password");
      if(!current.config){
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
      if(action!=="start")begin(owner,action);
      cancellable=true;
      const result=await worker(exe,{...cloud,action:action==="start"?"import":action,label:device.deviceName,station:identityData.station,media:stateOf(root).media,
        deviceKey:secret.deviceKey,password:args.password,fingerprint:before?.fingerprint,receipt},update,WORKER_IDLE_MS,undefined,controller.signal);
      cancellable=false;
      const where={database:stateOf(root).database,media:stateOf(root).media};
      if(action==="activate"){
        save(profileFile,{...secret,...result,deviceId:device.deviceId});
        finish(owner,{...result,...where,phase:"active"});
      }else finish(owner,{...result,...where,phase:"verified"});
      if(packageStart){
        fs.writeFileSync(path.join(root,"package-loaded.json"),
          JSON.stringify({owner,station:pkg.identity.station,backupAt:pkg.identity.backupAt}));
        // The key of the empty package is known by nobody: the password comes back by Nexo's site.
        if(!args[sure])saveKeyCheck(owner,pkg.key);
      }
      // Opened in local mode from the package: signed in right away with the password just created.
      if(fromPackage&&action==="activate"){
        try{await localLogin(pkg.identity.email,args.password)}catch(e){log(`local login after package failed ${e.message}`)}
      }
      passwordKnown[owner]=true;
    }catch(e){
      const reason=/^(locked|review|station|identity|source|integrity|media|existing|path|archive|authority|partial|changed|principal|count|quota|settings|password|capacity|runtime|database|worker|incomplete|programs|cancelled|space|running|package|package-key|package-format|package-existing|local-login|local-login-locked)$/.test(e.message)?e.message:"worker";
      // The real cause goes to the local server log (and so to "Enviar diagnóstico"), never to the screen.
      log(`activation ${action} failed reason=${reason}${e.exitCode!=null?` exit=${e.exitCode}`:""}`);
      for(const line of e.diagnostics??[])log(`activation cause ${line}`);
      // Choosing where to save is not an operation: the reason goes back to the screen, the last progress stays.
      if(["choose","database","media"].includes(action))throw Error(reason);
      progress[owner]={...progress[owner],phase:reason==="cancelled"?"cancelled":"failed",reason,finishedAt:now(),updatedAt:now()};
    }finally{busy=false;cancellable=false;controller=null}
  }
  return {load,handle,status,create,setPassword,relinkMedia,isBusy:()=>busy};
}
module.exports={createActivation,stateOf,sessionEnv,executeWorker};
