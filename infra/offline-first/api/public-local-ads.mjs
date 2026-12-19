import { commercialUuid, localCommercialHash, validAdsMeasurement } from "./commercial-data.mjs";
import { createHash } from "node:crypto";

const date = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"});
const fields=["placement","link","clickable","duration","order","categoryId","categoryName","categoryKind","song",
  "artist","artistImage","productType","productName","productDescription","productPrice","buttonLabel","linkLine1",
  "linkLine2","linkDescription"];
const assets=["url","backgroundUrl","productImage"];
const readCampaigns = (sql,tenant,day) => sql`SELECT id,data FROM housemix_commercial_records
  WHERE tenant_id=${tenant} AND domain='campaigns' AND NOT inactive AND data->>'active'='true' AND data->>'deleted_at' IS NULL
    AND data->>'start_date'<=${day} AND data->>'end_date'>=${day} ORDER BY id LIMIT 100`;

function safeLink(value){
  if(typeof value!=="string"||value.length>4096)return "";
  try{const url=new URL(value);return ["https:","http:"].includes(url.protocol)&&!url.username&&!url.password?value:"";}
  catch{return "";}
}

export function projectLocalCampaigns(rows, assetUrl){
  return rows.flatMap(({id,data})=>{
    const media=[], smartBreakSbs={entry:[],exit:[]};
    const hashUrl=ref=>{const hash=localCommercialHash(ref);return hash?assetUrl(hash):"";};
    for(const item of Array.isArray(data.media)?data.media.slice(0,25):[]){
      if(!item||typeof item.placement!=="string")continue;
      if(item.placement==="smart_break_video"&&item.categoryKind==="sbs"){
        for(const [source,target] of [["sbsEntry","entry"],["sbsExit","exit"]]){
          for(const clip of Array.isArray(item[source])?item[source].slice(0,30):[]){
            const url=hashUrl(clip?.url);
            if(url)smartBreakSbs[target].push({id:String(clip.id??"").slice(0,100),url,duration:Number(clip.duration)||0});
          }
        }
        continue;
      }
      const entry=Object.fromEntries(fields.flatMap(field=>
        ["string","number","boolean"].includes(typeof item[field])?[[field,item[field]]]:[]));
      entry.link=safeLink(item.link);
      entry.artistImage=safeLink(item.artistImage);
      entry.clickable=entry.clickable===true&&!!entry.link;
      for(const field of assets)entry[field]=hashUrl(item[field]);
      if(entry.url||(entry.placement==="product"&&entry.productType==="link"&&entry.link))media.push(entry);
    }
    return media.length||smartBreakSbs.entry.length||smartBreakSbs.exit.length
      ? [{id,start_date:data.start_date,end_date:data.end_date,program_ids:data.program_ids,media,smartBreakSbs}] : [];
  });
}

export function registerPublicLocalAds(app,db){
  app.post("/v1/public-local-ads/events",async(req,res)=>{
    res.set("Cache-Control","no-store");
    const tenant=req.get("x-housemix-vote-tenant");
    const token=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.get("authorization")??"")?.[1];
    const {campaign,placement,event,bucket}=req.body??{};
    const current=Math.floor(Date.now()/300000);
    if(!token||!commercialUuid(tenant))return res.status(401).json({error:"invalid_ads_credentials"});
    if(!commercialUuid(campaign)||!validAdsMeasurement(placement,event)||
       !Number.isSafeInteger(bucket)||bucket<current-1||bucket>current)
      return res.status(400).json({error:"invalid_ads_event"});
    try{
      const result=await db.begin(async tx=>{
        const [auth]=await tx`SELECT c.listener_id,a.epoch::text,a.plan FROM housemix_listener_credentials c
          JOIN tenants t ON t.id=c.tenant_id JOIN housemix_local_authority a ON a.tenant_id=t.id
          WHERE t.id=${tenant} AND t.status='active' AND NOT a.frozen AND c.revoked_at IS NULL AND c.expires_at>now()
            AND c.credential_hash=${createHash("sha256").update(token).digest()} FOR SHARE OF a,c`;
        if(!auth||auth.epoch!==req.get("x-housemix-vote-epoch")||auth.plan!==req.get("x-housemix-vote-plan"))return 401;
        const rows=await readCampaigns(tx,tenant,date.format(Date.now()));
        const published=projectLocalCampaigns(rows,hash=>hash).find(row=>row.id===campaign);
        const interactive=event==="qr_open"||event==="click";
        const hasSbs=placement==="smart_break_video"&&!interactive&&
          (published?.smartBreakSbs.entry.length||published?.smartBreakSbs.exit.length);
        if(!hasSbs&&!published?.media.some(m=>m.placement===placement&&(!interactive||m.clickable)))return 404;
        const id=createHash("sha256").update(JSON.stringify([tenant,auth.listener_id,campaign,placement,event,bucket])).digest("hex").slice(0,32);
        await tx`INSERT INTO housemix_ads_report_events(tenant_id,id,campaign_id,event_type,source_record)
          VALUES(${tenant},${id}::uuid,${campaign},${event},${tx.json({source:"player",placement,bucket})})
          ON CONFLICT (tenant_id,id) DO NOTHING`;
        return 200;
      });
      return res.status(result).json(result===200?{recorded:true}:{error:"ads_event_unavailable"});
    }catch{return res.status(503).json({error:"ads_event_unavailable"});}
  });
  const route=(path,handler)=>app.get(path,async(req,res)=>{
    res.set("Cache-Control","no-store");
    const tenant=req.get("x-housemix-vote-tenant")??"";
    if(!commercialUuid(tenant))return res.status(404).json({error:"not_found"});
    try{
      const result=await db.begin("isolation level repeatable read read only",async tx=>{
        const [scope]=await tx`SELECT a.plan,a.epoch::text,a.frozen FROM housemix_local_authority a
          JOIN tenants t ON t.id=a.tenant_id WHERE t.id=${tenant} AND t.status='active'`;
        if(!scope||scope.frozen||scope.plan!==req.get("x-housemix-vote-plan")||scope.epoch!==req.get("x-housemix-vote-epoch"))return null;
        const [ready]=await tx`SELECT 1 FROM housemix_commercial_imports WHERE tenant_id=${tenant} AND domain='campaigns'`;
        if(!ready)return null;
        const rows=await readCampaigns(tx,tenant,date.format(Date.now()));
        return handler(tx,tenant,rows,req);
      });
      if(!result)return res.status(404).json({error:"not_found"});
      if(result.content)return res.set("X-Content-Type-Options","nosniff").type(result.mime).send(result.content);
      return res.json(result);
    }catch{return res.status(503).json({error:"local_campaigns_unavailable"});}
  });
  route("/v1/public-local-ads",(_sql,_tenant,rows)=>({campaigns:projectLocalCampaigns(rows,hash=>hash)}));
  route("/v1/public-local-ads/media/:hash",async(sql,tenant,rows,req)=>{
    const {hash}=req.params;
    if(!/^[a-f0-9]{64}$/.test(hash))return null;
    let allowed=false;
    projectLocalCampaigns(rows,value=>{if(value===hash)allowed=true;return value;});
    if(!allowed)return null;
    return (await sql`SELECT mime,content FROM housemix_station_media WHERE tenant_id=${tenant} AND sha256=${hash}`)[0]??null;
  });
}
