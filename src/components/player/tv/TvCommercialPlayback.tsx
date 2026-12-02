import {useEffect,useRef,useState,useCallback} from "react";
import "./NexoSmartLote9.css";
import "./NexoSmartLote6.css";
import "./NexoNativeParity.css";
import {QRCodeSVG} from "qrcode.react";
import {Undo2, SkipForward, Plus} from "lucide-react";
import {eligibleAds,pickAds,useCommercialCampaigns} from "./OttCommercialSlot";
import type {Campaign} from "./OttCommercialHomeBanner";
type Media=Campaign["media"][number];
type Run={key:string;kind:"preroll"|"smart";queue:Media[];index:number;serial:number;failures:number};
export const isSmartBreak=(title?:string|null,artist?:string|null)=>[title,artist].some(s=>s?.trim().toUpperCase()==="BREAK");

// One frequency budget per station/session, shared by audio and video. No timer interrupts a playing channel.
const PREROLL_GAP=15*60*1000;
type AdSession={lastAdAt:number;lastChannel:string;fromHome:boolean};
const sessions=new Map<string,AdSession>();
function session(id:string):AdSession{let value=sessions.get(id);if(!value){try{const raw=JSON.parse(sessionStorage.getItem("nexo-preroll-session:"+id)||"null");if(raw&&typeof raw.lastAdAt==="number"&&typeof raw.lastChannel==="string")value={lastAdAt:raw.lastAdAt,lastChannel:raw.lastChannel,fromHome:!!raw.fromHome};}catch{}value??={lastAdAt:0,lastChannel:"",fromHome:false};sessions.set(id,value);}return value;}
function saveSession(id:string,value:AdSession){sessions.set(id,value);try{sessionStorage.setItem("nexo-preroll-session:"+id,JSON.stringify(value));}catch{}}
export function markTvCommercialHome(id?:string|null){if(id){const value=session(id);saveSession(id,{...value,fromHome:true});}}
function eligiblePreroll(id:string,channel:string,now=Date.now()){const value=session(id);return !value.lastAdAt||(!value.fromHome&&!!value.lastChannel&&value.lastChannel!==channel&&now-value.lastAdAt>=PREROLL_GAP);}
function recordChannel(id:string,channel:string,ad:boolean){const value=session(id);saveSession(id,{lastAdAt:ad?Date.now():value.lastAdAt,lastChannel:channel,fromHome:false});}
function commercialLink(phone?:string|null){const digits=(phone||"").replace(/\D/g,"");const number=digits.length===10||digits.length===11?"55"+digits:digits;return number.length>=12&&number.length<=15?`https://wa.me/${number}`:"";}

export function useTvCommercialPlayback({enabled,radioId,channelKey,programId,audio,breakActive,paused,trackChannel=false}:{enabled:boolean;radioId?:string|null;channelKey?:string|null;programId?:string|null;audio:boolean;breakActive:boolean;paused:boolean;trackChannel?:boolean}){
 const key=enabled&&radioId&&channelKey?`${radioId}:${channelKey}`:"";
 const {rows,ready}=useCommercialCampaigns(enabled?radioId:null);
 const [checked,setChecked]=useState("");const [attempted,setAttempted]=useState("");const [run,setRun]=useState<Run|null>(null);
 const active=run?.key===key&&key&&(run.kind!=="smart"||breakActive)?run:null;
 const checking=!!key&&checked!==key&&!!radioId&&!!channelKey&&eligiblePreroll(radioId,channelKey);
 const smartQueue=eligibleAds(rows,"smart_break_video",programId);
 const pendingSmart=!!key&&checked===key&&breakActive&&!paused&&attempted!==key&&!active&&smartQueue.length>0;
 useEffect(()=>{if(!key){setChecked("");setAttempted("");setRun(null);return}if(!breakActive){setAttempted("");setRun(r=>r?.kind==="smart"?null:r)}},[key,breakActive]);
 useEffect(()=>{if(!enabled&&trackChannel&&radioId&&channelKey)recordChannel(radioId,channelKey,false)},[enabled,trackChannel,radioId,channelKey]);
 useEffect(()=>{if(!key||!radioId||!channelKey||checked===key)return;const allowed=eligiblePreroll(radioId,channelKey);if(allowed&&!ready)return;const m=allowed?pickAds(rows,audio?"preroll_audio":"preroll_video",programId):null;recordChannel(radioId,channelKey,false);setChecked(key);setAttempted("");setRun(m?{key,kind:"preroll",queue:[m],index:0,serial:0,failures:0}:null)},[key,ready,checked,rows,audio,programId,radioId,channelKey]);
 useEffect(()=>{if(!pendingSmart)return;setAttempted(key);setRun({key,kind:"smart",queue:smartQueue,index:0,serial:0,failures:0})},[pendingSmart,key,smartQueue]);
 const finish=useCallback((serial:number,failed:boolean)=>{setRun(r=>{if(!r||r.key!==key||r.serial!==serial)return r;if(r.kind==="preroll")return null;const failures=failed?r.failures+1:0;if(failures>=r.queue.length)return null;return {...r,index:(r.index+1)%r.queue.length,serial:r.serial+1,failures}})},[key]);
 const started=useCallback(()=>{if(active?.kind==="preroll"&&radioId&&channelKey)recordChannel(radioId,channelKey,true)},[active?.kind,radioId,channelKey]);
 return {blocked:checking||!!active||pendingSmart,run:active||null,finish,checking,started};
}
export function TvCommercialPlayback({run,audio,volume,muted,onFinish,onBack,onWarmStream,onStarted,commercialPhone,breakDuration,breakStartedAt}:{run:Run;audio:boolean;volume:number;muted:boolean;onFinish:(serial:number,failed:boolean)=>void;onBack:()=>void;onWarmStream?:()=>void;onStarted?:()=>void;commercialPhone?:string|null;breakDuration?:number;breakStartedAt?:number}){
 const item=run.queue[run.index];const media=useRef<HTMLMediaElement|null>(null);const finish=useRef(onFinish);finish.current=onFinish;
 const recorded=useRef(false);const settled=useRef(false);const warmed=useRef(false);const exitTimer=useRef<ReturnType<typeof setTimeout>|null>(null);const [exiting,setExiting]=useState(false);const last=useRef({time:0,at:Date.now()});const root=useRef<HTMLDivElement>(null);const [remaining,setRemaining]=useState<number|null>(null);const preRoll=run.kind==="preroll";const preAudio=audio&&preRoll;const showLink=/^https?:\/\//i.test(item.link);
 const [info,setInfo]=useState(false);const [contact,setContact]=useState(false);const [qrExpanded,setQrExpanded]=useState(false);
 const [progress,setProgress]=useState<number|null>(null);const [ink,setInk]=useState("#fff");const skip=useRef<HTMLButtonElement>(null);const infoTrigger=useRef<HTMLButtonElement>(null);
 const canSkip=preRoll&&remaining!==null&&remaining<=5&&remaining>0&&!exiting;
 const contactUrl=commercialLink(commercialPhone);
 const contactLayerRef=useRef(false);contactLayerRef.current=contact;
 const closeContact=()=>{setContact(false);requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>(".nexo-smart-contact")?.focus({preventScroll:true}));};
 useEffect(()=>{if(contact){const frame=requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>(".nexo-lote13-contact-close")?.focus({preventScroll:true}));return()=>cancelAnimationFrame(frame)}},[contact]);
 useEffect(()=>{if(!canSkip)return;setQrExpanded(false);const frame=requestAnimationFrame(()=>skip.current?.focus({preventScroll:true}));return()=>cancelAnimationFrame(frame)},[canSkip]);
 useEffect(()=>{if(preRoll||!breakDuration||!Number.isFinite(breakDuration)||breakDuration<=0||!breakStartedAt||!Number.isFinite(breakStartedAt)){setProgress(null);return;}const tick=()=>setProgress(Math.max(0,Math.min(1,(Date.now()-breakStartedAt)/(breakDuration*1000))));tick();const timer=setInterval(tick,250);return()=>clearInterval(timer)},[preRoll,breakDuration,breakStartedAt]);
 useEffect(()=>{const element=root.current;if(!element)return;const probe=document.createElement("span");probe.style.color="var(--player-dominant-color,#f20d0f)";element.appendChild(probe);const rgb=getComputedStyle(probe).color.match(/[\d.]+/g)?.slice(0,3).map(Number);probe.remove();if(rgb?.length===3){const c=rgb.map(v=>{const x=v/255;return x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4)});const l=.2126*c[0]+.7152*c[1]+.0722*c[2];setInk(l>.179?"#111":"#fff");}},[]);
 useEffect(()=>{if(info){const frame=requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>(".nexo-smart-info-close")?.focus({preventScroll:true}));return()=>cancelAnimationFrame(frame)}},[info]);
 const closeInfo=()=>{setInfo(false);setContact(false);requestAnimationFrame(()=>infoTrigger.current?.focus({preventScroll:true}))};
 const complete=(failed:boolean)=>{if(settled.current)return;settled.current=true;media.current?.pause();if(preRoll&&!failed){setExiting(true);exitTimer.current=setTimeout(()=>finish.current(run.serial,false),350)}else finish.current(run.serial,failed)};
 useEffect(()=>{settled.current=false;warmed.current=false;setExiting(false);setQrExpanded(false);setRemaining(null);last.current={time:0,at:Date.now()};const el=media.current;if(!el)return;if(!el.getAttribute("src"))el.src=item.url;el.volume=Math.max(0,Math.min(1,volume/100));el.muted=muted;
  void el.play().catch(()=>complete(true));const timer=setInterval(()=>{if(Math.abs(el.currentTime-last.current.time)>.04){last.current={time:el.currentTime,at:Date.now()}}else if(Date.now()-last.current.at>12000)complete(true)},1000);
  return()=>{clearInterval(timer);if(exitTimer.current!==null)clearTimeout(exitTimer.current);el.pause();el.removeAttribute("src");el.load()};
 },[item.url,run.serial]);
 useEffect(()=>{if(media.current){media.current.volume=Math.max(0,Math.min(1,volume/100));media.current.muted=muted}},[volume,muted]);
 const backRef=useRef(onBack);backRef.current=onBack;const infoRef=useRef(info);infoRef.current=info;const expandedRef=useRef(qrExpanded);expandedRef.current=qrExpanded;
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;(root.current?.querySelector<HTMLElement>(preRoll?".nexo-preroll-audio-qr":".nexo-lote6-smart-qr")||root.current?.querySelector<HTMLElement>(preRoll?".nexo-preroll-skip":".nexo-smart-badge")||root.current)?.focus({preventScroll:true});const back=(e:Event)=>{e.preventDefault();e.stopImmediatePropagation();if(preRoll){if(expandedRef.current)setQrExpanded(false);return;}if(contactLayerRef.current){closeContact();return;}if(infoRef.current){closeInfo();return;}if(expandedRef.current)setQrExpanded(false);else backRef.current()};const handler=(e:KeyboardEvent)=>{if(["Escape","BrowserBack","Backspace","GoBack"].includes(e.key)||e.keyCode===461||e.keyCode===10009){back(e);return}if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Enter"," "].includes(e.key))return;e.preventDefault();e.stopImmediatePropagation();const scope=contactLayerRef.current?root.current?.querySelector(".nexo-lote13-contact-layer"):infoRef.current?root.current?.querySelector(".nexo-smart-info-dialog"):root.current;const nodes=Array.from(scope?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")||[]).filter(el=>el.getClientRects().length>0);const active=document.activeElement as HTMLButtonElement|null;if(!nodes.length)return;const i=active?nodes.indexOf(active):-1;if(e.key==="Enter"||e.key===" "){if(i>=0)nodes[i].click();else nodes[0]?.focus();return}const step=e.key==="ArrowLeft"||e.key==="ArrowUp"?-1:1;nodes[(i+step+nodes.length)%nodes.length]?.focus()};window.addEventListener("keydown",handler,true);window.addEventListener("nexo:tv-back",back,true);return()=>{window.removeEventListener("keydown",handler,true);window.removeEventListener("nexo:tv-back",back,true);if(previous?.isConnected)previous.focus({preventScroll:true})}},[preRoll]);
 const updateRemaining=()=>{const el=media.current;if(el&&Number.isFinite(el.duration)&&el.duration>0){const left=Math.max(0,el.duration-el.currentTime);setRemaining(Math.ceil(left));if(preRoll&&!settled.current&&!warmed.current&&left<=(audio?10:15)){warmed.current=true;onWarmStream?.()}}};
 const props={src:item.url,autoPlay:false,onPlaying:()=>{if(preRoll&&!recorded.current){recorded.current=true;onStarted?.()}},preload:"auto",onLoadedMetadata:updateRemaining,onDurationChange:updateRemaining,onTimeUpdate:updateRemaining,onEnded:()=>complete(false),onError:()=>complete(true)};
 return <div ref={root} tabIndex={-1} className={`nexo-tv-commercial-playback${preRoll?" nexo-parity-preroll":""}${exiting?" nexo-preroll-exiting":""}`} role="region" aria-label="Publicidade">
  {/* nexo-lote5: smart video */}{preAudio?<><audio {...props} ref={el=>{media.current=el}}/>{preAudio&&item.backgroundUrl?<img className="nexo-preroll-audio-background" src={item.backgroundUrl} alt="" onError={e=>{e.currentTarget.style.display="none"}}/>:null}<div className="nexo-tv-commercial-audio" style={preAudio&&item.backgroundUrl?{visibility:"hidden"}:undefined}><span aria-hidden="true">♪</span><strong>Intervalo comercial</strong><small>A programação volta em instantes</small></div></>:<video {...props} playsInline ref={el=>{media.current=el}}/>}
  <div className="nexo-commercial-top">{preRoll && <div className="nexo-tv-commercial-label">publicidade{remaining!==null?` · ${Math.floor(remaining/60)}:${String(remaining%60).padStart(2,"0")}`:""}</div>}
   {!preRoll&&<button className="nexo-tv-commercial-back nexo-commercial-back-circle nexo-lote6-smart-back" type="button" onClick={onBack} aria-label="Voltar"><Undo2 strokeWidth={2.5}/></button>}
   {canSkip&&<button ref={skip} type="button" className="nexo-preroll-skip" onClick={()=>complete(false)}>pular <SkipForward aria-hidden="true"/></button>}
   {!preRoll&&<button ref={infoTrigger} type="button" className="nexo-smart-badge" style={{color:ink}} aria-haspopup="dialog" onClick={()=>setInfo(true)}>smart break <Plus aria-hidden="true"/></button>}
  </div>
  {!preRoll&&<svg className="nexo-smart-progress nexo-lote9-break" data-waiting={progress===null} viewBox="0 0 40 40" role={progress===null?"img":"progressbar"} aria-label={progress===null?"Intervalo em andamento; duração indisponível":"Progresso do intervalo"} aria-valuemin={progress===null?undefined:0} aria-valuemax={progress===null?undefined:100} aria-valuenow={progress===null?undefined:Math.round(progress*100)}><circle cx="20" cy="20" r="16" stroke="rgba(255,255,255,.2)" strokeWidth="3" fill="none"/><circle className="nexo-lote9-arc" cx="20" cy="20" r="16" stroke="var(--player-dominant-color,#f20d0f)" strokeWidth="3" strokeLinecap="round" fill="none" pathLength="100" strokeDasharray={progress===null?"25 75":(progress*100)+" 100"} transform="rotate(-90 20 20)" opacity={progress===0?0:1}/></svg>}
  {preRoll&&showLink?<button type="button" className={`nexo-preroll-audio-qr${qrExpanded?" nexo-qr-expanded":""}`} aria-label="Saiba mais: ampliar QR Code" aria-expanded={qrExpanded} onClick={()=>setQrExpanded(v=>!v)}><span>Saiba mais +</span><QRCodeSVG value={item.link} size={240} level="M" includeMargin/></button>:null}
  {!preRoll&&showLink&&<button type="button" className={`nexo-preroll-audio-qr nexo-lote6-smart-qr${qrExpanded?" nexo-qr-expanded":""}`} aria-label="Saiba mais: ampliar QR Code" aria-expanded={qrExpanded} onClick={()=>setQrExpanded(v=>!v)}><span>Saiba mais +</span><QRCodeSVG value={item.link} size={240} level="M" includeMargin/></button>}
  
  {!preRoll&&info&&<div className="nexo-smart-info-scrim"><section className="nexo-smart-info-dialog" role="dialog" aria-modal="true" aria-label="O que é o Smart Break?"><button type="button" className="nexo-smart-info-close nexo-commercial-back-circle" aria-label="Voltar" onClick={closeInfo}><Undo2 strokeWidth={2.5}/></button><h2>O que é o Smart Break?</h2><p>Uma experiência de publicidade digital que conecta marcas e ouvintes durante os intervalos da programação ao vivo.</p><button type="button" className="nexo-smart-contact" style={{color:ink}} disabled={!contactUrl} onClick={()=>setContact(true)}>Entre no Smart Break / Dep. Comercial</button>{!contactUrl&&<small>Contato comercial não cadastrado.</small>}</section></div>}
  {!preRoll&&info&&contact&&contactUrl&&<div className="nexo-lote13-contact-layer" role="dialog" aria-modal="true" aria-label="Contato comercial"><div className="nexo-smart-contact-qr nexo-lote13-contact-card"><button type="button" className="nexo-commercial-back-circle nexo-lote13-contact-close" aria-label="Fechar QR Code" onClick={closeContact}>×</button><QRCodeSVG value={contactUrl} size={240} level="M" includeMargin/></div></div>}
 </div>;
}
