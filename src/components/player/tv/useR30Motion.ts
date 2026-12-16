import {useEffect,useState} from "react";

export function useVideoTrackWindow(channel?:string){
 const [active,setActive]=useState<string>();
 useEffect(()=>{
  setActive(undefined);
  if(!channel)return;
  const show=setTimeout(()=>setActive(channel),2000);
  const hide=setTimeout(()=>setActive(undefined),6000);
  return ()=>{clearTimeout(show);clearTimeout(hide)};
 },[channel]);
 return !!channel && active===channel;
}

export function useInvitation(enabled:boolean,channel?:string){
 const [visible,setVisible]=useState(false);
 useEffect(()=>{
  setVisible(false);
  if(!enabled)return;
  let timer:ReturnType<typeof setTimeout>;
  function show(){
   setVisible(true);
   timer=setTimeout(()=>{setVisible(false);timer=setTimeout(show,80000)},10000);
  }
  function reset(){
   clearTimeout(timer);
   setVisible(false);
   if(!document.hidden)timer=setTimeout(show,90000);
  }
  reset();
  const events=["pointerdown","keydown","visibilitychange"];
  events.forEach(event=>document.addEventListener(event,reset,true));
  return ()=>{clearTimeout(timer);events.forEach(event=>document.removeEventListener(event,reset,true))};
 },[enabled,channel]);
 return enabled&&visible;
}
