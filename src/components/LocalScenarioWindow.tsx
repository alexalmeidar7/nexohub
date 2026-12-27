import {lazy,Suspense,useCallback,useEffect,useMemo,useState} from "react";
import {LocalStationAuth} from "@/hooks/useAuth";
import {useDesktopMusicMode} from "@/hooks/useDesktopMusicMode";
import {supabase} from "@/integrations/supabase/client";
import {installLocalSupabase} from "@/lib/localSupabase";
import {STATION_SETTINGS_ID} from "@/lib/vmixData";
import {createDesktopRequest} from "./LocalHouseMixWorkspace";
const CenarioTela=lazy(()=>import("@/pages/CenarioTela"));
const CenarioTelaFull=lazy(()=>import("@/pages/CenarioTelaFull"));

// The screen of the Cenário Interativo in local mode: the same pages as online, fed by the station's database.
export default function LocalScenarioWindow({full}:{full:boolean}){
  const mode=useDesktopMusicMode();
  const desktop=window.houseMixDesktop;
  const request=useMemo(()=>desktop&&createDesktopRequest(desktop),[desktop]);
  const [ready,setReady]=useState(false),[failed,setFailed]=useState(false);
  const signIn=useCallback(async()=>{
    if(!request)return;
    setFailed(false);
    for(let attempt=0;;attempt++){
      try{await request("login",{station:true});setReady(true);return;}
      catch{if(attempt>=20){setFailed(true);return;}await new Promise(done=>setTimeout(done,3000));}
    }
  },[request]);
  const owner=mode.kind==="local"?mode.config.sourceOwner:null,slug=mode.kind==="local"?mode.config.slug??"":"";
  useMemo(()=>{if(request&&owner)installLocalSupabase(supabase as unknown as Parameters<typeof installLocalSupabase>[0],request,{owner,slug},STATION_SETTINGS_ID);},[request,owner,slug]);
  useEffect(()=>{if(owner)void signIn();},[owner,signIn]);
  if(failed)return <main className="grid min-h-screen place-items-center bg-[#080d18]">
    <button type="button" className="rounded-full bg-[#0055ff] px-6 py-3 font-bold text-white" onClick={()=>void signIn()}>Tentar de novo</button></main>;
  if(!ready||!owner)return <div className="min-h-screen bg-[#080d18]"/>;
  return <Suspense fallback={<div className="min-h-screen bg-[#080d18]"/>}>
    <LocalStationAuth owner={owner} email="" slug={slug}>{full?<CenarioTelaFull/>:<CenarioTela/>}</LocalStationAuth></Suspense>;
}
