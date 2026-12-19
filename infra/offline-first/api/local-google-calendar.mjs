import {createCipheriv,createDecipheriv,createHash,randomBytes} from "node:crypto";

export const calendarCallback="/v1/agenda/google/callback";
const prefix="/v1/agenda/google";
const tokenUrl="https://oauth2.googleapis.com/token";
const eventUrl="https://www.googleapis.com/calendar/v3/calendars/primary/events";
const lifetime=300000;

function seal(key,scope,token){
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
  cipher.setAAD(Buffer.from(scope));
  const encrypted=Buffer.concat([cipher.update(token,"utf8"),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),encrypted]);
}
function open(key,scope,blob){
  const cipher=createDecipheriv("aes-256-gcm",key,blob.subarray(0,12));
  cipher.setAAD(Buffer.from(scope));
  cipher.setAuthTag(blob.subarray(12,28));
  return Buffer.concat([cipher.update(blob.subarray(28)),cipher.final()]).toString("utf8");
}

export function registerLocalGoogleCalendar(app,db,authenticateDevice,resolveSession,config,send=fetch){
  const {origin,clientId,clientSecret,storageKey}=config;
  if(!origin||new URL(origin).origin!==origin||!origin.startsWith("https://")||!clientId||!clientSecret||
    !/^[a-f0-9]{64}$/i.test(storageKey??""))throw Error("invalid_hmo_calendar_configuration");
  const key=Buffer.from(storageKey,"hex"),redirect=origin+"/housemix-local-api"+calendarCallback;
  const pending=new Map(),latest=new Map(),access=new Map();
  const scopeFor=(tenant,subject)=>JSON.stringify([tenant,subject]);
  const auth=(method,path,handler)=>app[method](prefix+path,authenticateDevice,async(req,res)=>{
    res.set("Cache-Control","no-store");
    try{
      const account=await resolveSession(req);
      if(!account)return res.status(401).json({error:"invalid_local_session"});
      const tenant=req.device.tenant_id,subject=account.user_subject;
      return await handler(req,res,tenant,subject,scopeFor(tenant,subject));
    }catch{return res.status(503).json({error:"local_google_calendar_unavailable"});}
  });
  async function exchange(params){
    const response=await send(tokenUrl,{method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
      body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,...params})});
    const payload=await response.json();
    if(!response.ok||typeof payload.access_token!=="string"||payload.access_token.length>8192)
      throw Error("google_credentials_unavailable");
    return payload;
  }
  auth("post","/connect",async(req,res,tenant,subject,scope)=>{
    for(const [state,entry] of pending){
      if(entry.expiresAt<=Date.now()||entry.scope===scope){
        pending.delete(state);
        if(latest.get(entry.scope)===state)latest.delete(entry.scope);
      }
    }
    if(pending.size>=128)return res.status(429).json({error:"too_many_calendar_authorizations"});
    const state=randomBytes(32).toString("base64url"),verifier=randomBytes(32).toString("base64url");
    pending.set(state,{tenant,subject,scope,verifier,expiresAt:Date.now()+lifetime,
      device:req.device,session:req.get("x-housemix-operator-session")});
    latest.set(scope,state);
    const url=new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search=new URLSearchParams({client_id:clientId,redirect_uri:redirect,response_type:"code",
      scope:"https://www.googleapis.com/auth/calendar.readonly",state,access_type:"offline",prompt:"consent",
      code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256"});
    return res.json({url:url.href});
  });
  app.get(calendarCallback,async(req,res)=>{
    res.set("Cache-Control","no-store");
    res.set("Referrer-Policy","no-referrer");
    const {state,code}=req.query;
    const authorization=typeof state==="string"?pending.get(state):undefined;
    if(!authorization)return res.status(400).type("text/plain").send("Autorização inválida ou expirada.");
    pending.delete(state);
    const {tenant,subject,scope,expiresAt,verifier,device,session}=authorization;
    const operator={device,get:name=>name==="x-housemix-operator-session"?session:undefined};
    try{
      if(expiresAt<=Date.now()||typeof code!=="string"||!code||code.length>2048||
        !await resolveSession(operator))return res.status(400).type("text/plain").send("Autorização inválida ou expirada.");
      const grant=await exchange({grant_type:"authorization_code",code,redirect_uri:redirect,code_verifier:verifier});
      if(typeof grant.refresh_token!=="string"||!grant.refresh_token||grant.refresh_token.length>8192)
        throw Error("google_refresh_unavailable");
      const saved=await db.begin(async tx=>{
        await tx`SELECT id FROM tenants WHERE id=${tenant} FOR UPDATE`;
        const [deviceActive]=await tx`SELECT 1 FROM local_devices WHERE tenant_id=${tenant} AND id=${device.id} AND status='active' FOR SHARE`;
        const resolved=deviceActive&&await resolveSession(operator,tx);
        if(resolved?.user_subject!==subject||latest.get(scope)!==state)return false;
        await tx`INSERT INTO housemix_google_calendar_links(tenant_id,user_subject,encrypted_refresh)
          VALUES(${tenant},${subject},${seal(key,scope,grant.refresh_token)})
          ON CONFLICT (tenant_id,user_subject) DO UPDATE SET encrypted_refresh=excluded.encrypted_refresh,
            active=true,version=housemix_google_calendar_links.version+1`;
        access.delete(scope);
        return true;
      });
      if(!saved)return res.status(409).type("text/plain").send("Autorização substituída.");
      return res.type("text/plain").send("Google Agenda vinculado. Volte ao House Mix e clique em Atualizar Google.");
    }catch{return res.status(503).type("text/plain").send("Não foi possível concluir a autorização do Google Agenda.");}
    finally{if(latest.get(scope)===state)latest.delete(scope);}
  });
  auth("post","/disconnect",async(_req,res,tenant,subject,scope)=>{
    const state=latest.get(scope);
    if(state)pending.delete(state);
    latest.delete(scope);
    access.delete(scope);
    await db.begin(async tx=>{
      await tx`SELECT id FROM tenants WHERE id=${tenant} FOR UPDATE`;
      await tx`UPDATE housemix_google_calendar_links SET active=false,version=version+1 WHERE tenant_id=${tenant} AND user_subject=${subject} AND active`;
    });
    return res.json({connected:false});
  });
  auth("get","/events",async(req,res,tenant,subject,scope)=>{
    const {timeMin,timeMax}=req.query;
    const from=typeof timeMin==="string"?Date.parse(timeMin):NaN,to=typeof timeMax==="string"?Date.parse(timeMax):NaN;
    if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>8*86400000)
      return res.status(400).json({error:"invalid_calendar_range"});
    const [link]=await db`SELECT encrypted_refresh,version::text FROM housemix_google_calendar_links
      WHERE tenant_id=${tenant} AND user_subject=${subject} AND active`;
    if(!link)return res.json({connected:false,events:[]});
    let cached=access.get(scope);
    if(!cached||cached.version!==link.version||cached.expiresAt<=Date.now()){
      if(access.size>=128)access.delete(access.keys().next().value);
      const value={version:link.version,expiresAt:Date.now()+8000};
      value.promise=exchange({grant_type:"refresh_token",refresh_token:open(key,scope,link.encrypted_refresh)})
        .then(result=>{value.expiresAt=Date.now()+Math.max(0,(Number(result.expires_in)||0)-60)*1000;return result.access_token;})
        .catch(error=>{if(access.get(scope)===value)access.delete(scope);throw error;});
      access.set(scope,value);
      cached=value;
    }
    const token=await cached.promise;
    const events=[];
    let pageToken;
    for(let page=0;page<8;page++){
      const params=new URLSearchParams({timeMin:new Date(from).toISOString(),timeMax:new Date(to).toISOString(),
        singleEvents:"true",orderBy:"startTime",maxResults:"250",
        fields:"nextPageToken,items(id,summary,description,location,start,end,htmlLink,status)"});
      if(pageToken)params.set("pageToken",pageToken);
      const response=await send(eventUrl+"?"+params,{headers:{Authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(8000)});
      if(!response.ok)throw Error("google_calendar_unavailable");
      const data=await response.json();
      if(!Array.isArray(data.items))throw Error("invalid_google_events");
      for(const item of data.items){
        const start=item.start?.dateTime??item.start?.date,end=item.end?.dateTime??item.end?.date;
        if(typeof item.id!=="string"||typeof start!=="string"||typeof end!=="string"||item.status==="cancelled")continue;
        events.push({id:item.id,summary:item.summary,description:item.description,location:item.location,
          start,end,allDay:!!item.start?.date,htmlLink:item.htmlLink});
      }
      pageToken=data.nextPageToken;
      if(!pageToken){
        const [current]=await db`SELECT 1 FROM housemix_google_calendar_links WHERE tenant_id=${tenant}
          AND user_subject=${subject} AND active AND version=${link.version}::bigint`;
        return res.json({connected:!!current,events:current?events:[]});
      }
    }
    return res.status(503).json({error:"calendar_page_capacity"});
  });
}
