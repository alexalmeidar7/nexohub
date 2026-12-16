import {useEffect,useState} from "react";

function sample(){
  const media=Array.from(document.querySelectorAll("audio,video"))
    .filter((m):m is HTMLMediaElement=>m instanceof HTMLMediaElement&&!m.paused&&!m.ended);
  const current=media.find(m=>!m.muted&&m.volume>0)??media[0];
  let buffer=0;
  if(current)for(let i=0;i<current.buffered.length;i++){
    if(current.buffered.start(i)<=current.currentTime&&current.currentTime<=current.buffered.end(i)){
      buffer=current.buffered.end(i)-current.currentTime;break;
    }
  }
  const video=media.find((m):m is HTMLVideoElement=>m instanceof HTMLVideoElement);
  const memory=(performance as Performance&{memory?:{usedJSHeapSize:number}}).memory;
  return {buffer:buffer.toFixed(1),video:video?video.videoWidth+" × "+video.videoHeight:"—",
    dropped:video?.getVideoPlaybackQuality?.().droppedVideoFrames??"—",
    memory:memory?Math.round(memory.usedJSHeapSize/1048576)+" MB":"—",online:navigator.onLine};
}

// NativeActivity KEYCODE_MENU. Local measurements only, no network or polling changes.
export function R30Performance(){
  const [visible,setVisible]=useState(false);
  const [values,setValues]=useState<ReturnType<typeof sample>>();
  useEffect(()=>{
    let count=0,last=0;
    function menu(e:KeyboardEvent){
      if(e.key!=="ContextMenu"||e.repeat||e.altKey||e.ctrlKey||e.metaKey)return;
      if(e.target instanceof Element&&e.target.closest("input,textarea,[contenteditable=true]"))return;
      e.preventDefault();
      const now=performance.now();
      count=now-last<1800?count+1:1;
      last=now;
      if(count===3){setVisible(v=>!v);count=0}
    }
    window.addEventListener("keydown",menu,true);
    return()=>window.removeEventListener("keydown",menu,true);
  },[]);
  useEffect(()=>{
    if(!visible)return;
    setValues(sample());
    const timer=setInterval(()=>setValues(sample()),1000);
    return()=>clearInterval(timer);
  },[visible]);
  if(!visible||!values)return null;
  return <aside className="r30-performance">
    <b>NEXO • Diagnóstico técnico</b>
    <span>{values.online?"Rede disponível":"Sem rede"}</span>
    <span>Memória JS {values.memory} • Buffer {values.buffer}s</span>
    <span>Vídeo {values.video} • Frames perdidos {values.dropped}</span>
    <small>Menu 3 vezes para ocultar</small>
  </aside>;
}
