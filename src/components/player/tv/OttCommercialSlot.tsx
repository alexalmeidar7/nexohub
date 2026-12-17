import {isPlayerTvApp} from "@/lib/playerTvApp";
import {pauseVideo,PauseVideo} from "./R30Pause";
import {currentCommercialRows} from "./commercialPreviewState";
import {useEffect,useState,useRef,createContext,useContext,type ReactNode} from "react";
import {QRCodeSVG} from "qrcode.react";
import {AdsListenerContext,load,isAdImageReady,sendAdEvent,type Campaign} from "./OttCommercialHomeBanner";
import "./OttCommercialSlot.css";
export const AdsProgramContext=createContext<string|null|undefined>(null);
const FIVE=300000;
export function pickAds(rows:Campaign[],placement:string,programId?:string|null,now=Date.now()){
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const order=placement==="interactivity_ads"?["interactivity_ads","poll_ads","chat_ads","weather_ads","lyrics_ads"]:[placement];
 const creative=(c:Campaign)=>order.map(p=>c.media?.find(m=>m.placement===p)).find(Boolean);
 const pool=rows.filter(c=>c.start_date<=day&&c.end_date>=day&&Array.isArray(c.program_ids)&&(!c.program_ids.length||!!programId&&c.program_ids.includes(programId))&&!!creative(c)).sort((a,b)=>a.id.localeCompare(b.id));
 const c=pool.length?pool[Math.floor(now/FIVE)%pool.length]:undefined; return c?creative(c)||null:null;
}
export function eligibleAds(rows:Campaign[],placement:string,programId?:string|null,now=Date.now()){
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 return rows.filter(c=>c.start_date<=day&&c.end_date>=day&&Array.isArray(c.program_ids)&&(!c.program_ids.length||!!programId&&c.program_ids.includes(programId)))
  .sort((a,b)=>a.id.localeCompare(b.id)).flatMap(c=>(c.media||[]).filter(m=>m.placement===placement&&/^https?:\/\//i.test(m.url)).sort((a,b)=>(a.order||0)-(b.order||0)));
}
export function useCommercialCampaigns(radioId:string|null|undefined){
 const [state,setState]=useState<{id:string,rows:Campaign[],at:number}|null>(null);const [settled,setSettled]=useState('');
 useEffect(()=>{if(!radioId)return;let alive=true;let deadline:ReturnType<typeof setTimeout>;let retry:ReturnType<typeof setTimeout>;let retried=false;
 const refresh=()=>{if(document.hidden)return;void load(radioId).then(rows=>{if(alive){setState({id:radioId,rows,at:Date.now()});setSettled(radioId)}}) .catch(()=>{if(!alive)return;if(!retried){retried=true;retry=setTimeout(refresh,500);}else setSettled(radioId)})};
 refresh();deadline=setTimeout(()=>{if(alive)setSettled(radioId)},11000);const t=window.setInterval(refresh,60000);document.addEventListener('visibilitychange',refresh);return()=>{alive=false;clearTimeout(deadline);clearTimeout(retry);clearInterval(t);document.removeEventListener('visibilitychange',refresh)}},[radioId]);
 return {rows:currentCommercialRows(state,radioId),ready:!radioId||settled===radioId};
}
export function useCommercialMedia(radioId:string|null|undefined,placement:string,programId?:string|null){
 const context=useContext(AdsProgramContext);const {rows}=useCommercialCampaigns(radioId);const [now,setNow]=useState(Date.now);
 useEffect(()=>{if(!radioId)return;const tick=window.setInterval(()=>setNow(Date.now()),5000);return()=>clearInterval(tick)},[radioId]);
 return pickAds(rows,placement,programId??context,now);
}
export default function OttCommercialSlot({pauseCard,radioId,placement,programId,className='',fallback,visible=true}:{pauseCard?:ReactNode;radioId?:string|null;placement:string;programId?:string|null;className?:string;fallback?:ReactNode;visible?:boolean}){
 const m=useCommercialMedia(radioId,placement,programId);const [loaded,setLoaded]=useState('');const [failed,setFailed]=useState('');const [qr,setQr]=useState(false);const trigger=useRef<HTMLButtonElement>(null);
 const listener=useContext(AdsListenerContext);
 const anchor=useRef<HTMLDivElement>(null);
 const key=m?.url||'';useEffect(()=>{setQr(false)},[key,m?.link,visible]);
 useEffect(()=>{if(!qr)return;const fn=(e:KeyboardEvent)=>{if(['Escape','Backspace','BrowserBack','GoBack'].includes(e.key)||e.keyCode===461||e.keyCode===10009){e.preventDefault();e.stopImmediatePropagation();setQr(false);trigger.current?.focus()}};window.addEventListener('keydown',fn,true);return()=>window.removeEventListener('keydown',fn,true)},[qr]);
 const campaign=m?.localCampaignId;
 const reportPlacement=m?.placement||placement;
 const video=/\.mp4(?:[?#]|$)/i.test(key);const ready=Boolean(key&&failed!==key&&(loaded===key||(!video&&isAdImageReady(key))));
 const web=!isPlayerTvApp();
 const clickable=!!m?.clickable&&/^https?:\/\//i.test(m.link)&&placement!=='background_ads'&&placement!=='mosaic_ads';
 useEffect(()=>{
   if(!visible||!ready||!radioId||!listener||!campaign||!anchor.current||typeof IntersectionObserver==="undefined")return;
   let intersecting=false;
   const submit=()=>{if(intersecting&&!document.hidden)void sendAdEvent(radioId,listener,campaign,"impression",Math.floor(Date.now()/FIVE),reportPlacement);};
   const observer=new IntersectionObserver(([entry])=>{intersecting=entry.intersectionRatio>=.5;submit();},{threshold:.5});
   observer.observe(anchor.current);
   document.addEventListener("visibilitychange",submit);
   return()=>{observer.disconnect();document.removeEventListener("visibilitychange",submit);};
 },[visible,ready,radioId,listener,campaign,reportPlacement,key]);
 useEffect(()=>{
   if(qr&&clickable&&visible&&radioId&&listener&&campaign)
     void sendAdEvent(radioId,listener,campaign,"qr_open",Math.floor(Date.now()/FIVE),reportPlacement);
 },[qr,clickable,visible,radioId,listener,campaign,reportPlacement]);
 if(!visible||!m||failed===key)return <>{placement==="background_ads"?<div aria-hidden={false} style={{display:"contents"}}>{fallback}</div>:fallback}</>;
 const art=pauseCard&&pauseVideo(key)?<PauseVideo key={key} url={key} ready={setLoaded} failed={setFailed}/>:<>{video?<video key={key} src={m.url} muted loop autoPlay playsInline preload="auto" aria-label="Publicidade" onLoadedData={()=>setLoaded(key)} onError={()=>setFailed(key)}/>:<img key={key} src={m.url} alt="Publicidade" onLoad={()=>setLoaded(key)} onError={()=>setFailed(key)}/>}<span className="nexo-ad-label">publicidade</span></>;
 return <>{placement==="background_ads"?<div aria-hidden={ready} style={ready?{position:"absolute",inset:0,visibility:"hidden",pointerEvents:"none"}:{display:"contents"}}>{fallback}</div>:!ready&&fallback}<div ref={anchor} role={pauseCard&&ready?"dialog":undefined} aria-label={pauseCard&&ready?"Reprodução pausada":undefined} className={'nexo-ad-slot nexo-ad-'+placement+' '+className} data-ad-ready={ready?'true':'false'} style={!ready?{position:'absolute',visibility:'hidden',pointerEvents:'none'}:undefined}>{clickable?<button type="button" ref={trigger} aria-label={web?"Publicidade — Saiba mais":"Publicidade — abrir QR Code"} aria-expanded={web?undefined:qr} onClick={()=>{if(web){window.open(m.link,"_blank","noopener,noreferrer");if(radioId&&listener&&campaign)void sendAdEvent(radioId,listener,campaign,"click",Math.floor(Date.now()/FIVE),reportPlacement);}else setQr(v=>!v)}}>{art}{web&&<span className="r03-ad-cta">Saiba mais +</span>}</button>:<div className="nexo-ad-art">{art}</div>}{ready&&pauseCard}{!web&&qr&&clickable&&<aside className="nexo-ad-qr"><span>↗</span><div><QRCodeSVG value={m.link} size={240} level="M" includeMargin/></div></aside>}</div></>;
}
