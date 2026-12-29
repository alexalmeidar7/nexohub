import {useCallback,useEffect,useMemo,useState} from "react";
import VmixControl from "@/pages/VmixControl";
import VmixControlSkeleton from "@/components/skeletons/VmixControlSkeleton";
import {LocalVmixData} from "@/lib/vmixData";
import {useDesktopMusicMode} from "@/hooks/useDesktopMusicMode";
import {fetchTrackCover,getTrackCoverSync} from "@/lib/musicCoverResolver";
import {Toaster as Sonner} from "@/components/ui/sonner";
import {followStationZone} from "@/lib/stationZone";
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
  useEffect(()=>ready&&request?followStationZone(request as never):undefined,[ready,request]);
  // The song on air comes from the main screen through the desktop.
  useEffect(()=>{
    let live=true,current="";
    // Kept in __lastPlayerMusicState too: the vMix page reads it if it opens after the song arrived.
    const publish=(titulo:string,artista:string,capa:string)=>{
      const detail={currentMusic:{titulo,artista,capa},displayArt:capa||null};
      (window as unknown as {__lastPlayerMusicState?:unknown}).__lastPlayerMusicState=detail;
      window.dispatchEvent(new CustomEvent("player:music",{detail}));
    };
    const show=(value:unknown)=>{
      const state=(value as {state?:{playable?:boolean;musica?:string;artista?:string}}|null)?.state;
      if(!live||!state)return;
      // Commercial break or a blocked song: the bar shows the station's logo and "Intervalo".
      if(!state.playable||!state.musica){current="";publish("BREAK","BREAK","");return;}
      const titulo=state.musica,artista=state.artista??"",key=titulo+"\n"+artista;
      const cached=getTrackCoverSync(titulo,artista)??"";
      publish(titulo,artista,cached);
      if(cached||current===key)return;
      current=key;
      void fetchTrackCover(titulo,artista).then(capa=>{if(live&&capa&&current===key)publish(titulo,artista,capa);}).catch(()=>{});
    };
    const off=desktop?.onLocalMusic?.(show);
    void desktop?.localMusic?.("last").then(show).catch(()=>{});
    return()=>{live=false;off?.();};
  },[desktop,ready]);
  if(failed)return <main className="min-h-screen grid place-items-center bg-[#111111] text-white">
    <button type="button" className="rounded-full bg-[#0055ff] px-6 py-3 font-bold" onClick={()=>void signIn()}>Tentar de novo</button>
  </main>;
  if(!ready||mode.kind!=="local"||!request)return <VmixControlSkeleton/>;
  return <LocalVmixData request={request} ownerId={mode.config.sourceOwner}>
    <VmixControl forcedConnected automationMode localAccount={{email}}/><Sonner/>
  </LocalVmixData>;
}
