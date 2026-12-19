import type { LocalHmoTab } from "@/lib/hmoEntry";
import { lazy,Suspense,useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createHmoCommercialClient,type HmoMusicSnapshot } from "@/lib/hmoLocalCommercial";
import { projectLocalMusic } from "@/lib/localMusicProjection";
import type { ComponentProps } from "react";
import PromocoesPage from "./PromocoesPage";
import TestemunhaisPage from "./TestemunhaisPage";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import PlayerAdsPage from "./PlayerAdsPage";
import ProgramaForm, { BrowserProgramMedia } from "./ProgramaForm";
import LocalScripts from "./LocalScripts";
import LocalInteractivityPanel from "./LocalInteractivityPanel";
import LocalMusicCatalog from "./LocalMusicCatalog";
import LocalMusicBlocked from "./LocalMusicBlocked";
import LocalPresenterCatalog from "./LocalPresenterCatalog";
const PromocoesKiosk=lazy(()=>import("@/pages/Promocoes"));
const ClientesPage=lazy(()=>import("./ClientesPage"));
const AgendaPage=lazy(()=>import("./AgendaPage"));
const ConfigTelaPromoPage=lazy(()=>import("./ConfigTelaPromoPage"));
const LogosPatrocinadoresPage=lazy(()=>import("./LogosPatrocinadoresPage"));
const CenariosEstudioPage=lazy(()=>import("./CenariosEstudioPage"));
const CenariosEstudioWebPage=lazy(()=>import("./CenariosEstudioWebPage"));
const BroadcastPage=lazy(()=>import("./BroadcastPage"));
const LocalTpWorkspace=lazy(()=>import("./tp/LocalTpWorkspace"));
const TeleprompterPage=lazy(()=>import("./TeleprompterPage"));
const BlitzPage=lazy(()=>import("./BlitzPage"));

function LocalOnAir({observe}:{observe:ReturnType<typeof createHmoCommercialClient>["observeMusic"]}){
  const [snapshot,setSnapshot]=useState<HmoMusicSnapshot>();
  const [connected,setConnected]=useState<boolean>();
  useEffect(()=>observe(value=>{
    setConnected(Boolean(value));
    if(value)setSnapshot(value);
  }),[observe]);
  const current=projectLocalMusic(snapshot??null);
  return <section className="space-y-3">
    <div className="rounded-md border p-4">
      <p className="text-sm text-muted-foreground">Música no ar</p>
      <h2 className="text-xl">{current?.titulo??(connected===undefined?"Carregando…":"Sem faixa no ar")}</h2>
      {current?.artista&&<p>{current.artista}</p>}
      {current?.curiosidade&&<p>{current.curiosidade}</p>}
      {connected===false&&<p role="status">Conexão local indisponível.</p>}
    </div>
    {!!snapshot?.history.length&&<details><summary>Últimas músicas</summary>
      <ul className="divide-y">{snapshot.history.map(row=><li className="py-2" key={row.id}>{row.artista} — {row.musica}</li>)}</ul>
    </details>}
  </section>;
}

export default function LocalHmoCommercial({initialTab="promotions",onlineHref,scene,tpView}:{tpView?:"menu"|"tp"|"controlar";initialTab?:LocalHmoTab;onlineHref?:string;scene?:{slug:string;id:string;slot:number}}) {
  const client = useMemo(()=>createHmoCommercialClient(),[]);
  const [station,setStation] = useState<Awaited<ReturnType<typeof client.login>>>();
  const [tab,setTab] = useState<LocalHmoTab>(initialTab);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const signOut=useCallback(async()=>{
    setStation(undefined);setBusy(true);
    try{await client.logout();}catch{/* Session credentials are cleared by the client. */}
    finally{setBusy(false);}
  },[client]);
  const slug=station?.slug,locutorRole=station?.locutorRole;
  const locutor=useMemo<ComponentProps<typeof PromocoesKiosk>["localLocutor"]>(()=>slug&&locutorRole?{
    slug,role:locutorRole,request:client.locutor,onSessionLost:signOut,
    subscribe:client.subscribeLocutor,
  }:undefined,[client,slug,locutorRole,signOut]);
  const updateProgramOptions = useCallback((programs:{id:string;nome:string;estudio?:string;horario_inicio?:string}[])=>{
    setStation(current=>current?{...current,programs}:current);
  },[]);
  async function login(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy)return;
    const form=event.currentTarget;
    const fields=new FormData(form);
    setBusy(true);setError("");
    try {
      const current=await client.login(String(fields.get("email")),String(fields.get("password")));
      if(scene&&scene.slug!==current.slug.toLowerCase()){
        await client.logout().catch(()=>{});
        setError("Este cenário pertence a outra emissora.");
        return;
      }
      setStation(current);
    }
    catch {setError("Não foi possível entrar na operação local desta emissora.");}
    finally {form.reset();setBusy(false);}
  }
  if(tpView&&station)return <Suspense fallback={<p role="status">Carregando teleprompter...</p>}>
    <LocalTpWorkspace client={client} initialView={tpView} onLogout={signOut}/>
  </Suspense>;

  if(scene&&station) return <div className="fixed inset-0 overflow-hidden bg-black text-white">
    <Suspense fallback={<p role="status">Carregando cenário...</p>}><CenariosEstudioWebPage
      effectiveUserId={station.owner} localRequest={client.request} localPrograms={station.programs}
      observeMusic={client.observeMusic} previewId={scene.id} previewSlot={scene.slot} stationSlug={station.slug}
      onSessionLost={signOut}/></Suspense>
  </div>;

  return <main className="mx-auto max-w-6xl space-y-4 p-5">
    <h1 className="text-xl font-semibold">{scene ? "Cenário Web" : "House Mix Online"}</h1>
    {station ? <>
      <nav aria-label="Módulos do House Mix" className="flex flex-wrap gap-2">
        <Button aria-pressed={tab==="programs"} variant={tab==="programs"?"default":"outline"} onClick={()=>setTab("programs")}>Programas</Button>
        <Button aria-pressed={tab==="presenters"} variant={tab==="presenters"?"default":"outline"} onClick={()=>setTab("presenters")}>Apresentadores</Button>
        <Button aria-pressed={tab==="clients"} variant={tab==="clients"?"default":"outline"} onClick={()=>setTab("clients")}>Clientes</Button>
        <Button aria-pressed={tab==="agenda"} variant={tab==="agenda"?"default":"outline"} onClick={()=>setTab("agenda")}>Agenda</Button>
        <Button aria-pressed={tab==="blitz"} variant={tab==="blitz"?"default":"outline"} onClick={()=>setTab("blitz")}>Blitz</Button>
        <Button aria-pressed={tab==="scripts"} variant={tab==="scripts"?"default":"outline"} onClick={()=>setTab("scripts")}>Roteiros</Button>
        <Button aria-pressed={tab==="poll"} onClick={()=>setTab("poll")}>Enquetes</Button>
        <Button aria-pressed={tab==="battle"} onClick={()=>setTab("battle")}>Batalha Musical</Button>
        <Button aria-pressed={tab==="quiz"} onClick={()=>setTab("quiz")}>Quiz</Button>
        <Button aria-pressed={tab==="interactivity"} variant={tab==="interactivity"?"default":"outline"} onClick={()=>setTab("interactivity")}>Interatividade</Button>
        <Button aria-pressed={tab==="teleprompters"} onClick={()=>setTab("teleprompters")}>Teleprompter</Button>
        <Button aria-pressed={tab==="broadcast"} onClick={()=>setTab("broadcast")}>Broadcast</Button>
        <Button aria-pressed={tab==="studio-images"} onClick={()=>setTab("studio-images")}>Cenários por imagens</Button>
        <Button aria-pressed={tab==="studio-web"} onClick={()=>setTab("studio-web")}>Cenários Web</Button>
        <Button aria-pressed={tab==="logos"} onClick={()=>setTab("logos")}>Logos de Patrocinadores</Button>
        <Button aria-pressed={tab==="promo-screen"} onClick={()=>setTab("promo-screen")}>Tela de Promo??es</Button>
        <Button aria-pressed={tab==="locutor"} variant={tab==="locutor"?"default":"outline"} onClick={()=>setTab("locutor")}>Locutor</Button>
        <Button aria-pressed={tab==="music"} variant={tab==="music"?"default":"outline"} onClick={()=>setTab("music")}>Catálogo musical</Button>
        <Button aria-pressed={tab==="promotions"} variant={tab==="promotions"?"default":"outline"} onClick={()=>setTab("promotions")}>Promoções</Button>
        <Button aria-pressed={tab==="citations"} variant={tab==="citations"?"default":"outline"} onClick={()=>setTab("citations")}>Citações</Button>
        <Button aria-pressed={tab==="campaigns"} variant={tab==="campaigns"?"default":"outline"} onClick={()=>setTab("campaigns")}>Campanhas ADS</Button>
        <Button variant="ghost" onClick={()=>void signOut()}>Sair</Button>
      </nav>
      <p className="text-sm text-muted-foreground">{station.slug}</p>
      {tab==="programs" ? <BrowserProgramMedia.Provider value={client.request}><ProgramaForm effectiveUserId={station.owner} browserRequest={client.request} onLocalProgramOptions={updateProgramOptions}/></BrowserProgramMedia.Provider> :
        tab==="presenters" ? <LocalPresenterCatalog request={client.request}/> :
        tab==="clients" ? <Suspense fallback={<p role="status">Carregando Clientes…</p>}><ClientesPage effectiveUserId={station.owner} localRequest={client.request}/></Suspense> :
        tab==="agenda" ? <Suspense fallback={<p role="status">Carregando Agenda…</p>}><AgendaPage effectiveUserId={station.owner} localRequest={client.request}/></Suspense> :
        tab==="blitz" ? <Suspense fallback={<p role="status">Carregando Blitz…</p>}><BlitzPage effectiveUserId={station.owner} localRequest={client.request}/></Suspense> :
        tab==="scripts" ? <LocalScripts request={client.request} subscribe={client.request.subscribeScripts}/> :
        tab==="poll"||tab==="battle"||tab==="quiz" ? <LocalInteractivityPanel bridge={client.request} primary kind={tab}/> :
        tab==="interactivity" ? <LocalInteractivityPanel bridge={client.request} primary/> :
        tab==="teleprompters" ? <Suspense fallback={<p role="status">Carregando teleprompters...</p>}><a className="text-sm underline" href="/tp-externo?hmo=local" target="_blank" rel="noreferrer">Abrir operação do TP</a>
          <TeleprompterPage localRequest={client.request}/></Suspense> :
        tab==="broadcast" ? <Suspense fallback={<p role="status">Carregando Broadcast...</p>}><BroadcastPage effectiveUserId={station.owner} localRequest={client.request}/></Suspense> :
        tab==="studio-images" ? <Suspense fallback={<p role="status">Carregando cenários...</p>}>
          <CenariosEstudioPage effectiveUserId={station.owner} localRequest={client.request}/>
        </Suspense> :
        tab==="studio-web" ? <Suspense fallback={<p role="status">Carregando cenários...</p>}><CenariosEstudioWebPage
          effectiveUserId={station.owner} localRequest={client.request} localPrograms={station.programs} observeMusic={client.observeMusic}
          stationSlug={station.slug} onSessionLost={signOut}
          previewId={new URLSearchParams(location.search).get("preview")??undefined}
          previewSlot={Number(new URLSearchParams(location.search).get("slot")??0)}/></Suspense> :
        tab==="logos" ? <Suspense fallback={<p role="status">Carregando logos...</p>}><LogosPatrocinadoresPage effectiveUserId={station.owner} localRequest={client.request} localPrograms={station.programs}/></Suspense> :
        tab==="promo-screen" ? <Suspense fallback={<p role="status">Carregando configura??o?</p>}><ConfigTelaPromoPage effectiveUserId={station.owner} localRequest={client.request}
          renderLocalPreview={config=>locutor && <div ref={node=>{if(node)node.inert=true;}} className="overflow-hidden rounded-xl">
            <PromocoesKiosk standaloneOwner={station.owner} localLocutor={locutor} localPreview={config}/>
          </div>}/></Suspense> :
        tab==="locutor" ? <Suspense fallback={<p role="status">Carregando o Locutor…</p>}><PromocoesKiosk standaloneOwner={station.owner} localLocutor={locutor}/></Suspense> :
        tab==="music" ? <><LocalOnAir observe={client.observeMusic}/><LocalMusicCatalog call={client.music} writer={station.musicWriter}/><LocalMusicBlocked call={client.music} writer={station.musicWriter}/></> :
        tab==="campaigns" ? <PlayerAdsPage userId={station.owner} localRequest={client.request} localPrograms={station.programs}/> :
        tab==="promotions" ? <PromocoesPage effectiveUserId={station.owner} localRequest={client.request}/> :
        <TestemunhaisPage effectiveUserId={station.owner} localRequest={client.request} localProgramOptions={station.programs}/>}
    </> : <form className="max-w-md space-y-3" onSubmit={login}>
      <label className="block">E-mail do operador <Input name="email" type="email" required autoComplete="username"/></label>
      <label className="block">Senha local <Input name="password" type="password" required autoComplete="current-password"/></label>
      <Button type="submit" disabled={busy}>Entrar</Button>
      {error&&<p role="alert">{error}</p>}
      {onlineHref&&<a className="block text-sm underline" href={onlineHref}>Abrir a vers?o online</a>}
    </form>}
    <Toaster/>
    <Sonner/>
  </main>;
}
