import {randomUUID} from "node:crypto";
import {appendCommercialRevision} from "./commercial-routes.mjs";

const commands=new Set(["play","pause","toggle","reset","flipH","flipV","requestState","loadTextFromDb"]);
const numberIn=(value,min,max)=>typeof value==="number"&&Number.isFinite(value)&&value>=min&&value<=max;
const textIn=(value,max)=>typeof value==="string"&&Buffer.byteLength(value)<=max;
const writers=new Set(["owner","admin","operator"]);

export function validateTeleprompterEvent(body) {
  const {event,payload}=body??{};
  if(!payload||typeof payload!=="object"||Array.isArray(payload))return null;
  switch(event){
    case "tp-command":{
      const {action,value}=payload;
      if(commands.has(action))return {event,payload:{action}};
      if((action==="speed"&&numberIn(value,0,1000))||
         (action==="fontSize"&&numberIn(value,1,500))||
         (action==="scrollStep"&&numberIn(value,-10000,10000)))return {event,payload:{action,value}};
      if(action==="loadText"&&textIn(value?.text,24000)&&typeof value.html==="boolean")
        return {event,payload:{action,value:{text:value.text,html:value.html}}};
      return null;
    }
    case "tp-message":
      return textIn(payload.text,2000)&&payload.text.trim()?
        {event,payload:{text:payload.text,subject:"Mensagem",ts:Date.now()}}:null;
    case "tp-state":{
      const {scrolling,speed,fontSize,flipH,flipV,displayText,isHtmlContent,timerSeconds,scrollPos}=payload;
      if(![scrolling,flipH,flipV,isHtmlContent].every(value=>typeof value==="boolean")||
        !numberIn(speed,0,1000)||!numberIn(fontSize,1,500)||!textIn(displayText,12000)||
        !numberIn(timerSeconds,0,86400)||!numberIn(scrollPos,-100000,100000))return null;
      return {event,payload:{scrolling,speed,fontSize,flipH,flipV,displayText,isHtmlContent,timerSeconds,scrollPos}};
    }
    default:return null;
  }
}

export function registerTeleprompterRoutes(route,db,active,onCommitted) {
  route("post","/v1/programs/teleprompter-active",async(req,res,tenant,account)=>{
    const allowed=actor=>req.device.device_role!=="standby_server"&&writers.has(actor?.role);
    if(!allowed(account))return res.status(403).json({error:"teleprompter_write_forbidden"});
    const result=await db.begin(async tx=>{
      await tx`SELECT id FROM tenants WHERE id=${tenant} FOR UPDATE`;
      const session=await active(req,tx);
      if(!allowed(session))return {status:403,error:"teleprompter_write_forbidden"};
      const [receipt]=await tx`SELECT 1 FROM housemix_commercial_imports WHERE tenant_id=${tenant} AND domain='teleprompters'`;
      if(!receipt)return {status:409,error:"commercial_import_required"};
      const [current]=await tx`SELECT id,version,data FROM housemix_commercial_records
        WHERE tenant_id=${tenant} AND domain='teleprompters' AND NOT inactive
        ORDER BY coalesce(data->>'ativo','false')='true' DESC,data->>'created_at' DESC NULLS LAST,id LIMIT 1`;
      if(current?.data.ativo===true)return {status:200,row:current};
      const [program]=!current?await tx`SELECT data->>'estudio' AS studio FROM housemix_local_programs
        WHERE tenant_id=${tenant} AND data->>'ativo'='true' AND data->>'deleted_at' IS NULL
          AND coalesce(data->>'estudio','')<>'' ORDER BY id LIMIT 1`:[];
      const id=current?.id??randomUUID(),version=(current?.version??0)+1;
      const data={...(current?.data??{nome:"TP Principal",estudio:program?.studio??"Estudio FM",
        created_at:new Date().toISOString()}),ativo:true};
      await appendCommercialRevision(tx,{tenant,domain:"teleprompters",id,version,data,inactive:false,
        device:req.device.id,subject:session.user_subject,operationId:randomUUID(),request:{kind:"ensure-active"}});
      return {status:200,row:{id,version,data},changed:true};
    });
    if(result.changed)onCommitted?.(tenant);
    return res.status(result.status).json(result.row??{error:result.error});
  });
  const stations=new Map();
  function station(tenant){
    const now=Date.now();
    for(const [id,state] of stations)if(now-state.touched>120000)stations.delete(id);
    let state=stations.get(tenant);
    if(!state){
      state={generation:randomUUID(),sequence:0,events:[],touched:now};
      stations.set(tenant,state);
    }
    state.touched=now;
    state.events=state.events.filter(item=>now-item.at<=15000);
    return state;
  }
  route("get","/v1/programs/teleprompter-live",(req,res,tenant)=>{
    const after=req.query.after;
    if(after!==undefined&&(typeof after!=="string"||!/^\d{1,12}$/.test(after)))
      return res.status(400).json({error:"invalid_teleprompter_cursor"});
    const state=station(tenant);
    const matches=req.query.generation===state.generation&&Number(after)<=state.sequence;
    const events=matches?state.events.filter(item=>item.sequence>Number(after)):[];
    return res.json({generation:state.generation,cursor:String(state.sequence),events});
  });
  route("post","/v1/programs/teleprompter-live",(req,res,tenant,account)=>{
    if(req.device.device_role==="standby_server"||!writers.has(account.role))
      return res.status(403).json({error:"teleprompter_write_forbidden"});
    const event=validateTeleprompterEvent(req.body);
    if(!event)return res.status(400).json({error:"invalid_teleprompter_event"});
    const state=station(tenant);
    if(state.events.length>=128)state.events.shift();
    state.events.push({...event,sequence:++state.sequence,at:Date.now()});
    return res.status(202).json({cursor:String(state.sequence)});
  });
}
