import {useEffect,useRef} from "react";
import {ChevronLeft} from "lucide-react";

export const pauseVideo=(url:string)=>/\.(mp4|webm|m3u8|mov|m4v)$/i.test(url.split(/[?#]/)[0]);

export function PauseVideo({url,ready,failed}:{url:string;ready:(url:string)=>void;failed:(url:string)=>void}){
 const ref=useRef<HTMLVideoElement>(null);
 useEffect(()=>{
  const video=ref.current!;
  let stopped=false,dispose:(()=>void)|undefined;
  const fail=()=>{if(!stopped)failed(url)};
  const play=()=>{if(!stopped&&!document.hidden)void video.play().catch(fail)};
  const visibility=()=>document.hidden?video.pause():play();
  document.addEventListener("visibilitychange",visibility);
  if(/\.m3u8(?:[?#]|$)/i.test(url)&&!video.canPlayType("application/vnd.apple.mpegurl")){
   void import("hls.js").then(({default:Hls})=>{
    if(stopped)return;
    if(!Hls.isSupported())return fail();
    const hls=new Hls({maxBufferLength:10,capLevelToPlayerSize:true});
    dispose=()=>hls.destroy();
    hls.on(Hls.Events.ERROR,(_,data)=>{if(data.fatal)fail()});
    hls.on(Hls.Events.MANIFEST_PARSED,play);
    hls.loadSource(url);hls.attachMedia(video);
   }).catch(fail);
  }else{video.src=url;play()}
  return ()=>{stopped=true;document.removeEventListener("visibilitychange",visibility);dispose?.();video.pause();video.removeAttribute("src");video.load()};
 },[url,failed]);
 return <video ref={ref} muted playsInline loop onPlaying={()=>ready(url)} onError={()=>failed(url)} aria-label="Publicidade"/>;
}

export function PauseCard({resume,photo,seal,title,episode}:{episode?:string;resume:()=>void;photo?:string|null;seal?:string|null;title:string}){
 const back=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  const previous=document.activeElement;
  back.current?.focus({preventScroll:true});
  return ()=>{if(previous instanceof HTMLElement&&previous.isConnected)previous.focus({preventScroll:true})};
 },[]);
 return <>
  <aside className="r30-pause-card">
   {photo&&<img className="r30-pause-person" src={photo} alt=""/>}
   <strong>{episode||"AGORA NO AR"}</strong>
   {seal?<img className="r30-pause-seal" src={seal} alt={title}/>:<b>{title}</b>}
  </aside>
  <button type="button" className="r30-resume" ref={back} aria-label="Retomar reprodução" onClick={resume}><ChevronLeft/></button>
 </>;
}
