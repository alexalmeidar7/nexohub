import {R30Confirm} from "./R30Panels";
import {R01InteractionIcon} from "./R01InteractionIcon";
import {isPlayerTvApp} from "@/lib/playerTvApp";
import { useEffect, useRef, type CSSProperties, type RefObject } from "react";
import { useParams } from "react-router-dom";
import { localListenerBase } from "@/lib/localListenerPoll";
import "./NexoNativeParity.css";
import OttBattle from "./OttBattle";
import { Swords, History, ListChecks, MessagesSquare, MicVocal, Sparkles, Sun, Undo2, CircleHelp } from "lucide-react";
import OttCommercialSlot, { AdsProgramContext } from "./OttCommercialSlot";
import OttTvChat from "./OttTvChat";
import OttInteractivity from "./OttInteractivity";
import NexoTvHistoryCarousel from "./NexoTvHistoryCarousel";
export const shortcuts = [
 { id: "lyrics", label: "Letra da música", Icon: MicVocal },
 { id: "chat", label: "Chat", Icon: MessagesSquare },
 { id: "poll", label: "Enquete", Icon: ListChecks },
 { id: "weather", label: "Previsão do tempo", Icon: Sun },
 { id: "history", label: "Músicas tocadas", Icon: History },
 { id: "battle", label: "Batalha musical", Icon: Swords },
 { id: "quiz", label: "Quiz", Icon: CircleHelp },
] as const;
export type Shortcut = typeof shortcuts[number]["id"];


export function OttInteractionCards({shortcutsOpen,activePanel,firstShortcutRef,selectedRef,closePanel,setPanelClosing,setPanel,closeShortcuts,hasActivePoll}:{shortcutsOpen:boolean;activePanel:Shortcut|null;firstShortcutRef:RefObject<HTMLButtonElement>;selectedRef:{current:HTMLButtonElement|null};closePanel:()=>void;setPanelClosing:(v:boolean)=>void;setPanel:(v:Shortcut|null)=>void;closeShortcuts:()=>void;hasActivePoll:boolean}){
 const local=localListenerBase(useParams().userSlug);
 const available=local?shortcuts:shortcuts.filter(shortcut=>shortcut.id!=="quiz");
 return (<div id="ott-interactivity-shortcuts" className="ott-interactivity-shortcuts" data-open={shortcutsOpen} data-panel-open={activePanel ? "true" : "false"} style={{ "--ott-shortcut-count": available.length } as CSSProperties} role="group" aria-label="Atalhos de interatividade" aria-hidden={!shortcutsOpen}>
      {available.map(({ id, label, Icon }, index) => (
       <button
        key={id}
        ref={index === 0 ? firstShortcutRef : undefined}
        className="ott-interactivity-card"
        type="button"
        disabled={!shortcutsOpen}
        aria-expanded={activePanel === id}
        aria-controls={activePanel === id ? "ott-interactivity-detail" : undefined}
        style={{ "--ott-card-index": index } as CSSProperties}
        onClick={event => {
         selectedRef.current = event.currentTarget;
         if (activePanel === id) closePanel();
         else {
          setPanelClosing(false);
          setPanel(id);
         }
        }}
       >
        <span>{label}</span>
        <Icon aria-hidden="true" strokeWidth={1.35} />
        {id === "poll" && hasActivePoll && <span aria-hidden="true" className="ott-poll-activity-dot" />}
       </button>
      ))}
     

     
      {/* NEXO_ATALHOS_VOLTA_FLAT_20261121 */}
      {isPlayerTvApp()&&<button type="button" className="ott-interactivity-back" aria-label="Voltar da interatividade" disabled={!shortcutsOpen} onClick={closeShortcuts}>
       <Undo2 aria-hidden="true" strokeWidth={2.5} />
      </button>}
     </div>);}
export function OttInteractionPanel({panel,panelClosing,setPanel,panelBackRef,closePanel,owner,programId,title,artist,canVote,loadHistoryCover}:{panel:Shortcut;panelClosing:boolean;setPanel:(v:Shortcut|null)=>void;panelBackRef:RefObject<HTMLButtonElement>;closePanel:()=>void;owner?:string|null;programId?:string|null;title:string;artist?:string;canVote:boolean;loadHistoryCover?:(artist:string,title:string)=>Promise<string|undefined>}){
 const local=localListenerBase(useParams().userSlug);
 const bodyRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const body=bodyRef.current;if(!body||isPlayerTvApp())return;
  const wheel=(event:WheelEvent)=>{
   let target=event.target instanceof Element?event.target:null;
   while(target&&body.contains(target)){
    if(target instanceof HTMLElement&&/auto|scroll/.test(getComputedStyle(target).overflowY)&&target.scrollHeight>target.clientHeight+1){
     event.preventDefault();event.stopPropagation();
     target.scrollTop+=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?target.clientHeight:1);return;
    }target=target.parentElement;
   }
   event.stopPropagation();
  };
  body.addEventListener("wheel",wheel,{passive:false,capture:true});return()=>body.removeEventListener("wheel",wheel,true);
 },[panel]);
 return (<AdsProgramContext.Provider value={programId}><section
      key={panel}
      id="ott-interactivity-detail"
      className={`ott-interactivity-panel ott-interactivity-panel-${panel}${panel === "battle" || panel === "quiz" ? " ott-interactivity-panel-poll" : ""}${panel === "history" || panel === "weather" ? " ott-interactivity-rail" : ""}`}
      data-phase={panelClosing ? "exit" : "enter"}
      aria-labelledby={panel === "chat" && isPlayerTvApp() ? undefined : "ott-watch-panel-title"}
      aria-label={panel === "chat" && isPlayerTvApp() ? "Chat" : undefined}
      aria-hidden={panelClosing || undefined}
      tabIndex={panelClosing || panel !== "lyrics" ? -1 : 0}
      data-ott-scroll={panel === "lyrics" || undefined}
      ref={element => { element?.toggleAttribute("inert", panelClosing); }}
      onAnimationEnd={event => {
       if (panelClosing && event.target === event.currentTarget) setPanel(null);
      }}
     >
      {!isPlayerTvApp() ? <>
       <header className="r03-panel-header"><h2 id="ott-watch-panel-title">{shortcuts.find(shortcut=>shortcut.id===panel)?.label}</h2><button ref={panelBackRef} className="ott-standard-back r03-panel-close" onClick={closePanel} aria-label="Fechar painel"><Undo2 strokeWidth={2.5}/></button></header>
       <div ref={bodyRef} className="r03-panel-body" data-panel={panel} data-ott-scroll>
        {panel === "chat" ? <OttTvChat radioUserId={owner} onClose={closePanel} embedded/> : panel === "history" ? <NexoTvHistoryCarousel owner={owner} loadCover={loadHistoryCover}/> : panel === "battle" && !local ? <OttBattle owner={owner} canVote={canVote}/> : <OttInteractivity page={panel} owner={owner} canVote={canVote} title={title} artist={artist}/>}
       </div>
       <OttCommercialSlot radioId={owner} placement="interactivity_ads" className="r03-panel-ad"/>
      </> : panel === "chat" ? (
        <OttTvChat radioUserId={owner} onClose={closePanel}/>
      ) : <>
      <header>
       <h2 id="ott-watch-panel-title">{shortcuts.find(shortcut => shortcut.id === panel)?.label}</h2>
       <button ref={panelBackRef} className="ott-standard-back" onClick={closePanel} aria-label="Fechar painel"><Undo2 strokeWidth={2.5}/></button>
      </header>
      {panel === "battle" && !local ? <><OttBattle owner={owner} canVote={canVote}/><OttCommercialSlot radioId={owner} placement="poll_ads"/></> : panel === "history" ? <NexoTvHistoryCarousel owner={owner} loadCover={loadHistoryCover}/> :
       <><OttInteractivity page={panel} owner={owner} canVote={canVote} title={title} artist={artist}/><OttCommercialSlot radioId={owner} placement={panel === "weather" ? "weather_ads" : panel === "lyrics" ? "lyrics_ads" : "poll_ads"}/></>}
      </>}
     </section></AdsProgramContext.Provider>);}
export function OttInteractionToggle({toggleRef,shortcutsOpen,closeShortcuts,openShortcuts,hasActivePoll}:{toggleRef:RefObject<HTMLButtonElement>;shortcutsOpen:boolean;closeShortcuts:()=>void;openShortcuts:()=>void;hasActivePoll:boolean}){return <button ref={toggleRef} className="ott-interactivity-button" aria-label="Interatividade" title="Interatividade" aria-expanded={shortcutsOpen} aria-controls="ott-interactivity-shortcuts" onClick={()=>shortcutsOpen?closeShortcuts():openShortcuts()}>{isPlayerTvApp()?<Sparkles aria-hidden="true" fill="currentColor" strokeWidth={1.4}/>:<R01InteractionIcon/>}{hasActivePoll&&<span aria-hidden="true" className="ott-poll-activity-dot"/>}</button>;}

/** Functional parity with Nexo TV 0.1.37; the existing session remains authoritative. */
export function isGuestRestrictedPanel(panel: Shortcut | null): boolean {
 return panel !== null && panel !== "lyrics";
}
export function OttGuestNotice({onClose,onLogin}:{onClose:()=>void;onLogin:()=>void}) {
 if(!isPlayerTvApp())return <R30Confirm accept={onLogin} cancel={onClose}/>;
 return <TvNotice onLogin={onLogin} onClose={onClose}/>;
}
function TvNotice({onClose,onLogin}:{onClose:()=>void;onLogin:()=>void}){
 const button=useRef<HTMLButtonElement>(null);
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;button.current?.focus({preventScroll:true});return()=>{if(previous?.isConnected)previous.focus({preventScroll:true});};},[]);
 return <div className="nexo-parity-dialog-overlay" onPointerDown={event=>{if(event.target===event.currentTarget)onClose();}}>
  <section className="nexo-parity-dialog" role="dialog" aria-modal="true" aria-label="Faça login para uma melhor experiência" onKeyDown={event=>{if(event.key==="Tab"){event.preventDefault();const buttons=Array.from(event.currentTarget.querySelectorAll("button"));const i=buttons.indexOf(document.activeElement as HTMLButtonElement);buttons[(i+(event.shiftKey?-1:1)+buttons.length)%buttons.length]?.focus();}}}>
   <h2>Faça login para uma melhor experiência.</h2>
   <div><button type="button" onClick={onLogin}>Conectar minha conta Google</button><button ref={button} type="button" onClick={onClose}>Continuar como visitante</button></div>
  </section>
 </div>;
}
