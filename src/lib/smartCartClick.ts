import {playerSupabase} from '@/integrations/supabase/playerClient';
const queueKey=(uid:string)=>'nexo-smart-cart-events:'+uid;
const flushing=new Set<string>();
export function recordSmartCartClick(owner:string,userId:string,link:string){
 if(!owner||!userId||!/^https:\/\//i.test(link))return;
 try{let device=localStorage.getItem('nexo-smart-device');if(!device){device=crypto.randomUUID();localStorage.setItem('nexo-smart-device',device);}const id=crypto.randomUUID();const key=queueKey(userId);const events=JSON.parse(localStorage.getItem(key)||'[]');events.push({event_id:id,device_id:device,view_id:id,owner,kind:'store_click',product_link:link,occurred_at:new Date().toISOString(),platform:/Android|iPhone|iPad/i.test(navigator.userAgent)?'mobile':'web'});localStorage.setItem(key,JSON.stringify(events.slice(-500)));}catch{/* Shopping must not depend on telemetry. */}
 void flushSmartCartClicks(userId);
}
export async function flushSmartCartClicks(userId:string){
 if(!userId||flushing.has(userId))return;flushing.add(userId);
 try{const key=queueKey(userId),events=JSON.parse(localStorage.getItem(key)||'[]');if(!events.length)return;
 const {data:{session}}=await playerSupabase.auth.getSession();if(session?.user.id!==userId)return;
 const batch=events.slice(0,100);const {data,error}=await (playerSupabase as any).rpc('nexo_smart_analytics_batch',{p_events:batch});if(error||!data?.ok)return;
 const ids=new Set([...(data.accepted||[]),...(data.rejected||[])]);const fresh=JSON.parse(localStorage.getItem(key)||'[]');localStorage.setItem(key,JSON.stringify(fresh.filter((e:any)=>!ids.has(e.event_id))));}catch{/* retry on next cart visit */}finally{flushing.delete(userId);}
}
