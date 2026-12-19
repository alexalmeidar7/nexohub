import {createHmac,createPrivateKey,randomUUID,sign,verify,timingSafeEqual} from "node:crypto";
import {readFile,open,rename,unlink} from "node:fs/promises";
import {isAbsolute,join} from "node:path";

const bytes=p=>Buffer.from(JSON.stringify(["housemix-evidence-v1",p]));
const tag=(key,email)=>createHmac("sha256",key).update("nexo-owner-v1\n"+email.trim().toLowerCase()).digest("hex");
const fresh=(stamp,now,ttl)=>Number.isSafeInteger(stamp)&&stamp<=now+2000&&now-stamp<ttl;
function keyOf(raw){
  if(!/^[a-f0-9]{64}$/i.test(raw.trim()))throw Error("invalid_stream_key");
  return Buffer.from(raw.trim(),"hex");
}
export function verifyEvidence(packet,key,plan){
  const p=packet?.data;
  if(!p||p.plan!==plan||!Array.isArray(p.owners)||!p.owners.every(x=>/^[a-f0-9]{64}$/.test(x))||
    !verify(null,bytes(p),key,Buffer.from(packet.signature,"base64url")))throw Error("invalid_evidence");
  return p;
}
export function evidencePublisher(db,env,keys){
  const directory=env.NEXO_BACKUP_EVIDENCE_DIR,plan=env.HOUSEMIX_AUTHORITY_PLAN;
  if(!directory)return null;
  let served=null,timer,closed=false,identity;
  async function publish(){
    if(!["A","B","C"].includes(plan)||!isAbsolute(directory)||(!keys&&![env.NEXO_BACKUP_STREAM_KEY_FILE,env.NEXO_BACKUP_SIGNING_KEY_FILE].every(p=>p&&isAbsolute(p))))
      throw Error("invalid_evidence_settings");
    const privateKey=createPrivateKey(keys?.privateKey??await readFile(env.NEXO_BACKUP_SIGNING_KEY_FILE));
    if(privateKey.asymmetricKeyType!=="ed25519")throw Error("invalid_signing_key");
    const rows=await db`SELECT t.id,t.slug,i.source_owner_id,a.plan,a.epoch::text,a.frozen,
      ARRAY(SELECT email FROM local_operator_accounts WHERE tenant_id=t.id AND status='active' AND role='owner') AS owners
      FROM tenants t JOIN housemix_station_imports i ON i.tenant_id=t.id
      JOIN housemix_local_authority a ON a.tenant_id=t.id WHERE t.status='active' LIMIT 2`;
    const row=rows[0];
    if(rows.length!==1||row.slug!==env.NEXO_BACKUP_SLUG||
      keys&&(keys.tenant!==row.id||keys.owner!==row.source_owner_id||plan!=="A"))throw Error("invalid_station");
    const active=row.plan===plan&&!row.frozen;
    identity=active?{tenant:row.id,epoch:row.epoch}:null;
    const key=keyOf(keys?.streamKey??await readFile(env.NEXO_BACKUP_STREAM_KEY_FILE,"utf8"));
    const owners=plan==="A"?row.owners.map(email=>tag(key,email)):[];
    key.fill(0);
    const data={tenantId:row.id,slug:row.slug,ownerId:row.source_owner_id,plan,epoch:row.epoch,
      issuedAt:Date.now(),active,owners,servedAt:active&&served?.epoch===row.epoch?served.at:null};
    const packet={data,signature:sign(null,bytes(data),privateKey).toString("base64url")};
    const path=join(directory,plan+".json"),tmp=path+"."+randomUUID()+".tmp";
    const f=await open(tmp,"wx",0o600);
    try{
      try{await f.writeFile(JSON.stringify(packet));await f.sync();}finally{await f.close();}
      await rename(tmp,path);
    }finally{await unlink(tmp).catch(()=>{});}
  }
  return {
    publish,
    observe(req,res){
      if(!identity||identity.tenant!==req.device.tenant_id||!["workstation","primary_server"].includes(req.device.device_role)||
        !/^\/v1\/(programs|music|commercial|scripts|interactivity)(\/|$)/.test(req.path)||req.path.includes("/backup-"))return;
      const epoch=identity.epoch;
      res.once("finish",()=>{
        if(req.operatorVerified&&res.statusCode>=200&&res.statusCode<300)served={at:Date.now(),epoch};
      });
    },
    start(){
      async function tick(){
        try{await publish();}catch{identity=null;console.warn("NEXO_EVIDENCE_UNAVAILABLE");}
        if(!closed){timer=setTimeout(tick,10000);timer.unref();}
      }
      void tick();
    },
    stop(){closed=true;clearTimeout(timer);}
  };
}

export function evidenceMonitor(s,limited){
  const paths=s.nexo.evidence??{},cache=new Map();
  let closed=false,timer,secret;
  async function refresh(){
    await Promise.all(["A","B","C"].map(async plan=>{
      if(!paths[plan])return;
      try{
        const p=verifyEvidence(JSON.parse(await limited(paths[plan])),s.keys[plan],plan);
        if(p.tenantId!==s.tenantId||p.slug!==s.slug||p.ownerId!==s.ownerId||!fresh(p.issuedAt,Date.now(),35000)||
          p.issuedAt<(cache.get(plan)?.issuedAt??0))throw Error("invalid_scope");
        if(plan==="A"){
          const next=keyOf(await limited(s.nexo.keyFile,256));
          secret?.fill(0);secret=next;
        }
        cache.set(plan,p);
      }catch{ /* Missing evidence expires without changing authority. */ }
    }));
  }
  async function tick(){await refresh();if(!closed){timer=setTimeout(tick,5000);timer.unref();}}
  if(Object.keys(paths).length)void tick();
  return {
    refresh,
    matches(email){
      const p=cache.get("A");
      if(!secret||!p||!fresh(p.issuedAt,Date.now(),35000))return false;
      const candidate=Buffer.from(tag(secret,email),"hex");
      return p.owners.some(x=>timingSafeEqual(candidate,Buffer.from(x,"hex")));
    },
    serving(now=Date.now()){
      const live=[...cache.values()].filter(p=>p.active&&fresh(p.issuedAt,now,35000)&&fresh(p.servedAt,now,30000));
      if(!live.length)return {state:"unknown",plan:null};
      if(live.length!==1||live[0].plan!==s.current.plan||live[0].epoch!==s.current.epoch)
        return {state:"conflict",plan:null,observed:live.map(p=>p.plan)};
      return {state:"observed",plan:live[0].plan,servedAt:live[0].servedAt};
    },
    close(){closed=true;clearTimeout(timer);secret?.fill(0);}
  };
}
