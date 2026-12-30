import {lazy,Suspense,useCallback,useEffect,useMemo,useState,type ComponentProps} from "react";
import {TooltipProvider} from "@/components/ui/tooltip";
import {Toaster} from "@/components/ui/toaster";
import {Toaster as Sonner} from "@/components/ui/sonner";
import {useDesktopMusicMode} from "@/hooks/useDesktopMusicMode";
import {supabase} from "@/integrations/supabase/client";
import {installLocalSupabase} from "@/lib/localSupabase";
import {STATION_SETTINGS_ID} from "@/lib/vmixData";
import {readLocutorSnapshot} from "@/lib/locutorSnapshot";
import {createDesktopRequest} from "./LocalHouseMixWorkspace";
const Locutor=lazy(()=>import("@/pages/Promocoes"));
const Waiting=()=><div role="status" className="grid min-h-screen place-items-center bg-[#070b16] text-white">Abrindo o Locutor…</div>;

// "Abrir módulo locutor" of the House Mix menu: the same screen of the separate Locutor program, with the station's database.
export default function LocalLocutorWindow(){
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
  const locutor=useMemo<ComponentProps<typeof Locutor>["localLocutor"]>(()=>request&&ready?{slug,role:"operator",
    onSessionLost:async()=>{setReady(false);await signIn();},
    onExit:()=>window.close(),
    async request(operation,value){
      if(operation==="snapshot")return readLocutorSnapshot(request as never);
      if(operation==="media"||operation==="interactivity"||operation==="audience"||operation==="vmix-keys"||operation==="vmix-scores"||operation==="presenter-swap")return request(operation,value);
      throw Error("invalid_locutor_local_operation");
    },
    subscribe(notify){const off=request.subscribeCommercial?.(snapshot=>notify({connected:Boolean(snapshot),changed:Boolean(snapshot)}));return()=>off?.();},
  }:undefined,[request,ready,slug,signIn]);
  if(failed)return <main className="grid min-h-screen place-items-center bg-[#070b16]"><button type="button" className="rounded-full bg-[#0055ff] px-6 py-3 font-bold text-white" onClick={()=>void signIn()}>Tentar de novo</button></main>;
  if(!locutor)return <Waiting/>;
  return <TooltipProvider><Suspense fallback={<Waiting/>}><Locutor localLocutor={locutor}/></Suspense><Toaster/><Sonner/></TooltipProvider>;
}
