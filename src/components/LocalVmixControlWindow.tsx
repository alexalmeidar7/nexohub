import {useCallback,useEffect,useMemo,useState} from "react";
import VmixControl from "@/pages/VmixControl";
import VmixControlSkeleton from "@/components/skeletons/VmixControlSkeleton";
import {LocalVmixData} from "@/lib/vmixData";
import {useDesktopMusicMode} from "@/hooks/useDesktopMusicMode";
import {createDesktopRequest} from "./LocalHouseMixWorkspace";

// The local vMix Control window: same VmixControl screen as online, fed by the station's database
// and the single local login (no cloud session, no second login).
export default function LocalVmixControlWindow(){
  const mode=useDesktopMusicMode();
  const desktop=window.houseMixDesktop;
  const request=useMemo(()=>desktop&&createDesktopRequest(desktop),[desktop]);
  const [ready,setReady]=useState(false),[failed,setFailed]=useState(false),[email,setEmail]=useState("");
  const signIn=useCallback(async()=>{
    if(!request)return;
    setFailed(false);
    for(let attempt=0;;attempt++){
      try{await request("login",{station:true});setReady(true);return;}
      catch{if(attempt>=20){setFailed(true);return;}await new Promise(r=>setTimeout(r,3000));}
    }
  },[request]);
  useEffect(()=>{void desktop?.localAccount?.("status").then(info=>setEmail(info?.email??"")).catch(()=>{});},[desktop]);
  useEffect(()=>{if(mode.kind==="local")void signIn();},[mode.kind,signIn]);
  // The song on air comes from the main screen through the desktop.
  useEffect(()=>{
    const show=(value:unknown)=>{
      const state=(value as {state?:{playable?:boolean;musica?:string;artista?:string}}|null)?.state;
      if(state?.playable&&state.musica)window.dispatchEvent(new CustomEvent("player:music",{detail:{currentMusic:{titulo:state.musica,artista:state.artista??"",capa:""}}}));
    };
    const off=desktop?.onLocalMusic?.(show);
    void desktop?.localMusic?.("last").then(show).catch(()=>{});
    return()=>off?.();
  },[desktop,ready]);
  if(failed)return <main className="min-h-screen grid place-items-center bg-[#111111] text-white">
    <button type="button" className="rounded-full bg-[#0055ff] px-6 py-3 font-bold" onClick={()=>void signIn()}>Tentar de novo</button>
  </main>;
  if(!ready||mode.kind!=="local"||!request)return <VmixControlSkeleton/>;
  return <LocalVmixData request={request} ownerId={mode.config.sourceOwner}>
    <VmixControl forcedConnected automationMode localAccount={{email}}/>
  </LocalVmixData>;
}
