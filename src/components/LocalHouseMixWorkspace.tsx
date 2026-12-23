import {useCallback,useEffect,useMemo,useState,Suspense,lazy} from "react";
import type {CommercialRow,LocalProgramsRequest} from "@/hooks/useLocalCommercial";
import type {LocalMusicSnapshot} from "@/lib/localMusicProjection";
import type {TpClient} from "./tp/tp-local";
import type {ComponentProps} from "react";
import {Button} from "@/components/ui/button";
import {useDesktopMusicMode} from "@/hooks/useDesktopMusicMode";
import LocalMusicPanel from "./LocalMusicHomologation";
import SystemStatusChip from "./SystemStatusChip";
import PairWorkstation from "./PairWorkstation";
import { TooltipProvider } from "@/components/ui/tooltip";
import {LocalVmixData} from "@/lib/vmixData";
import {LocalSorteiosData} from "@/lib/sorteiosData";
import LocalOnlineOnlyModule from "./LocalOnlineOnlyModule";
import LoginScreen from "./LoginScreen";
import {LocalReportsData} from "@/lib/reportsData";
const ProgramaForm=lazy(()=>import("./ProgramaForm"));
const AgendaPage=lazy(()=>import("./AgendaPage"));
const ClientesPage=lazy(()=>import("./ClientesPage"));
const BlitzPage=lazy(()=>import("./BlitzPage"));
const PlayerAdsPage=lazy(()=>import("./PlayerAdsPage"));
const LocalPresenterCatalog=lazy(()=>import("./LocalPresenterCatalog"));
const LogosPatrocinadoresPage=lazy(()=>import("./LogosPatrocinadoresPage"));
const LocalInteractivityPanel=lazy(()=>import("./LocalInteractivityPanel"));
const BroadcastPage=lazy(()=>import("./BroadcastPage"));
const CenariosEstudioPage=lazy(()=>import("./CenariosEstudioPage"));
const CenariosEstudioWebPage=lazy(()=>import("./CenariosEstudioWebPage"));
const TeleprompterPage=lazy(()=>import("./TeleprompterPage"));
const LocalTpWorkspace=lazy(()=>import("./tp/LocalTpWorkspace"));
const ConfigTelaPromoPage=lazy(()=>import("./ConfigTelaPromoPage"));
const PromocoesKiosk=lazy(()=>import("@/pages/Promocoes"));
const VmixPage=lazy(()=>import("./VmixPage"));
const SorteiosPage=lazy(()=>import("./SorteiosPage"));
const LocalAudienceHistory=lazy(()=>import("./LocalAudienceHistory"));
const RelatoriosPage=lazy(()=>import("./RelatoriosPage"));
const operationalTabs=[
  ["music","Música no Ar"],["vmix","vMix"],["programs","Programas"],["presenters","Apresentadores"],["agenda","Agenda"],
  ["scripts","Roteiros"],["clients","Clientes"],["blitz","Blitz"],["logos","Logos de Patrocinadores"],
  ["citations","Citações"],["promotions","Promoções"],["campaigns","Campanhas ADS"],
  ["broadcast","Broadcast"],["studio-images","Cenários por imagens"],["studio-web","Cenários Web"],["teleprompters","Teleprompter"],
  ["promo-screen","Tela de Promoções"],["sorteios","Sorteios"],["audience","Audiência"],["social","Redes sociais"],["site","Site"],["link-bio","Link Bio"],["reports","Relatórios"],
  ["poll","Enquetes"],["battle","Batalha Musical"],["quiz","Quiz"],["interactivity","Interatividade"],
] as const;
type OperationalTab=typeof operationalTabs[number][0];

function createDesktopRequest(desktop:NonNullable<Window["houseMixDesktop"]>) {
  const bridge=desktop.localPrograms;
  if(!bridge)return undefined;
  const call:LocalProgramsRequest=(operation,value)=>bridge(operation,value);
  call.adsReport=campaign=>call("commercial-report",campaign) as ReturnType<NonNullable<LocalProgramsRequest["adsReport"]>>;
  call.blitzHistory=()=>call("blitz-history") as ReturnType<NonNullable<LocalProgramsRequest["blitzHistory"]>>;
  call.scriptTicker=selected=>call("script-ticker",selected);
  const studioXml=async(kind:"broadcast"|"studio-images")=>{
    const xml=await call("studio-xml",kind);
    if(typeof xml!=="string")throw Error("invalid_studio_xml");
    return new Blob([xml],{type:"application/xml"});
  };
  call.broadcastXml=()=>studioXml("broadcast");
  call.studioImagesXml=()=>studioXml("studio-images");
  call.studioScene=async id=>await call("studio-scene",id) as CommercialRow;
  call.findAgendaScript=async(program,airDate)=>{
    const result=await call("agenda-script",{program,airDate}) as {rows?:{id:string;data?:{inactive?:boolean}}[]};
    if(!Array.isArray(result?.rows))throw Error("invalid_script_page");
    return result.rows.find(row=>!row.data?.inactive)?.id;
  };
  call.mediaBlob=async(hash,signal)=>{
    signal.throwIfAborted();
    const value=await call("media",hash);
    signal.throwIfAborted();
    if(typeof value!=="string")throw Error("invalid_local_media");
    const split=value.indexOf(",");
    const mime=/^data:([a-z0-9/]+);base64$/.exec(value.slice(0,split))?.[1];
    if(!mime)throw Error("invalid_local_media");
    return new Blob([Uint8Array.from(atob(value.slice(split+1)),character=>character.charCodeAt(0))],{type:mime});
  };
  if(desktop.onLocalPrograms)call.subscribePrograms=notify=>{
    let live=true;
    let received=false;
    const unsubscribe=desktop.onLocalPrograms!(snapshot=>{received=true;notify(snapshot);});
    void call("list").then(snapshot=>{if(live&&!received)notify(snapshot);}).catch(()=>{if(live&&!received)notify(null);});
    return ()=>{live=false;unsubscribe();};
  };
  if(desktop.onLocalCommercial){
    let subscribers=0;
    call.subscribeCommercial=notify=>{
      const unsubscribe=desktop.onLocalCommercial!(notify);
      if(++subscribers===1)void call("commercial-watch").catch(()=>{});
      return ()=>{
        unsubscribe();
        if(--subscribers===0)void call("commercial-unwatch").catch(()=>{});
      };
    };
  }
  return call;
}

function DesktopTeleprompter({request}:{request:LocalProgramsRequest}){
  const [operating,setOperating]=useState(false);
  const client=useMemo<TpClient>(()=>{
    type Listener=Parameters<TpClient["teleprompter"]["subscribe"]>[0];
    const listeners=new Set<Listener>();
    let cursor:string|undefined,generation:string|undefined;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let busy=false,failures=0;
    async function read(){
      if(busy||!listeners.size)return;
      busy=true;
      try{
        const next=await request("teleprompter",{action:"read",after:cursor,generation}) as {
          cursor:string;generation:string;events:Parameters<Listener>[0][];
        };
        if(typeof next?.cursor!=="string"||typeof next.generation!=="string"||!Array.isArray(next.events))throw Error("invalid_teleprompter_snapshot");
        cursor=next.cursor;generation=next.generation;failures=0;
        for(const event of next.events)for(const notify of listeners)notify(event);
      }catch{
        failures++;
      }finally{
        busy=false;
        if(listeners.size)timer=setTimeout(read,Math.min(8000,500*2**Math.min(failures,4)));
      }
    }
    return {request,teleprompter:{
      ensureActive:()=>request("teleprompter",{action:"ensure"}),
      send:event=>request("teleprompter",{action:"send",event}),
      subscribe(notify){
        listeners.add(notify);
        if(listeners.size===1)void read();
        return ()=>{
          listeners.delete(notify);
          if(!listeners.size)clearTimeout(timer);
        };
      },
    }};
  },[request]);
  return operating?<LocalTpWorkspace client={client} initialView="menu" inline onLogout={()=>setOperating(false)}/>:
    <><Button type="button" onClick={()=>setOperating(true)}>Abrir operação do teleprompter</Button>
      <TeleprompterPage localRequest={request}/></>;
}

function DesktopPromoScreen({request,owner,slug}:{request:LocalProgramsRequest;owner:string;slug:string}){
  const [expired,setExpired]=useState(false);
  const locutor=useMemo<NonNullable<ComponentProps<typeof PromocoesKiosk>["localLocutor"]>>(()=>({
    slug,role:"viewer",
    onSessionLost:async()=>setExpired(true),
    async request(operation,value){
      if(operation==="media")return request(operation,value);
      if(operation!=="snapshot")throw Error("invalid_preview_operation");
      const list=async(domain:"promotions"|"citations"|"promo-screen")=>{
        try{return await request("commercial-list",domain);}
        catch(error){if(String(error).includes("commercial_import_required"))return null;throw error;}
      };
      const [programs,promotions,citations,promoScreen]=await Promise.all([
        request("list"),list("promotions"),list("citations"),list("promo-screen"),
      ]);
      return {programs,promotions,citations,promoScreen};
    },
    subscribe(notify){
      const off=request.subscribeCommercial?.(snapshot=>notify({connected:Boolean(snapshot),changed:Boolean(snapshot)}));
      return ()=>off?.();
    },
  }),[request,slug]);
  return <ConfigTelaPromoPage effectiveUserId={owner} localRequest={request}
    renderLocalPreview={config=>expired?<p role="status">Sessão local expirada.</p>:
      <div ref={node=>{if(node)node.inert=true;}} className="overflow-hidden rounded-xl">
        <PromocoesKiosk standaloneOwner={owner} localLocutor={locutor} localPreview={config}/>
      </div>}/>;
}

function StudioFeedPath({slug,filename}:{slug:string;filename:"broadcast.xml"|"cenarios-estudio.xml"}){
  const [path,setPath]=useState("");
  useEffect(()=>{
    let live=true;
    void window.houseMixDesktop?.getXmlPath(slug,filename).then(value=>{if(live)setPath(value);}).catch(()=>{});
    return ()=>{live=false;};
  },[slug,filename]);
  if(!path)return null;
  return <div className="flex items-center gap-2">
    <label className="min-w-0 flex-1 text-sm">Arquivo local do vMix
      <input readOnly value={path} className="block w-full rounded border bg-background px-2 py-1 font-mono"/>
    </label>
    <Button type="button" variant="outline" onClick={()=>void navigator.clipboard.writeText(path)}>Copiar caminho</Button>
  </div>;
}

// Deliberately separate from AuthProvider: this workspace only exposes modules
// with a local operator contract. Never create a fake Supabase User or Session.
export default function LocalHouseMixWorkspace(){
  const mode=useDesktopMusicMode();
  const desktop=window.houseMixDesktop;
  const pairingRecovery=desktop&&<PairWorkstation desktop={desktop} recovery/>;
  const request=useMemo(()=>desktop&&createDesktopRequest(desktop),[desktop]);
  const [tab,setTab]=useState<OperationalTab>("music");
  const [preview,setPreview]=useState<string>();
  const observeMusic=useCallback((notify:(snapshot:LocalMusicSnapshot|null)=>void)=>{
    let live=true,received=false;
    const unsubscribe=desktop?.onLocalMusic?.(value=>{received=true;notify(value as LocalMusicSnapshot|null);});
    void desktop?.localMusic?.("list").then(value=>{if(live&&!received)notify(value as LocalMusicSnapshot|null);}).catch(()=>{});
    return ()=>{live=false;unsubscribe?.();};
  },[desktop]);
  const [programState,setProgramState]=useState<"checking"|"ready"|"blocked">("checking");
  // vMix mounts before the Programas login; it is mounted again once that session exists.
  const [programLogins,setProgramLogins]=useState(0);
  useEffect(()=>{
    const onLogin=()=>setProgramLogins(n=>n+1);
    window.addEventListener("housemix:local-programs-login",onLogin);
    return()=>window.removeEventListener("housemix:local-programs-login",onLogin);
  },[]);
  const owner=mode.kind==="local"?mode.config.owner:null;
  // One login for the whole local House Mix: until it is done, only the normal login screen shows.
  // null = this computer has no single local login (a paired workstation): the modules keep their own.
  const [account,setAccount]=useState<"checking"|"signed-in"|"signed-out"|null>(desktop?.localAccount?"checking":null);
  const refreshAccount=useCallback(()=>{
    if(!desktop?.localAccount){setAccount(null);return;}
    void desktop.localAccount("status").then(info=>setAccount(info?.signedIn?"signed-in":info?.available?"signed-out":null))
      .catch(()=>setAccount(null));
  },[desktop]);
  useEffect(()=>{
    refreshAccount();
    return desktop?.onLocalAccountChanged?.(status=>{if(!status.signedIn)setAccount("signed-out");});
  },[desktop,refreshAccount]);
  const stationSession=account==="signed-in";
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
  if(account==="checking")return <div className="min-h-screen" style={{backgroundColor:"#080d18"}}/>;
  if(account==="signed-out")return <LoginScreen onLocalSignIn={refreshAccount}/>;
  if(mode.kind!=="local")return <main className="p-6"><h1 className="font-semibold">House Mix — acesso local</h1><p role="status">{mode.kind==="pending"?"Verificando configuração…":mode.kind==="blocked"?mode.reason:"Servidor local não habilitado."}</p>
    {desktop && mode.kind!=="pending" && <PairWorkstation desktop={desktop}/>}
    {pairingRecovery}</main>;
  return <div className="h-screen flex flex-col bg-background text-foreground">
    <header className="border-b px-6 py-4 flex gap-3 items-center flex-wrap">
      <h1 className="font-semibold mr-3">House Mix Desktop</h1>
      {operationalTabs.map(([id,label])=><Button key={id} variant={tab===id?"default":"outline"} aria-pressed={tab===id}
        disabled={id!=="music"&&programState!=="ready"} onClick={()=>{setPreview(undefined);setTab(id);}}>{label}</Button>)}
      <TooltipProvider><SystemStatusChip /></TooltipProvider>
      {pairingRecovery}
    </header>
    <p className="px-6 py-2 text-sm text-muted-foreground">Somente módulos migrados estão disponíveis neste modo. Sessões locais independentes; demais módulos ainda não homologados.</p>
    {programState==="blocked"&&<p className="px-6 text-sm">Programas não está provisionado para esta emissora.</p>}
    <div className="flex-1 overflow-y-auto">
      <div hidden={tab!=="music"}><LocalMusicPanel operational expectedOwner={mode.config.sourceOwner} autoStart stationSession={stationSession}/></div>
      {/* Always mounted, like the online Dashboard: scheduled vMix buttons and presets keep running on other tabs. */}
      {programState==="ready"&&request&&<div hidden={tab!=="vmix"} className="p-6">
        <Suspense fallback={<p role="status">Carregando vMix local…</p>}>
          <LocalVmixData key={programLogins} request={request} ownerId={mode.config.sourceOwner}><VmixPage forcedConnected automationMode/></LocalVmixData>
        </Suspense>
      </div>}
      {programState==="ready"&&request&&<div hidden={tab==="music"||tab==="vmix"} className="p-6">
        <Suspense fallback={<p role="status">Carregando módulo local…</p>}>
          <ProgramaForm effectiveUserId={mode.config.sourceOwner} desktopRequest={request} stationSession={stationSession}
            showLocalScripts={tab==="scripts"} showLocalCommercial={tab==="citations"||tab==="promotions"?tab:undefined}
            showLocalInteractivity={tab==="interactivity"} renderLocalModule={
              tab==="music"||tab==="programs"||tab==="scripts"||tab==="citations"||tab==="promotions"||tab==="interactivity"
                ? undefined : (programs,primary)=>{
                  const scoped={effectiveUserId:mode.config.sourceOwner,localRequest:request};
                  switch(tab){
                    case "presenters": return <LocalPresenterCatalog request={request}/>;
                    case "agenda": return <AgendaPage {...scoped}/>;
                    case "clients": return <ClientesPage {...scoped}/>;
                    case "blitz": return <BlitzPage {...scoped}/>;
                    case "logos": return <LogosPatrocinadoresPage {...scoped} localPrograms={programs}/>;
                    case "campaigns": return <PlayerAdsPage userId={mode.config.sourceOwner} localRequest={request} localPrograms={programs}/>;
                    case "broadcast": return <>
                      {primary&&mode.config.slug&&<StudioFeedPath slug={mode.config.slug} filename="broadcast.xml"/>}
                      <BroadcastPage {...scoped}/>
                    </>;
                    case "studio-images": return <>
                      {primary&&mode.config.slug&&<StudioFeedPath slug={mode.config.slug} filename="cenarios-estudio.xml"/>}
                      <CenariosEstudioPage {...scoped}/>
                    </>;
                    case "studio-web": return <>
                      {preview&&<Button type="button" variant="outline" onClick={()=>setPreview(undefined)}>Voltar aos cenários</Button>}
                      <CenariosEstudioWebPage {...scoped} localPrograms={programs} previewId={preview}
                        stationSlug={mode.config.slug} observeMusic={observeMusic} onLocalPreview={setPreview}/>
                    </>;
                    case "teleprompters": return <DesktopTeleprompter request={request}/>;
                    case "vmix": return null;
                    case "sorteios": return <LocalSorteiosData request={request} ownerId={mode.config.sourceOwner}>
                      <SorteiosPage effectiveUserId={mode.config.sourceOwner}/>
                    </LocalSorteiosData>;
                    case "audience": return <LocalAudienceHistory request={request}/>;
                    case "social": return <LocalOnlineOnlyModule title="Redes sociais"
                      reason="As contas do Instagram e do YouTube são conectadas por OAuth e as publicações agendadas são feitas pela nuvem, que guarda as credenciais. Sem internet e sem a nuvem não há como conectar contas, agendar nem publicar."
                      items={["Conectar ou desconectar contas","Agendar, acompanhar e cancelar publicações","Regras por programa e integração do WhatsApp"]}/>;
                    case "site": return <LocalOnlineOnlyModule title="Site"
                      reason="O site da rádio (notícias, categorias, banners e publicação) é publicado na internet pela nuvem, com as credenciais de hospedagem guardadas lá. Alterações feitas no Plano A não voltam para a nuvem e, portanto, nunca chegariam ao site publicado."
                      items={["Notícias, categorias e banners","Prévia com clima e cotações","Publicar o site e consultar o histórico de publicações"]}/>;
                    case "link-bio": return <LocalOnlineOnlyModule title="Link Bio"
                      reason="A página pública do Link Bio é servida pela nuvem e lida diretamente dela. Edições feitas no Plano A não voltam para a nuvem e não apareceriam para quem acessa o link."
                      items={["Logo, cores, botões e links","Imagens da página","Prévia dos dados públicos do player"]}/>;
                    case "reports": return <LocalReportsData request={request} ownerId={mode.config.sourceOwner}>
                      <RelatoriosPage effectiveUserId={mode.config.sourceOwner}/>
                    </LocalReportsData>;
                    case "promo-screen": return <DesktopPromoScreen request={request} owner={mode.config.sourceOwner} slug={mode.config.slug??""}/>;
                    default: return <LocalInteractivityPanel key={tab} bridge={request} primary={primary} kind={tab}/>;
                  }
                }}/>
        </Suspense>
      </div>}
    </div>
  </div>;
}
