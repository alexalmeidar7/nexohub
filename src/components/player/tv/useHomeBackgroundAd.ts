import {useEffect,useRef,useState} from "react";
import {eligibleAds,useCommercialCampaigns} from "./OttCommercialSlot";
import {prepareAdImage} from "./OttCommercialHomeBanner";
export const HOME_BACKGROUND_PERIOD=180000;
export const HOME_BACKGROUND_DURATION=10000;
type Showing={url:string;start:number};
export function useHomeBackgroundAd(owner:string|null|undefined,program:string|null|undefined,enabled:boolean,blocked:boolean){
 const {rows}=useCommercialCampaigns(owner);const latest=useRef({rows,program,blocked});latest.current={rows,program,blocked};
 const [showing,setShowing]=useState<Showing|null>(null);
 useEffect(()=>{
  setShowing(null);if(!owner||!enabled)return;let alive=true,cursor=0,timer:ReturnType<typeof setTimeout>,generation=0;let nextAt=performance.now()+HOME_BACKGROUND_PERIOD;
  const schedule=(ms:number)=>{clearTimeout(timer);timer=setTimeout(()=>void tick(),Math.max(0,ms));};
  async function tick(){
   if(!alive)return;if(document.hidden||latest.current.blocked){schedule(1000);return;}
   const pool=eligibleAds(latest.current.rows,"background_ads",latest.current.program).filter(m=>!/\.mp4(?:[?#]|$)/i.test(m.url));
   if(!pool.length){schedule(1000);return;}
   const item=pool[cursor++%pool.length],version=++generation;let timeout:ReturnType<typeof setTimeout>|undefined;
   const ready=await Promise.race([prepareAdImage(item.url).catch(()=>false),new Promise<boolean>(resolve=>{timeout=setTimeout(()=>resolve(false),6000);})]);clearTimeout(timeout);
   if(!alive||version!==generation)return;
   if(!ready||document.hidden||latest.current.blocked){schedule(5000);return;}
   if(!eligibleAds(latest.current.rows,"background_ads",latest.current.program).some(x=>x.url===item.url)){schedule(1000);return;}
   const start=performance.now();nextAt=start+HOME_BACKGROUND_PERIOD;setShowing({url:item.url,start});
   timer=setTimeout(()=>{if(!alive)return;setShowing(null);schedule(nextAt-performance.now());},HOME_BACKGROUND_DURATION);
  }
  schedule(HOME_BACKGROUND_PERIOD);
  const visibility=()=>{generation++;if(document.hidden){setShowing(null);clearTimeout(timer);}else schedule(nextAt-performance.now());};
  document.addEventListener("visibilitychange",visibility);
  return()=>{alive=false;clearTimeout(timer);document.removeEventListener("visibilitychange",visibility);};
 },[owner,enabled]);
 return enabled&&!blocked?showing:null;
}
