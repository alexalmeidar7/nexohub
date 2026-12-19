import {nextAccess} from "./access-remote.mjs";
import {createHash,createCipheriv,createDecipheriv,randomBytes,sign,verify,randomUUID} from "node:crypto";
import {readFile,link,writeFile,unlink,mkdir,lstat,readdir} from "node:fs/promises";
import {join,isAbsolute} from "node:path";
import {hashOperatorPassword,normalizeOperatorEmail} from "./local-operator-password.mjs";

const check=(ok,msg="invalid_access_event")=>{if(!ok)throw Error(msg)};
const bytes=x=>Buffer.from(JSON.stringify(x));
const digest=x=>createHash("sha256").update(bytes(x)).digest("hex");
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const subjectPattern=/^[a-zA-Z0-9_.:@-]{1,160}$/;
const roles=["admin","operator","viewer"];
export const modules=["programs","scripts","music","interactivity","commercial","studio","administration","backup","calendar"];
function validate(value){
  check(["license","create","reset","block","unblock","permissions","revoke"].includes(value.kind));
  if(value.kind==="license"){
    check(typeof value.enabled==="boolean"&&(value.until===null||
      typeof value.until==="string"&&Number.isFinite(Date.parse(value.until))&&new Date(value.until).toISOString()===value.until));
  }else check(subjectPattern.test(value.subject)&&typeof value.subject==="string");
  if(["license","create","permissions"].includes(value.kind)){
    check(Array.isArray(value.modules)&&value.modules.every(x=>modules.includes(x))&&new Set(value.modules).size===value.modules.length);
    if(value.kind!=="license")check(roles.includes(value.role));
  }
  if(value.kind==="create")check(normalizeOperatorEmail(value.email)===value.email);
  if(["create","reset"].includes(value.kind))check(/^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{64}$/.test(value.verifier));
}
export async function prepareChange(input){
  const {kind,subject,email,password,modules,role,enabled,until}=input;
  const change={kind,subject,modules,role,enabled,until};
  if(kind==="create")change.email=normalizeOperatorEmail(email);
  if(kind==="create"||kind==="reset")change.verifier=await hashOperatorPassword(password);
  validate(change);
  return change;
}
function scope(config){
  check(uuid.test(config.tenant)&&/^[a-f0-9]{64}$/.test(config.key)&&isAbsolute(config.directory),"invalid_access_scope");
  return join(config.directory,config.tenant);
}
function open(config,packet){
  const {tenant,revision,previous,iv,body,tag,signature}=packet;
  check(tenant===config.tenant&&Number.isSafeInteger(revision)&&revision>0&&/^[a-f0-9]{64}$/.test(previous));
  const header=["hm-access-1",tenant,revision,previous];
  check(verify(null,bytes([...header,iv,body,tag]),config.publicKey,Buffer.from(signature,"base64url")),"access_signature");
  const cipher=createDecipheriv("aes-256-gcm",Buffer.from(config.key,"hex"),Buffer.from(iv,"base64url"));
  cipher.setAAD(bytes(header));cipher.setAuthTag(Buffer.from(tag,"base64url"));
  const value=JSON.parse(Buffer.concat([cipher.update(Buffer.from(body,"base64url")),cipher.final()]));
  validate(value);
  return value;
}
async function load(config,n){
  const file=join(scope(config),n+".json");
  const st=await lstat(file);
  check(st.isFile()&&st.size<=16384,"invalid_access_file");
  return JSON.parse(await readFile(file,"utf8"));
}
export const genesis="0".repeat(64);
export async function journalStatus(config,includeDirectory=false){
  const accounts=new Map();
  let license=null;
  const names=await readdir(scope(config)).catch(e=>{if(e.code==="ENOENT")return [];throw e});
  const count=names.filter(name=>/^[1-9][0-9]*\.json$/.test(name)).length;
  let previous=genesis;
  for(let n=1;n<=count;n++){
    const packet=await load(config,n);
    const event=open(config,packet);
    check(packet.revision===n&&packet.previous===previous&&(n>1||event.kind==="license"),"access_conflict");
    if(includeDirectory){
      const {kind,subject,email,role,modules,enabled,until}=event;
      if(kind==="license")license={enabled,modules,until};
      else{
        const row=accounts.get(subject)??{subject};
        if(kind==="create")Object.assign(row,{email,blocked:false});
        if(kind==="create"||kind==="permissions")Object.assign(row,{role,modules});
        if(kind==="block"||kind==="unblock")row.blocked=kind==="block";
        accounts.set(subject,row);
      }
    }
    previous=digest(packet);
  }
  return {revision:count,digest:previous,...(includeDirectory?{license,accounts:[...accounts.values()]}:{})};
}
export async function issue(config,privateKey,change,revision,previous){
  const dir=scope(config);validate(change);
  check(Number.isSafeInteger(revision)&&revision>0);
  if(revision===1)check(previous===genesis&&change.kind==="license","license_required");
  else{
    const last=await load(config,revision-1);open(config,last);
    check(last.revision===revision-1&&digest(last)===previous,"access_conflict");
  }
  const nonce=randomBytes(12),iv=nonce.toString("base64url");
  const header=["hm-access-1",config.tenant,revision,previous];
  const cipher=createCipheriv("aes-256-gcm",Buffer.from(config.key,"hex"),nonce);
  cipher.setAAD(bytes(header));
  const body=Buffer.concat([cipher.update(bytes(change)),cipher.final()]).toString("base64url");
  const tag=cipher.getAuthTag().toString("base64url");
  const signature=sign(null,bytes([...header,iv,body,tag]),privateKey).toString("base64url");
  const packet={tenant:config.tenant,revision,previous,iv,body,tag,signature};
  open(config,packet);
  return publishPacket(dir,packet);
}
async function publishPacket(dir,packet){
  const {revision}=packet;
  await mkdir(dir,{recursive:true,mode:0o700});
  const temp=join(dir,randomUUID()+".tmp");
  await writeFile(temp,bytes(packet),{flag:"wx",mode:0o600,flush:true});
  try{await link(temp,join(dir,revision+".json"));}
  finally{await unlink(temp);}
  return {revision,digest:digest(packet)};
}
export async function cursor(db,tenant){
  const [row]=await db`SELECT revision::text,digest FROM housemix_access_log WHERE tenant_id=${tenant} ORDER BY housemix_access_log.revision DESC LIMIT 1`;
  return {revision:Number(row?.revision??0),digest:row?.digest??genesis};
}
export async function applyAccess(db,config,packet){
  scope(config);
  const v=open(config,packet),t=config.tenant,n=packet.revision,id=v.kind==="license"?"":v.subject;
  return db.begin(async tx=>{
    const [tenant]=await tx`SELECT id FROM tenants WHERE id=${t} AND status='active' FOR UPDATE`;
    check(tenant,"unknown_tenant");
    const [authority]=await tx`SELECT plan,frozen FROM housemix_local_authority WHERE tenant_id=${t} FOR SHARE`;
    check(authority&&!authority.frozen&&authority.plan===config.plan,"not_authority");
    const head=await cursor(tx,t),sum=digest(packet);
    if(n===head.revision&&sum===head.digest)return false;
    check(n===head.revision+1&&packet.previous===head.digest&&
      (head.revision||v.kind==="license"),"access_conflict");
    const [existing]=await tx`SELECT role FROM local_operator_accounts WHERE tenant_id=${t} AND user_subject=${id} FOR UPDATE`;
    if(id)check(v.kind==="create"?!existing:!!existing,"access_subject_conflict");
    if(v.kind==="permissions")check(existing.role!=="owner","owner_role_immutable");
    await tx`INSERT INTO housemix_access_log(tenant_id,revision,digest,event_kind) VALUES(${t},${n},${sum},${v.kind})`;
    if(v.kind==="create"){
      await tx`INSERT INTO tenant_memberships(tenant_id,user_subject,role) VALUES(${t},${id},${v.role})`;
      await tx`INSERT INTO local_operator_accounts(tenant_id,user_subject,role,email,password_verifier)
        VALUES(${t},${id},${v.role},${v.email},${v.verifier})`;
    }else if(v.kind==="permissions"){
      await tx`UPDATE tenant_memberships SET role=${v.role} WHERE tenant_id=${t} AND user_subject=${id}`;
      await tx`UPDATE local_operator_accounts SET role=${v.role},updated_at=now() WHERE tenant_id=${t} AND user_subject=${id}`;
    }else if(v.kind==="reset"){
      await tx`UPDATE local_operator_accounts SET password_verifier=${v.verifier},failed_attempts=0,locked_until=NULL,updated_at=now()
        WHERE tenant_id=${t} AND user_subject=${id}`;
    }else if(["block","unblock"].includes(v.kind)){
      await tx`UPDATE local_operator_accounts SET status=${v.kind==="block"?"disabled":"active"},updated_at=now()
        WHERE tenant_id=${t} AND user_subject=${id}`;
    }
    if(["license","create","permissions"].includes(v.kind)){
      await tx`INSERT INTO housemix_access_policy(tenant_id,user_subject,modules,valid_until,enabled,revision)
        VALUES(${t},${id},${tx.array(v.modules)}::text[],${id?null:v.until},${id?true:v.enabled},${n})
        ON CONFLICT(tenant_id,user_subject) DO UPDATE SET modules=excluded.modules,valid_until=excluded.valid_until,
        enabled=excluded.enabled,revision=excluded.revision`;
    }
    await tx`UPDATE local_operator_sessions SET revoked_at=now() WHERE tenant_id=${t} AND revoked_at IS NULL
      AND (${id}='' OR user_subject=${id})`;
    return true;
  });
}
export async function reconcileAccess(db,config){
  const head=await cursor(db,config.tenant);
  if(head.revision)check(digest(await load(config,head.revision))===head.digest,"access_conflict");
  let previous=head.digest;
  let n=head.revision+1;
  for(;n<=head.revision+100;n++){
    let packet;
    try{packet=await load(config,n)}catch(e){
      if(e.code!=="ENOENT")throw e;
      if(!config.remote)break;
      packet=await nextAccess(config.remote,{revision:n-1,digest:previous});
      if(!packet)break;
      check(packet.revision===n&&packet.previous===previous&&Object.keys(packet).length===7,"access_conflict");
      open(config,packet);
      await publishPacket(scope(config),packet);
    }
    check(packet.revision===n,"access_conflict");
    await applyAccess(db,config,packet);
    previous=digest(packet);
  }
  return n-head.revision-1;
}
export function startAccessSync(db,env,observe=()=>{}){
  const file=env.HOUSEMIX_ACCESS_CONFIG;
  if(!file)return ()=>{};
  const password=env.HOUSEMIX_ACCESS_UNLOCK;
  delete env.HOUSEMIX_ACCESS_UNLOCK;
  let timer,closed=false,delay=1000,config;
  async function run(){
    try{
      if(!config){
        const {unlock}=await import("./credential-vault.mjs");
        config=await unlock(file,password,"hm-station-1");
      }
      scope(config);
      check(!env.HOUSEMIX_ACCESS_TENANT||env.HOUSEMIX_ACCESS_TENANT===config.tenant,"invalid_access_scope");
      config.plan=env.HOUSEMIX_AUTHORITY_PLAN||"A";
      const count=await reconcileAccess(db,config);
      observe(config.tenant,{state:count===100?"receiving":"checked",at:new Date().toISOString()});
      delay=count===100?100:15000;
    }catch{
      delay=Math.min(delay*2,300000);
      const id=env.HOUSEMIX_ACCESS_TENANT||config?.tenant;
      if(id)observe(id,{state:"failed",at:new Date().toISOString()});
      console.warn("HOUSEMIX_ACCESS_SYNC_PENDING");
    }
    if(!closed){timer=setTimeout(run,delay);timer.unref();}
  }
  void run();
  return ()=>{closed=true;clearTimeout(timer)};
}
