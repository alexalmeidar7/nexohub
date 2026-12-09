import {useEffect,useState,Suspense,lazy} from "react";
import {Button} from "@/components/ui/button";
import {useDesktopMusicMode} from "@/hooks/useDesktopMusicMode";
import LocalMusicPanel from "./LocalMusicHomologation";
const ProgramaForm=lazy(()=>import("./ProgramaForm"));

// Deliberately separate from AuthProvider: this workspace only exposes modules
// with a local operator contract. Never create a fake Supabase User or Session.
export default function LocalHouseMixWorkspace(){
  const mode=useDesktopMusicMode();
  const [tab,setTab]=useState<"music"|"programs">("music");
  const [programState,setProgramState]=useState<"checking"|"ready"|"blocked">("checking");
  const owner=mode.kind==="local"?mode.config.owner:null;
  useEffect(()=>{
    if(!owner)return;
    const bridge=window.houseMixDesktop?.localPrograms;
    if(!bridge){setProgramState("blocked");return;}
    let active=true;
    void bridge("status").then(value=>{
      if(active)setProgramState((value as {owner?:string}|null)?.owner===owner?"ready":"blocked");
    }).catch(()=>{if(active)setProgramState("blocked");});
    return()=>{active=false;};
  },[owner]);
  if(mode.kind!=="local")return <main className="p-6"><h1 className="font-semibold">House Mix — acesso local</h1><p role="status">{mode.kind==="pending"?"Verificando configuração…":mode.kind==="blocked"?mode.reason:"Servidor local não habilitado."}</p></main>;
  return <div className="h-screen flex flex-col bg-background text-foreground">
    <header className="border-b px-6 py-4 flex gap-3 items-center flex-wrap">
      <h1 className="font-semibold mr-3">House Mix Desktop • operação local candidata</h1>
      <Button variant={tab==="music"?"default":"outline"} onClick={()=>setTab("music")}>Música no Ar</Button>
      <Button variant={tab==="programs"?"default":"outline"} disabled={programState!=="ready"} onClick={()=>setTab("programs")}>Programas</Button>
    </header>
    <p className="px-6 py-2 text-sm text-muted-foreground">Somente módulos migrados estão disponíveis neste modo. Sessões locais independentes; demais módulos ainda não homologados.</p>
    {programState==="blocked"&&<p className="px-6 text-sm">Programas não está provisionado para esta emissora.</p>}
    <div className="flex-1 overflow-y-auto">
      <div hidden={tab!=="music"}><LocalMusicPanel operational expectedOwner={mode.config.sourceOwner} autoStart/></div>
      {programState==="ready"&&<div hidden={tab!=="programs"} className="p-6"><Suspense fallback={<p>Carregando Programas…</p>}><ProgramaForm effectiveUserId={mode.config.sourceOwner}/></Suspense></div>}
    </div>
  </div>;
}
