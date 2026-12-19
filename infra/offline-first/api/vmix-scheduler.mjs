import {createHash} from "node:crypto";
import {mkdir,open,readFile} from "node:fs/promises";
import {isAbsolute,join} from "node:path";
import vmix from "../../../desktop/vmix-api.cjs";

const weekdays=["domingo","segunda","terca","quarta","quinta","sexta","sabado"];
const normalize=value=>String(value).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim();

export function scheduledActions(schedule,date){
  const local=new Date(date.getTime()-3*3600000);
  const minute=local.toISOString().slice(0,16);
  const day=weekdays[local.getUTCDay()];
  const programs=new Map(schedule.programas.map(row=>[row.id,row]));
  const actions=new Map();
  function collect(row,kind,days,time){
    if(!time || !/^\d{1,2}:\d{2}(:\d{2})?$/.test(time) ||
      time.split(":").slice(0,2).join(":").padStart(5,"0")!==minute.slice(-5))return;
    if(days?.length ? !days.some(value=>normalize(value).startsWith(day)) : kind==="button")return;
    if(typeof row.id!=="string"||!row.id||!Array.isArray(row.commands))throw Error("invalid_vmix_schedule");
    const commands=row.commands.filter(cmd=>cmd?.enabled!==false&&cmd?.fn);
    if(!commands.length||kind==="button"&&normalize(row.estudio).includes("podcast")&&commands.some(cmd=>cmd.fn==="StartStreaming"))return;
    const paths=commands.map(cmd=>{
      const query=new URLSearchParams({Function:cmd.fn});
      if(cmd.input)query.set("Input",cmd.input);
      const value=[cmd.value,cmd.extraValue].filter(x=>x!==undefined&&x!==null&&x!=="").join(",");
      if(value)query.set("Value",value);
      const path="/api/?"+query;
      vmix.validateVmixRequest(schedule.base,path);
      return path;
    });
    const key=createHash("sha256").update(JSON.stringify([schedule.tenantId,minute,kind,row.id])).digest("hex");
    if(actions.has(key)||paths.length>128)throw Error("invalid_vmix_schedule");
    actions.set(key,paths);
  }
  if(!normalize(schedule.studio).includes("podcast"))for(const row of schedule.presets){
    const program=programs.get(row.programa_id);
    if(program)collect(row,"preset",program.dias_semana,row.custom_horario||program.horario_inicio);
  }
  for(const row of schedule.buttons)collect(row,"button",row.dias_semana,row.horario);
  return actions;
}

export async function executeSchedule({db,schedule,directory,date,runner,username,password}){
  const actions=scheduledActions(schedule,date);
  if(!actions.size)return;
  await mkdir(directory,{recursive:true});
  for(const [key,paths] of actions){
    await db.begin(async tx=>{
      // The authority freeze must wait until the current action completes.
      const [active]=await tx`SELECT epoch FROM housemix_local_authority
        WHERE tenant_id=${schedule.tenantId} AND plan=${schedule.plan}
          AND epoch=${schedule.epoch} AND NOT frozen FOR SHARE`;
      if(!active)throw Error("vmix_authority_unavailable");
      // Claim before the first irreversible request. A lost reply requires
      // operator reconciliation, never automatic replay.
      const receipt=await open(join(directory,key+".log"),"wx",0o600).catch(error=>{
        if(error.code!=="EEXIST")throw error;
      });
      if(!receipt)return;
      try{
        await receipt.writeFile(date.toISOString()+" claimed\n");
        await receipt.sync();
        const results=await runner.run(schedule.base,paths,username,password);
        await receipt.writeFile(JSON.stringify(results)+"\n");
        await receipt.sync();
        if(!Array.isArray(results)||results.length!==paths.length||!results.every(value=>value===true))
          throw Error("vmix_action_unconfirmed");
      }finally{await receipt.close();}
    });
  }
}

export async function startVmixSchedule(db,env){
  if(env.HOUSEMIX_VMIX_SCHEDULER!=="true")return async()=>{};
  const file=env.HOUSEMIX_VMIX_FILE,directory=env.HOUSEMIX_VMIX_RECEIPTS;
  if(env.HOUSEMIX_AUTHORITY_APPROVED!=="true"||!isAbsolute(file||"")||!isAbsolute(directory||""))throw Error("vmix_configuration_required");
  const bytes=await readFile(file);
  if(createHash("sha256").update(bytes).digest("hex")!==env.HOUSEMIX_VMIX_SHA256)throw Error("vmix_schedule_mismatch");
  const schedule=JSON.parse(bytes);
  if(schedule.tenantId!==env.HOUSEMIX_AUTHORITY_TENANT_ID||schedule.plan!==env.HOUSEMIX_AUTHORITY_PLAN||
    !/^[1-9]\d*$/.test(schedule.epoch)||![schedule.programas,schedule.presets,schedule.buttons].every(Array.isArray))
    throw Error("vmix_scope_mismatch");
  vmix.validateVmixRequest(schedule.base,"/api/");
  const runner=vmix.createVmixRunner();
  let stopped=false,timer,pending;
  function tick(){
    pending=executeSchedule({db,schedule,directory,date:new Date(),runner,
      username:env.HOUSEMIX_VMIX_USERNAME,password:env.HOUSEMIX_VMIX_PASSWORD})
      .catch(()=>console.warn("House Mix vMix schedule requires review"))
      .finally(()=>{if(!stopped)timer=setTimeout(tick,60000-Date.now()%60000);});
  }
  tick();
  return async()=>{stopped=true;clearTimeout(timer);await pending;};
}
