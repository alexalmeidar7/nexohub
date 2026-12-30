import {readLocutorSnapshot} from "@/lib/locutorSnapshot";
import {useCallback,useEffect,useMemo,useState,Suspense,lazy} from "react";
import type {CommercialRow,LocalProgramsRequest} from "@/hooks/useLocalCommercial";
import type {LocalMusicSnapshot} from "@/lib/localMusicProjection";
import {readLocalMusicProjection,LOCAL_MUSIC_PROJECTION_EVENT} from "@/lib/localMusicProjection";
import {desktopStationSlug,xmlMirror} from "@/lib/desktopStationSlug";
import type {TpClient} from "./tp/tp-local";
import type {ComponentProps,ReactNode} from "react";
import {registerAddTemplate} from "./CenariosPage";
import {Button} from "@/components/ui/button";
import {useDesktopMusicMode} from "@/hooks/useDesktopMusicMode";
import LocalMusicPanel from "./LocalMusicHomologation";
import PairWorkstation from "./PairWorkstation";
import {TEAM_NAMES,teamPages,type TeamProfile} from "@/lib/teamAccess";
import {LocalVmixData} from "@/lib/vmixData";
import {LocalSorteiosData} from "@/lib/sorteiosData";
import HouseMixHeader from "./HouseMixHeader";
import HouseMixWindow from "./HouseMixWindow";
import ModulePageSkeleton from "./skeletons/ModulePageSkeleton";
import {useLocalCommercial} from "@/hooks/useLocalCommercial";
import {setLocalStationDatabase} from "@/lib/stationDatabaseService";
import LoginScreen from "./LoginScreen";
import DayGate from "./access/DayGate";
import {supabase} from "@/integrations/supabase/client";
import {LocalStationAuth} from "@/hooks/useAuth";
import {installLocalSupabase,localStationRequest} from "@/lib/localSupabase";
import {STATION_SETTINGS_ID} from "@/lib/vmixData";
import {startAutoPauta} from "@/lib/autoPauta";
import {startWholeHours} from "@/lib/wholeHours";
import {createPortal} from "react-dom";
import WindowDock from "./WindowDock";
import OnlineApproval from "./OnlineApproval";
import OnlineMobileHome from "./OnlineMobileHome";
import type {MusicReaderStatus} from "./MusicaNoAr";
import {writeMusicData} from "@/lib/musicStorageKeys";
import {getTrackCoverSync} from "@/lib/musicCoverResolver";
import {LocalReportsData} from "@/lib/reportsData";
import {trackBankSaves} from "@/lib/bankSaves";
import {initGlobalNotifications} from "@/lib/notify";
// Saved, changed, deleted, refused: every screen tells it in the badge beside the database status.
initGlobalNotifications();
const ProgramaForm=lazy(()=>import("./ProgramaForm"));
const TestemunhaisPage=lazy(()=>import("./TestemunhaisPage"));
const PromocoesPage=lazy(()=>import("./PromocoesPage"));
const AgendaPage=lazy(()=>import("./AgendaPage"));
const ClientesPage=lazy(()=>import("./ClientesPage"));
const BlitzPage=lazy(()=>import("./BlitzPage"));
const PlayerAdsPage=lazy(()=>import("./PlayerAdsPage"));
const ApresentadorForm=lazy(()=>import("./ApresentadorForm"));
const ConfiguracoesPage=lazy(()=>import("./ConfiguracoesPage"));
const JornalismoPage=lazy(()=>import("./jornalismo/JornalismoPage"));
const EnquetePage=lazy(()=>import("./EnquetePage"));
const BatalhaMusicalPage=lazy(()=>import("./BatalhaMusicalPage"));
const QuizPage=lazy(()=>import("./QuizPage"));
const MusicaNoAr=lazy(()=>import("./MusicaNoAr"));
const LogosPatrocinadoresPage=lazy(()=>import("./LogosPatrocinadoresPage"));
const BroadcastPage=lazy(()=>import("./BroadcastPage"));
const CenariosEstudioPage=lazy(()=>import("./CenariosEstudioPage"));
const CenariosPage=lazy(()=>import("./CenariosPage"));
const CenariosEstudioWebPage=lazy(()=>import("./CenariosEstudioWebPage"));
const TeleprompterPage=lazy(()=>import("./TeleprompterPage"));
const LocalTpWorkspace=lazy(()=>import("./tp/LocalTpWorkspace"));
const ConfigTelaPromoPage=lazy(()=>import("./ConfigTelaPromoPage"));
const PromocoesKiosk=lazy(()=>import("@/pages/Promocoes"));
const VmixPage=lazy(()=>import("./VmixPage"));
const SorteiosPage=lazy(()=>import("./SorteiosPage"));
const CenarioInterativoPage=lazy(()=>import("./CenarioInterativoPage"));
const OuvintesPage=lazy(()=>import("./OuvintesPage"));
const PrevisaoTempo=lazy(()=>import("./PrevisaoTempo"));
const CortesVideoPage=lazy(()=>import("./CortesVideoPage"));
const NexoPluginsPage=lazy(()=>import("./NexoPluginsPage"));
const LinkBioPage=lazy(()=>import("./LinkBioPage"));
const SitePage=lazy(()=>import("./site/SitePage"));
const SocialMediaPage=lazy(()=>import("./SocialMediaPage"));
const ChatbotHome=lazy(()=>import("./ChatbotHome"));
const LocalAudienceHistory=lazy(()=>import("./LocalAudienceHistory"));
const RelatoriosPage=lazy(()=>import("./RelatoriosPage"));
const LocalStationPlayer=lazy(()=>import("./LocalStationPlayer"));
const FloatingMiniPlayer=lazy(()=>import("./FloatingMiniPlayer"));
const FloatingOnAirPresenter=lazy(()=>import("./FloatingOnAirPresenter"));
// The online House Mix pages (same keys and window titles as the online Dashboard) and the local module behind each.
type LocalModule="programs"|"presenters"|"agenda"|"scripts"|"clients"|"blitz"|"logos"|"citations"|"promotions"|"campaigns"|
  "broadcast"|"studio-images"|"studio-web"|"teleprompters"|"promo-screen"|"sorteios"|"audience"|"reports"|"poll"|"battle"|"quiz";
const localPages:Record<string,{title:string;module:LocalModule;wide?:boolean;full?:boolean}>={
  programas:{title:"HOUSE MIX – CADASTRO DE PROGRAMAS",module:"programs"},
  apresentadores:{title:"HOUSE MIX – CADASTRO DE PARTICIPANTES",module:"presenters"},
  agenda:{title:"HOUSE MIX – AGENDA",module:"agenda"},
  noticias:{title:"HOUSE MIX – JORNALISMO",module:"scripts",full:true},
  clientes:{title:"HOUSE MIX – CADASTRO DE CLIENTES",module:"clients"},
  blitz:{title:"HOUSE MIX – BLITZ PROMOCIONAIS",module:"blitz"},
  logos:{title:"HOUSE MIX – LOGOS DOS PATROCINADORES",module:"logos"},
  testemunhais:{title:"HOUSE MIX – CITAÇÕES",module:"citations"},
  promocoes:{title:"HOUSE MIX – PROMOÇÕES",module:"promotions"},
  preroll:{title:"HOUSE MIX – ADS",module:"campaigns"},
  broadcast:{title:"HOUSE MIX – BROADCAST",module:"broadcast"},
  cenario:{title:"HOUSE MIX – CENÁRIOS",module:"studio-images"},
  tp:{title:"HOUSE MIX – TELEPROMPTER",module:"teleprompters"},
  configtelapromo:{title:"HOUSE MIX – CONFIG MÓDULO LOCUTOR",module:"promo-screen"},
  sorteios:{title:"HOUSE MIX – SORTEIOS",module:"sorteios"},
  relatorios:{title:"HOUSE MIX – RELATÓRIOS",module:"reports",wide:true},
  enquete:{title:"HOUSE MIX – ENQUETE",module:"poll"},
  batalha:{title:"HOUSE MIX – BATALHA MUSICAL",module:"battle"},
  quiz:{title:"HOUSE MIX – QUIZ",module:"quiz"},
};
// Still in the menu, in the same place: they need the server.
const serverPages:Record<string,string>={
  redessociais:"HOUSE MIX – REDES SOCIAIS",linkbio:"HOUSE MIX – LINK BIO",nexoplugins:"HOUSE MIX – DOWNLOADS",
  ouvintes:"HOUSE MIX – CADASTRO DE OUVINTES",previsao:"HOUSE MIX – CIDADE TEMPO",site:"HOUSE MIX – GESTOR DE SITE",
  playerconfig:"HOUSE MIX – CONFIGURAÇÃO DO PLAYER",cortevideo:"HOUSE MIX – EDITOR DE VÍDEO",
  configuracoes:"HOUSE MIX – CONFIGURAÇÕES",chatbot:"HOUSE MIX – CHATBOT & ATENDIMENTO WHATSAPP",
};
// The original screens that only needed the station's database or a public service.
const ownPages:Record<string,(owner:string,open:(page:string)=>void)=>ReactNode>={
  ouvintes:owner=><OuvintesPage effectiveUserId={owner}/>,previsao:owner=><PrevisaoTempo effectiveUserId={owner}/>,
  cortevideo:()=><CortesVideoPage/>,nexoplugins:(_owner,open)=><NexoPluginsPage onOpenAccess={()=>{sessionStorage.setItem("housemix:abrir-acessos","1");open("configuracoes");}}/>,linkbio:owner=><LinkBioPage effectiveUserId={owner}/>,
  site:owner=><SitePage effectiveUserId={owner}/>,redessociais:()=><SocialMediaPage/>,chatbot:()=><ChatbotHome/>,
};
// House Mix Online (the same screens in a browser, outside the station): what depends on the station's computer stays there.
const isOnline=()=>(window as {__houseMixOnline?:boolean}).__houseMixOnline===true;
const stationOnly=new Set(["vmix","nexoplugins","configuracoes","site","cortevideo","playerconfig"]);
function usePhone(){
  const query="(max-width:819px)",[phone,setPhone]=useState(()=>isOnline()&&window.matchMedia(query).matches);
  useEffect(()=>{if(!isOnline())return;const media=window.matchMedia(query),change=()=>setPhone(media.matches);media.addEventListener("change",change);return()=>media.removeEventListener("change",change);},[]);
  return phone;
}
const pageTitles:Record<string,string>={programas:"Cadastro de Programas",apresentadores:"Cadastro de Participantes",agenda:"Agenda",
  noticias:"Jornalismo",clientes:"Cadastro de Clientes",blitz:"Blitz Promocionais",logos:"Comercial — Logos",
  testemunhais:"Comercial — Citações",promocoes:"Comercial — Promoções",preroll:"ADS",broadcast:"vMix — Broadcast",cenario:"vMix — Cenários",
  tp:"Ferramentas — TP",configtelapromo:"Comercial — Config Tela Promo",sorteios:"Sorteios",relatorios:"Relatórios",enquete:"vMix — Enquete",
  batalha:"vMix — Batalha Musical",quiz:"vMix — Quiz",musica:"Música no Ar",vmix:"vMix — Controle de Transmissão"};

// "Novo Template" on the web sub-tab creates a web scene, as the online CenariosEstudioTabs does.
function LocalStudioSubTab({web,children}:{web:boolean;children:ReactNode}){
  useEffect(()=>{if(web)registerAddTemplate(()=>window.dispatchEvent(new Event("housemix-new-web-scene")));},[web]);
  return <>{children}</>;
}
function ServerReturnNotice(){
  return <section role="status" className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-700">
    Este módulo depende de serviços na internet e chega em uma próxima atualização do House Mix.
  </section>;
}

export function createDesktopRequest(desktop:NonNullable<Window["houseMixDesktop"]>) {
  const bridge=desktop.localPrograms;
  if(!bridge)return undefined;
  const call=trackBankSaves((operation,value)=>bridge(operation,value));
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
      return readLocutorSnapshot(request as never);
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

// Deliberately separate from AuthProvider: no fake Supabase User or Session. The same House Mix shell as
// online (header, background, windows), fed by the station's local database after the single local login.
export default function LocalHouseMixWorkspace(){
  const mode=useDesktopMusicMode();
  const desktop=window.houseMixDesktop;
  const request=useMemo(()=>desktop&&createDesktopRequest(desktop),[desktop]);
  const [page,setPage]=useState("dashboard");
  // Pages opened and not closed: a minimized one stays exactly as it was left, waiting in the dock of the home.
  const [minimized,setMinimized]=useState<string[]>([]);
  const [windows,setWindows]=useState<HTMLDivElement|null>(null);
  // "Abrir acessos" (Downloads) opens Configurações at the keys, even when it was minimized somewhere else.
  const [settingsTurn,setSettingsTurn]=useState(0);
  const [readerStatus,setReaderStatus]=useState<MusicReaderStatus|null>(null);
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
  const [musicReady,setMusicReady]=useState(false);
  const onMusicReady=useCallback(()=>setMusicReady(true),[]);
  const stationOwner=mode.kind==="local"?mode.config.sourceOwner:null,stationSlug=mode.kind==="local"?mode.config.slug??"":"";
  useMemo(()=>{if(request&&stationOwner)installLocalSupabase(supabase as unknown as Parameters<typeof installLocalSupabase>[0],request,{owner:stationOwner,slug:stationSlug},STATION_SETTINGS_ID);},
    [request,stationOwner,stationSlug]);
  const owner=mode.kind==="local"?mode.config.owner:null;
  const sourceOwner=mode.kind==="local"?mode.config.sourceOwner:null;
  // One login for the whole local House Mix: until it is done, only the normal login screen shows.
  // null = this computer has no single local login (a paired workstation): the modules keep their own.
  const [account,setAccount]=useState<"checking"|"signed-in"|"signed-out"|null>(desktop?.localAccount?"checking":null);
  const [email,setEmail]=useState("");
  const refreshAccount=useCallback(()=>{
    if(!desktop?.localAccount){setAccount(null);return;}
    void desktop.localAccount("status").then(info=>{setEmail(info?.email??"");setAccount(info?.signedIn?"signed-in":info?.available?"signed-out":null);})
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
  // vMix: the on-air song bar listens to the same song event as online; local mode feeds it from the local song.
  useEffect(()=>{
    if(!sourceOwner)return;
    const send=()=>{
      const track=readLocalMusicProjection(sourceOwner);
      // The vMix page prefers this stored song: kept the same as the local one.
      if(track)writeMusicData(sourceOwner,{titulo:track.titulo,artista:track.artista,capa:getTrackCoverSync(track.titulo,track.artista)||"",duracao:0});
      if(track)window.dispatchEvent(new CustomEvent("player:music",{detail:{currentMusic:{titulo:track.titulo,artista:track.artista,capa:""}}}));
    };
    const onProjection=(event:Event)=>{if((event as CustomEvent).detail?.owner===sourceOwner)send();};
    window.addEventListener(LOCAL_MUSIC_PROJECTION_EVENT,onProjection);
    send();
    return()=>window.removeEventListener(LOCAL_MUSIC_PROJECTION_EVENT,onProjection);
  },[sourceOwner,page]);
  // XML: the folders the vMix reads online (radiofm and radiofm991), from the station name and the
  // same rule as online; the desktop checks them against that name before writing there.
  useEffect(()=>{
    if(!request||!sourceOwner||!programLogins)return;
    let live=true;
    void (async()=>{
      const info=await request("xml-targets") as {name?:string|null}|null;
      if(!live||!info?.name)return;
      const slug=await desktopStationSlug(sourceOwner,info.name);
      const mirror=xmlMirror(slug);
      if(live)await request("xml-targets",mirror&&mirror!==slug?[slug,mirror]:[slug]);
    })().catch(()=>{});
    return()=>{live=false;};
  },[request,sourceOwner,programLogins]);
  // Home: programs and presenters from the local database feed the same on-air widgets as online.
  const [homePrograms,setHomePrograms]=useState<Record<string,unknown>[]>([]);
  useEffect(()=>{
    if(!request?.subscribePrograms||!sourceOwner||!programLogins)return;
    const off=request.subscribePrograms(snapshot=>{
      const value=snapshot as {programs?:{id:string;data:Record<string,unknown>}[];presenters?:unknown[]}|null;
      if(!value?.programs)return;
      const programas=value.programs.filter(row=>!row.data.deleted_at&&row.data.ativo!==false).map(row=>({...row.data,id:row.id}));
      setHomePrograms(programas);
      setLocalStationDatabase(sourceOwner,{programas,apresentadores:(value.presenters??[]) as unknown[]});
    });
    return()=>{off();setLocalStationDatabase(sourceOwner,null);};
  },[request,sourceOwner,programLogins]);
  const agenda=useLocalCommercial("agenda",programLogins?request:undefined);
  const localAgenda=useMemo(()=>({eventos:agenda.rows.filter(row=>!row.data.deleted_at).map(row=>({...row.data,id:row.id})),programas:homePrograms}),
    [agenda.rows,homePrograms]);
  // Same badge as online beside the e-mail: P on the principal, S1, S2… on the secondaries.
  const [badge,setBadge]=useState<string|null>(null);
  useEffect(()=>{
    if(!programLogins)return;
    let live=true;
    void window.houseMixDesktop?.localPrograms?.("status").then(value=>{if(live)setBadge((value as {badge?:string|null}|null)?.badge??null);}).catch(()=>{});
    return()=>{live=false;};
  },[programLogins]);
  const stationName=(window as {__houseMixStation?:string}).__houseMixStation??"House Mix";
  const signOut=useCallback(()=>{void desktop?.localAccount?.("sign-out").finally(()=>setAccount("signed-out"));},[desktop]);

  // A team access (Locutor, Recepção…) sees only its functions; the server refuses the others too.
  // undefined = not known yet; null = the station's own login.
  const [team,setTeam]=useState<{profile:TeamProfile;modules:string[]}|null|undefined>(desktop?.teamAccess?undefined:null);
  useEffect(()=>{
    if(!programLogins||!desktop?.teamAccess)return;
    let live=true;
    const read=()=>void desktop.teamAccess!({op:"me"}).then(value=>{if(live)setTeam((value as {team:{profile:TeamProfile;modules:string[]}|null}).team);}).catch(()=>{});
    read();
    const timer=window.setInterval(read,60_000);
    return()=>{live=false;window.clearInterval(timer);};
  },[desktop,programLogins]);
  const boundTeam=/^(locutor|recepcao|producao|comercial|opec)\.[a-z0-9]+@housemix\.net$/.test(email);
  const allowed=useMemo(()=>{
    const pages=team?teamPages(team.modules):boundTeam?new Set<string>():isOnline()?new Set([...Object.keys(localPages),...Object.keys(serverPages),"musica"]):null;
    return pages&&isOnline()?new Set([...pages].filter(name=>!stationOnly.has(name))):pages;
  },[team,boundTeam]);
  const phone=usePhone();
  // Auto Pauta: only the principal reads the sources, with any page open.
  const reads=stationSession&&programLogins>0&&badge==="P"&&!allowed&&!isOnline();
  useEffect(()=>reads?startAutoPauta():undefined,[reads]);
  // Hours of the programmes to the full hour, once per station.
  useEffect(()=>{const request=localStationRequest();return reads&&request?startWholeHours(request):undefined;},[reads]);

  if(account==="checking")return <div className="min-h-screen" style={{backgroundColor:"#080d18"}}/>;
  if(account==="signed-out")return <LoginScreen onLocalSignIn={refreshAccount}/>;
  if(mode.kind!=="local")return <main className="p-6"><h1 className="font-semibold">House Mix</h1><p role="status">{mode.kind==="pending"?"Verificando configuração…":"Este computador ainda não foi configurado."}</p>
    {desktop && mode.kind!=="pending" && <PairWorkstation desktop={desktop}/>}</main>;
  const local=localPages[page];
  const waiting=minimized.filter(name=>name!==page&&(!allowed||allowed.has(name)));
  const opened=[...waiting,...(page!=="dashboard"&&page!=="vmix"?[page]:[])];
  const close=(name:string)=>{setMinimized(list=>list.filter(item=>item!==name));if(name==="cenario")setPreview(undefined);setPage(current=>current===name?"dashboard":current);};
  const minimize=()=>{if(page!=="dashboard"&&page!=="vmix")setMinimized(list=>[...list.filter(item=>item!==page),page]);setPage("dashboard");};
  // Another page of the menu: the one that was open goes to the dock, nothing typed is lost.
  const navigate=(next:string)=>{
    const target=allowed&&!allowed.has(next)?"dashboard":next==="vmix"||next==="musica"||next==="dashboard"||localPages[next]||serverPages[next]?next:"dashboard";
    if(target===page)return;
    setMinimized(list=>[...list.filter(item=>item!==page&&item!==target),...(page!=="dashboard"&&page!=="vmix"?[page]:[])]);
    setPage(target);
  };
  const programsReady=programState==="ready"&&request;
  return <>{programLogins>0&&!isOnline()&&desktop?.teamAccess&&<DayGate desktop={desktop} email={email} isPrincipal={badge==="P"} access={team?TEAM_NAMES[team.profile].name:undefined}/>}<div data-app-shell className="h-screen flex flex-col animate-fade-in overflow-hidden relative"
    style={{backgroundColor:"#080d18",backgroundImage:page==="dashboard"?"radial-gradient(ellipse at 15% 0%, rgba(0,101,249,0.22), transparent 42%), radial-gradient(ellipse at 100% 100%, rgba(0,66,163,0.18), transparent 45%)":"none"}}>
    {!allowed&&badge==="P"&&desktop?.teamAccess&&<OnlineApproval team={desktop.teamAccess}/>}
    {phone&&page==="dashboard"&&<OnlineMobileHome station={stationName} access={team?TEAM_NAMES[team.profile].name:boundTeam?"":"Login da rádio"} pages={allowed??new Set()} onOpen={navigate} onSignOut={signOut}/>}
    {/* The home stays behind the open page: the windows (z-40) only cover these two, they never go away. */}
    {!phone&&<><Suspense fallback={null}>
      {programLogins>0&&<LocalStationPlayer owner={mode.config.sourceOwner}/>}
      <FloatingMiniPlayer effectiveUserId={mode.config.sourceOwner}/>
    </Suspense>
    <Suspense fallback={null}>
      <FloatingOnAirPresenter effectiveUserId={mode.config.sourceOwner}/>
    </Suspense></>}
    {!phone&&<div className="relative z-50">
      <HouseMixHeader currentPage={page} onNavigate={navigate} onLogout={signOut} userEmail={email} desktopDeviceBadge={team?TEAM_NAMES[team.profile].name:isOnline()?"Online":badge}
        stationId={mode.config.sourceOwner} allowedPages={allowed} onlyAllowed={Boolean(allowed)} showBots={false} localAgenda={localAgenda}
        onOpenVmix={()=>void desktop?.openLocalVmixControl?.()}
        pageTitle={page!=="dashboard"?pageTitles[page]:undefined} onGoBack={minimize}/>
    </div>}
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-y-auto relative z-20"/>

    {/* Reads the automation file, keeps the plays in the local database and writes musica.xml (no screen of its own). */}
    <div hidden aria-hidden><LocalMusicPanel operational expectedOwner={mode.config.sourceOwner} autoStart stationSession={stationSession} onReady={onMusicReady}/></div>
    {/* Música no Ar: the online screen, always mounted as online. */}
    <HouseMixWindow title="HOUSE MIX – MÚSICA NO AR" isOpen={page==="musica"} onClose={()=>close("musica")} onMinimize={minimize}>
      {musicReady&&<div className="text-slate-900"><Suspense fallback={<ModulePageSkeleton variant="form"/>}>
        <LocalStationAuth owner={mode.config.sourceOwner} email={email} slug={mode.config.slug??""}>
          <MusicaNoAr effectiveUserId={mode.config.sourceOwner} autoStartReader onReaderStatus={setReaderStatus}/>
        </LocalStationAuth>
      </Suspense></div>}
    </HouseMixWindow>

    {/* vMix: always mounted, like the online Dashboard: scheduled buttons and presets keep running. */}
    {/* vMix Control opens in its own window, as online. This hidden copy runs the vMix only while that
        window is closed (the desktop gives the automation to one screen at a time). */}
    {programsReady&&!allowed&&<div hidden aria-hidden>
      <Suspense fallback={null}>
        <LocalVmixData key={programLogins} request={request} ownerId={mode.config.sourceOwner}><VmixPage forcedConnected automationMode/></LocalVmixData>
      </Suspense>
    </div>}

    <div ref={setWindows} className="contents"/>
    {/* One Programas session for every module that uses it. Each open module has its own window, and stays there while minimized.
        This window only shows while that session is being opened. */}
    {programsReady&&<HouseMixWindow title={local?.title??"HOUSE MIX – CADASTRO DE PROGRAMAS"} isOpen={Boolean(local)&&!programLogins} onClose={()=>close(page)} onMinimize={minimize}>
      <div className="text-slate-900"><Suspense fallback={<ModulePageSkeleton variant="form"/>}>
        <ProgramaForm effectiveUserId={mode.config.sourceOwner} desktopRequest={request} stationSession={stationSession}
          renderLocalModule={(programs,_primary,own)=>{
              const screen=(module:LocalModule)=>{
                const scoped={effectiveUserId:mode.config.sourceOwner,localRequest:request};
                const online={effectiveUserId:mode.config.sourceOwner};
                const original=(screen:ReactNode)=><LocalStationAuth owner={mode.config.sourceOwner} email={email} slug={mode.config.slug??""}>{screen}</LocalStationAuth>;
                switch(module){
                  // The online House Mix screens, unchanged: only the database behind them is the local one.
                  case "presenters": return original(<ApresentadorForm {...online}/>);
                  case "scripts": return original(<JornalismoPage {...online}/>);
                  case "poll": return original(<EnquetePage {...online}/>);
                  case "battle": return original(<BatalhaMusicalPage {...online}/>);
                  case "quiz": return original(<QuizPage {...online}/>);
                  case "agenda": return original(<AgendaPage {...scoped}/>);
                  case "clients": return <ClientesPage {...scoped}/>;
                  case "blitz": return <BlitzPage {...scoped}/>;
                  case "logos": return <LogosPatrocinadoresPage {...scoped} localPrograms={programs}/>;
                  case "campaigns": return <PlayerAdsPage userId={mode.config.sourceOwner} localRequest={request} localPrograms={programs}/>;
                  case "broadcast": return <BroadcastPage {...scoped}/>;
                  // Same "cenários" page as online: Cenário Interativo and Cenários Estúdio, which has
                  // the image and web sub-tabs, each fed by its local module.
                  case "studio-images": return <CenariosPage renderTab={(tab,subTab)=>tab==="interativo"?original(<CenarioInterativoPage effectiveUserId={mode.config.sourceOwner}/>):
                    <LocalStudioSubTab web={subTab==="web"}>{subTab==="web"?<>
                      {preview&&<Button type="button" variant="outline" onClick={()=>setPreview(undefined)}>Voltar aos cenários</Button>}
                      <CenariosEstudioWebPage {...scoped} localPrograms={programs} previewId={preview}
                        stationSlug={mode.config.slug} observeMusic={observeMusic} onLocalPreview={setPreview}/>
                    </>:<CenariosEstudioPage {...scoped}/>}</LocalStudioSubTab>}/>;
                  case "teleprompters": return <DesktopTeleprompter request={request}/>;
                  case "sorteios": return <LocalSorteiosData request={request} ownerId={mode.config.sourceOwner}>
                    <SorteiosPage effectiveUserId={mode.config.sourceOwner}/>
                  </LocalSorteiosData>;
                  case "audience": return <LocalAudienceHistory request={request}/>;
                  case "reports": return <LocalReportsData request={request} ownerId={mode.config.sourceOwner}>
                    <RelatoriosPage effectiveUserId={mode.config.sourceOwner}/>
                  </LocalReportsData>;
                  case "promo-screen": return <DesktopPromoScreen request={request} owner={mode.config.sourceOwner} slug={mode.config.slug??""}/>;
                  case "programs": return own;
                  case "citations": return <TestemunhaisPage effectiveUserId={mode.config.sourceOwner} localRequest={request} localProgramOptions={programs}/>;
                  case "promotions": return <PromocoesPage effectiveUserId={mode.config.sourceOwner} localRequest={request}/>;
                  default: return null;
                }
              };
              return windows&&createPortal(opened.filter(name=>localPages[name]).map(name=><HouseMixWindow key={name} title={localPages[name].title} wide={localPages[name].wide} tall={localPages[name].full} bodyClassName={localPages[name].full?"min-h-0 flex-1 overflow-hidden rounded-b-2xl bg-[#f8fafc]":undefined} isOpen={page===name} onClose={()=>close(name)} onMinimize={minimize}>
                <div className={"w-full text-slate-900 "+(localPages[name].full?"h-full":"space-y-8")} style={{fontFamily:"'Montserrat', sans-serif"}}><Suspense fallback={<ModulePageSkeleton variant="form"/>}>{screen(localPages[name].module)}</Suspense></div>
              </HouseMixWindow>),windows);
            }}/>
      </Suspense></div>
    </HouseMixWindow>}

    {opened.filter(name=>serverPages[name]).map(name=><HouseMixWindow key={name==="configuracoes"?name+settingsTurn:name} title={serverPages[name]} wide={["cortevideo","nexoplugins","linkbio","site","chatbot"].includes(name)} isOpen={page===name} onClose={()=>close(name)} onMinimize={minimize}>
      {name==="configuracoes"||name==="playerconfig"||ownPages[name]?<div className={name==="playerconfig"?"keep-dark-layout":name==="configuracoes"?undefined:"text-slate-900"}><Suspense fallback={<ModulePageSkeleton variant="form"/>}>
        <LocalStationAuth owner={mode.config.sourceOwner} email={email} slug={mode.config.slug??""}>
          {name==="configuracoes"?<ConfiguracoesPage section="empresa" isSuperAdmin={false} effectiveUserId={mode.config.sourceOwner}/>:
            name==="playerconfig"?<ConfiguracoesPage section="player" effectiveUserId={mode.config.sourceOwner}/>:ownPages[name](mode.config.sourceOwner,next=>{if(next==="configuracoes")setSettingsTurn(turn=>turn+1);navigate(next);})}
        </LocalStationAuth>
      </Suspense></div>:<ServerReturnNotice/>}
    </HouseMixWindow>)}
    {page==="dashboard"&&!phone&&<WindowDock pages={waiting} music={readerStatus} onOpen={navigate} onClose={close}/>}
  </div></>;
}
