import {useEffect,useRef,useState} from "react";
import {playerSupabase} from "@/integrations/supabase/playerClient";
import {getPlayerSessionUserId} from "@/lib/playerSession";
import {onProfileChanged} from "@/lib/profileSync";
import "./NexoNativeParity.css";
const REWARD_EVENT="nexo:reward-refresh";
export function activeNexoProfile():string{
 try{const slug=location.pathname.split("/")[1]?.toLowerCase()||"root";const uid=getPlayerSessionUserId();if(!uid)return "";const selected=localStorage.getItem(`nexo:reminder-profile:${slug}:${uid}`)||"";return selected==="main"?"":selected;}catch{return "";}
}
export function requestNexoRewardRefresh(){window.dispatchEvent(new Event(REWARD_EVENT));}
export async function readNexoPoints(owner:string,profile=activeNexoProfile()):Promise<number|null>{
 if(!owner||!getPlayerSessionUserId()||new URLSearchParams(location.search).get("tvGuest")==="1")return null;
 try{const {data:{user}}=await playerSupabase.auth.getUser();if(!user||user.is_anonymous||user.id!==getPlayerSessionUserId())return null;
 const result=await (playerSupabase as any).rpc("nexo_profile_points_total",{p_radio:owner,p_profile:profile});
 if(result.error||result.data==null||!Number.isFinite(Number(result.data)))return null;return Number(result.data);
 }catch{return null;}
}
export function OttRewardBadge({owner,authenticated}:{owner?:string|null;authenticated:boolean}){
 const [badge,setBadge]=useState<{delta:number;total:number;serial:number}|null>(null);
 const [display,setDisplay]=useState(0);const profile=activeNexoProfile();
 useEffect(()=>{
  setBadge(null);if(!owner||!authenticated)return;
  let alive=true,last:number|null=null,busy=false,again=false,timer:number|undefined;let serial=0;
  const refresh=async(announce:boolean)=>{if(busy){again=again||announce;return;}busy=true;
   try{const value=await readNexoPoints(owner,profile);if(!alive||value===null)return;const before=last;last=value;if(announce&&before!==null&&value>before)setBadge({delta:value-before,total:value,serial:++serial});}
   finally{busy=false;if(alive&&again){again=false;void refresh(true);}}
  };
  const queue=()=>{clearTimeout(timer);timer=window.setTimeout(()=>void refresh(true),350);};
  void refresh(false);window.addEventListener(REWARD_EVENT,queue);
  const unsubscribe=onProfileChanged(detail=>{if(!detail.reason&&(!detail.radioUserId||detail.radioUserId===owner))queue();});
  return()=>{alive=false;clearTimeout(timer);unsubscribe();window.removeEventListener(REWARD_EVENT,queue);};
 },[owner,authenticated,profile]);
 useEffect(()=>{if(!badge)return;setDisplay(badge.total-badge.delta);let frame=0;const start=performance.now()+850;const tick=(now:number)=>{const x=Math.max(0,Math.min(1,(now-start)/1100));const value=badge.total-badge.delta+badge.delta*(1-Math.pow(1-x,3));setDisplay(x===1?badge.total:Math.floor(value));if(x<1)frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);const timer=setTimeout(()=>setBadge(null),4000);return()=>{cancelAnimationFrame(frame);clearTimeout(timer);};},[badge]);
 return badge?<div className="nexo-reward-badge" key={badge.serial} role="status"><span>★</span><b>+{badge.delta.toLocaleString("pt-BR")}</b><small>{display.toLocaleString("pt-BR")} pts</small></div>:null;
}
export function useNexoHistoryReward(owner:string|null|undefined,item:string|null){
 const profile=activeNexoProfile(),uid=getPlayerSessionUserId();
 const state=useRef({key:"",seen:new Set<string>(),busy:false,active:false});
 useEffect(()=>{const next={key:[owner,uid,profile].join("|"),seen:new Set<string>(),busy:false,active:true};state.current=next;return()=>{next.active=false;};},[owner,uid,profile]);
 useEffect(()=>{
  if(!owner||!uid||!item||new URLSearchParams(location.search).get("tvGuest")==="1")return;
  const current=state.current;current.seen.add(item);if(current.busy||current.seen.size<8)return;
  current.busy=true;const items=Array.from(current.seen).slice(0,8);
  void (async()=>{try{const {data:{user}}=await playerSupabase.auth.getUser();if(!current.active||!user||user.is_anonymous||user.id!==uid)return;
   const result=await (playerSupabase as any).rpc("nexo_profile_history_reward",{p_radio:owner,p_items:items,p_profile:profile});
   if(!current.active||result.error)return;items.forEach(key=>current.seen.delete(key));requestNexoRewardRefresh();
  }catch{}finally{current.busy=false;}})();
 },[owner,uid,profile,item]);
}
