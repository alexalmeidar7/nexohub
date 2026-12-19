import {randomBytes,sign,verify,createPublicKey} from "node:crypto";
import {isAbsolute,join,relative} from "node:path";
import {realpath} from "node:fs/promises";
import {nodeFingerprint} from "./authority-control.mjs";
import {pullPoints} from "./nexo-stream.mjs";
import {evidenceMonitor} from "./nexo-evidence.mjs";

const alias=/^[A-Za-z0-9_-]{1,64}$/;
function fail(code){throw Error(code);}
export async function connectNexo({station:s,directory,adminKey,atomic,limited}){
  const config=s.nexo;
  const file=join(directory,s.tenantId+".nexo.json");
  const publicKey=createPublicKey(adminKey);
  const binding=[s.tenantId,nodeFingerprint(s.keys.A),nodeFingerprint(s.keys.B),nodeFingerprint(s.keys.C)];
  const bytes=value=>Buffer.from(JSON.stringify(["nexo-policy-v1",...binding,value]));
  let policy={revision:0,B:{enabled:false,paired:false},C:{enabled:false,paired:false}};
  try{
    const saved=JSON.parse(await limited(file));
    if(!verify(null,bytes(saved.policy),publicKey,Buffer.from(saved.signature,"base64url")))fail("invalid_policy");
    policy=saved.policy;
  }catch(e){if(e.code!=="ENOENT")throw e;}
  if(s.current.plan!=="A"&&!policy[s.current.plan]?.enabled)fail("serving_reserve_not_enabled");
  let timer,job,closed=false;
  const challenges=new Map();
  const monitor=evidenceMonitor(s,limited);
  const stats={cursor:null,sourceCursor:null,readBytes:0,writtenBytes:0,lastSuccess:null,error:null};
  const view=()=>({slug:s.slug,tenantId:s.tenantId,writer:s.current.plan,epoch:s.current.epoch,
    serving:monitor.serving(),revision:policy.revision,A:{enabled:true},B:{...policy.B,...stats,running:Boolean(job)},
    C:{...policy.C,transport:"pending"},storageIds:Object.keys(config.storage??{})});
  function schedule(ms){
    clearTimeout(timer);
    if(!closed&&policy.B.enabled&&s.current.plan==="A")timer=setTimeout(sync,ms);
    timer?.unref();
  }
  async function copy(){
    const {storageId,folder}=policy.B;
    if(!Object.hasOwn(config.storage??{},storageId)||!isAbsolute(config.source??"")||
       !isAbsolute(config.keyFile??""))fail("invalid_configuration");
    const base=config.storage[storageId];
    if(!isAbsolute(base)||relative(await realpath(base),base)!=="")fail("unsafe_storage");
    const source=await realpath(config.source);
    if(relative(source,config.source)!=="")fail("unsafe_source");
    const secret=(await limited(config.keyFile,256)).trim();
    if(!/^[0-9a-f]{64}$/i.test(secret))fail("invalid_secret");
    const key=Buffer.from(secret,"hex");
    try{
      const result=await pullPoints({source,root:join(base,folder),tenant:s.tenantId,key,budget:policy.B.budget,
        onProgress:progress=>{stats.progress=progress;}});
      stats.readBytes+=result.readBytes;stats.writtenBytes+=result.writtenBytes;
      stats.cursor=result.cursor;stats.sourceCursor=result.sourceCursor;
      stats.lastSuccess=new Date().toISOString();stats.error=null;
    }finally{key.fill(0);}
  }
  function sync(){
    if(job||closed||!policy.B.enabled||s.current.plan!=="A")return;
    if(s.busy){schedule(1000);return;}
    job=copy().catch(e=>{
      stats.error=["invalid_configuration","invalid_secret","history_conflict","invalid_receipt","source_pending",
        "content_conflict","source_rollback","unsafe_source","unsafe_storage","budget","ENOSPC"].includes(e.message)
        ?e.message:e.code==="ENOSPC"?"ENOSPC":"replication_unavailable";
    }).finally(()=>{job=null;schedule(stats.error?60000:stats.cursor!==stats.sourceCursor?1000:15000);});
  }
  async function command(input){
    const {plan,action,revision}=input;
    if(!["B","C"].includes(plan))fail("immutable_plan");
    if(revision!==policy.revision)fail("revision_conflict");
    const state=policy[plan];
    if(action==="challenge"){
      const payload=JSON.stringify(["nexo-pair-v1",s.tenantId,plan,revision,nodeFingerprint(s.keys[plan]),
        randomBytes(32).toString("base64url"),Date.now()+120000]);
      challenges.set(plan,{payload,revision,expires:Date.now()+120000});
      return {payload};
    }
    if(action==="sync"){
      if(plan!=="B"||!state.enabled||s.current.plan!=="A")fail("sync_unavailable");
      return {queued:true};
    }
    if(s.current.plan===plan||monitor.serving().observed?.includes(plan))fail("reserve_serving");
    if(plan==="B"&&job)fail("sync_busy");
    let next={...state};
    if(action==="pair"){
      const challenge=challenges.get(plan);
      challenges.delete(plan);
      if(!challenge||challenge.revision!==revision||challenge.expires<Date.now()||typeof input.signature!=="string"||
        !verify(null,Buffer.from(challenge.payload),s.keys[plan],Buffer.from(input.signature,"base64url")))fail("invalid_proof");
      next.paired=true;
    }else if(action==="configure"){
      if(state.enabled)fail("disable_first");
      if(plan==="B"){
        const {storageId,folder,budget}=input;
        if(typeof storageId!=="string"||typeof folder!=="string"||!alias.test(storageId)||!alias.test(folder)||
          !Object.hasOwn(config.storage??{},storageId)||!Number.isSafeInteger(budget)||budget<67108897||budget>2**40)
          fail("invalid_configuration");
        Object.assign(next,{storageId,folder,budget});
      }else{
        const {endpoint,credentialRef,timeoutMs}=input;
        let url;
        try{url=new URL(endpoint);}catch{fail("invalid_configuration");}
        if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||url.pathname!=="/"||
          typeof credentialRef!=="string"||!alias.test(credentialRef)||!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>60000)
          fail("invalid_configuration");
        Object.assign(next,{endpoint:url.origin,credentialRef,timeoutMs});
      }
    }else if(action==="enable"){
      if(!state.paired||!(plan==="B"?state.storageId:state.endpoint))fail("pair_and_configure_first");
      next.enabled=true;
    }else if(action==="disable")next.enabled=false;
    else fail("unknown_command");
    const updated={...policy,[plan]:next,revision:revision+1};
    await atomic(file,{policy:updated,signature:sign(null,bytes(updated),adminKey).toString("base64url")});
    policy=updated;
    if(plan==="B"&&action==="configure")Object.assign(stats,{cursor:null,sourceCursor:null,error:null,lastSuccess:null,progress:null});
    return view();
  }
  schedule(1000);
  return {view,command,refresh:()=>schedule(10),allowed:plan=>plan==="A"||plan==="B"&&policy.B.enabled&&policy.B.paired,
    matches:monitor.matches,close:async()=>{closed=true;monitor.close();clearTimeout(timer);await job;}};
}
