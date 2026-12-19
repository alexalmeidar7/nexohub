import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { commercialUuid, validAdsMeasurement } from "./commercial-data.mjs";

const pattern=/^\/v1\/stations\/([a-z0-9][a-z0-9-]{1,62})\/campaigns(?:\/media\/([a-f0-9]{64}))?$/;
const mediaType=/^(?:image\/(?:png|jpeg|webp|gif|avif)|audio\/(?:mpeg|aac|mp4)|video\/mp4)$/;
const assetFields=["url","backgroundUrl","productImage"];
const eventsPath=/^\/v1\/stations\/([a-z0-9][a-z0-9-]{1,62})\/campaigns\/events$/;
export async function forwardCampaignEvent(req,stations,readBody,send,request=fetch){
  const match=eventsPath.exec(req.url??"");
  if(!match)return false;
  const station=stations.get(match[1]),authorization=req.headers.authorization;
  if(req.method!=="POST"||!station){send(404,{error:"not_found"});return true;}
  if(typeof authorization!=="string"||!/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization)){
    send(401,{error:"invalid_ads_credentials"});return true;
  }
  const {plan,epoch}=station.current;
  const origin=station.campaignUpstreams.get(plan);
  if(!origin||station.busy||station.campaignRequests>=8){send(503,{error:"ads_event_unavailable"});return true;}
  station.campaignRequests++;
  try{
    const {campaign,placement,event,bucket}=await readBody(req)??{};
    if(!commercialUuid(campaign)||!validAdsMeasurement(placement,event)||!Number.isSafeInteger(bucket)){
      send(400,{error:"invalid_ads_event"});return true;
    }
    const response=await request(new URL("/v1/public-local-ads/events",origin),{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
      headers:{authorization,"content-type":"application/json","x-housemix-vote-tenant":station.tenantId,
        "x-housemix-vote-plan":plan,"x-housemix-vote-epoch":epoch},
      body:JSON.stringify({campaign,placement,event,bucket}),
    });
    await response.body?.cancel().catch(()=>{});
    if(response.status===200&&station.current.epoch===epoch)send(200,{recorded:true});
    else send([400,401,404].includes(response.status)?response.status:503,{error:"ads_event_unavailable"});
  }catch{send(503,{error:"ads_event_unavailable"});}
  finally{station.campaignRequests--;}
  return true;
}
export async function forwardCampaigns(req,res,stations,send,request=fetch){
  const match=pattern.exec(req.url??"");
  if(!match)return false;
  const [,slug,hash]=match,station=stations.get(slug);
  if(req.method!=="GET"||!station){send(404,{error:"not_found"});return true;}
  const {plan,epoch}=station.current;
  const origin=station.campaignUpstreams.get(plan);
  if(!origin||station.campaignRequests>=8){send(503,{error:"local_campaigns_unavailable"});return true;}
  station.campaignRequests++;
  try{
    const range=req.headers.range;
    if(range!==undefined&&(!hash||typeof range!=="string"||!/^bytes=(?:\d{1,12}-\d{0,12}|-\d{1,12})$/.test(range))){
      send(416,{error:"invalid_media_range"});return true;
    }
    const result=await request(new URL("/v1/public-local-ads"+(hash?"/media/"+hash:""),origin),{
      redirect:"error",signal:AbortSignal.timeout(12000),
      headers:{"x-housemix-vote-tenant":station.tenantId,"x-housemix-vote-plan":plan,"x-housemix-vote-epoch":epoch,...(range?{range}:{})},
    });
    if(!result.ok||station.current.epoch!==epoch){
      await result.body?.cancel();
      send(result.status===404?404:503,{error:"local_campaigns_unavailable"});return true;
    }
    if(hash){
      const mime=result.headers.get("content-type")??"";
      if(!mediaType.test(mime)||!result.body){await result.body?.cancel();send(503,{error:"local_campaigns_unavailable"});return true;}
      const headers={"Content-Type":mime,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
      for(const name of ["content-length","accept-ranges","content-range"]){
        const value=result.headers.get(name);
        if(value)headers[name]=value;
      }
      res.writeHead(result.status,headers);
      await pipeline(Readable.fromWeb(result.body),res);
    }else{
      const body=await result.json();
      if(station.current.epoch!==epoch||!Array.isArray(body.campaigns)||body.campaigns.length>100)throw Error("invalid_campaign_manifest");
      const asset=value=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value)
        ? `/housemix-gateway/v1/stations/${slug}/campaigns/media/${value}` : "";
      for(const campaign of body.campaigns){
        for(const item of campaign.media)for(const field of assetFields)item[field]=asset(item[field]);
        for(const group of ["entry","exit"])for(const clip of campaign.smartBreakSbs[group])clip.url=asset(clip.url);
      }
      send(200,{campaigns:body.campaigns,userId:station.ownerId});
    }
  }catch{if(!res.headersSent)send(503,{error:"local_campaigns_unavailable"});else res.destroy();}
  finally{station.campaignRequests--;}
  return true;
}
