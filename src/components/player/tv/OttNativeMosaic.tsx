import { useEffect,useRef,useState, type MutableRefObject } from "react";
import { Loader2, Volume2 } from "lucide-react";
import { useTwitchCast,TwitchCastSurface } from "./TwitchCast";
export type MosaicFeed={id:string;label:string;cover:string;url:string;available:boolean};
export type MosaicStatus="loading"|"playing"|"paused"|"offline"|"blocked";
export function mosaicYoutubeId(url:string):string|null {
 try{const u=new URL(url),host=u.hostname.toLowerCase();if(host==="youtu.be")return u.pathname.split("/")[1]||null;if(host==="youtube.com"||host.endsWith(".youtube.com"))return u.searchParams.get("v")||(/^\/(?:live|embed|shorts)\//.test(u.pathname)?u.pathname.split("/")[2]:null);return null;}catch{return null;}
}
export function MosaicOffline({cover}:{cover?:string}){return <div className="nexo-parity-offline r05-channel-offline r08-mosaic-offline" style={cover?{backgroundImage:`linear-gradient(#0007,#0007),url(${JSON.stringify(cover)})`}:undefined}><span><span>Opa!</span><span>Esse canal está offline agora.</span><span>Volte depois.</span></span></div>;}
export function MosaicCaption({label,audible}:{label:string;audible:boolean}){return <span className="nexo-mosaic-caption">{label}{audible&&<Volume2 size={18} aria-label="Áudio ativo"/>}</span>;}
/** Secondary stream stays mounted while its tile expands. Main stream is owned by Player.tsx. */
export function MosaicSecondary({channel,muted,volume,active,onStatus,toggleRef}:{channel:MosaicFeed;muted:boolean;volume:number;active:boolean;onStatus:(s:MosaicStatus)=>void;toggleRef:MutableRefObject<()=>void>}){
 const ytId=mosaicYoutubeId(channel.url);
 const yt=useTwitchCast(active&&!!ytId,muted,volume,active&&!!ytId,ytId||undefined);
 const media=useRef<HTMLVideoElement>(null);
 const [state,setState]=useState<MosaicStatus>("loading");
 const [attempt,setAttempt]=useState(0);
 const status:MosaicStatus=ytId?(yt.status==="error"||yt.liveStatus==="offline"?"offline":yt.status):state;
 useEffect(()=>{onStatus(status);},[status,onStatus]);
 useEffect(()=>{
  const el=media.current;if(!active||ytId||!el)return;
  let live=true;let destroy:(()=>void)|undefined;let paused=false;
  const ready=()=>{if(live)setState("playing");};
  const waiting=()=>{if(live&&!paused)setState("loading");};
  const fail=()=>{if(live)setState("offline");};
  const pause=()=>{if(live&&paused)setState("paused");};
  const play=()=>{void el.play().catch(()=>{if(live)setState("blocked");});};
  toggleRef.current=()=>{if(el.error||el.ended){setAttempt(x=>x+1);return;}if(el.paused){paused=false;play();}else{paused=true;el.pause();}};
  el.addEventListener("playing",ready);el.addEventListener("waiting",waiting);el.addEventListener("stalled",waiting);el.addEventListener("error",fail);el.addEventListener("ended",fail);el.addEventListener("pause",pause);
  setState("loading");
  if(/\.m3u8(?:$|[?#])/i.test(channel.url)&&!el.canPlayType("application/vnd.apple.mpegurl")){
   void import("hls.js").then(({default:Hls})=>{if(!live)return;if(!Hls.isSupported()){fail();return;}const engine=new Hls({capLevelToPlayerSize:true,maxBufferLength:16,maxMaxBufferLength:30,backBufferLength:5});destroy=()=>engine.destroy();let errors=0;engine.on(Hls.Events.MANIFEST_PARSED,play);engine.on(Hls.Events.ERROR,(_e,data)=>{if(!data.fatal)return;if(errors++<2){if(data.type===Hls.ErrorTypes.NETWORK_ERROR)engine.startLoad();else if(data.type===Hls.ErrorTypes.MEDIA_ERROR)engine.recoverMediaError();else fail();}else fail();});engine.loadSource(channel.url);engine.attachMedia(el);}).catch(fail);
  }else{el.src=channel.url;play();}
  const timeout=window.setTimeout(()=>{if(live&&!paused&&el.readyState<2)setState("offline");},30000);
  const visibility=()=>{if(document.hidden)el.pause();else if(!paused)play();};document.addEventListener("visibilitychange",visibility);
  return()=>{live=false;clearTimeout(timeout);document.removeEventListener("visibilitychange",visibility);destroy?.();el.removeEventListener("playing",ready);el.removeEventListener("waiting",waiting);el.removeEventListener("stalled",waiting);el.removeEventListener("error",fail);el.removeEventListener("ended",fail);el.removeEventListener("pause",pause);el.pause();el.removeAttribute("src");el.load();toggleRef.current=()=>{};};
 },[active,channel.url,ytId,attempt,toggleRef]);
 useEffect(()=>{if(ytId&&active)toggleRef.current=yt.toggle;},[ytId,active,yt.toggle,toggleRef]);
 useEffect(()=>{const el=media.current;if(el){el.muted=muted;el.volume=Math.max(0,Math.min(1,volume));}},[muted,volume]);
 return <>{ytId?<TwitchCastSurface host={yt.host} status={status==="offline"?"offline":yt.status} hideError/>:<video ref={media} muted={muted} playsInline preload="auto" className="nexo-mosaic-media"/>}{(status==="offline"||ytId&&yt.liveStatus==="offline")&&<MosaicOffline cover={channel.cover}/>}
 {status==="loading"&&<span className="nexo-mosaic-wait" role="status" aria-label="Carregando streaming"><Loader2/></span>}</>;
}
