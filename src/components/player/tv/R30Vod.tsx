import {useEffect,useRef,useState} from "react";
import {List,Pause,Play,SkipBack,SkipForward,Undo2,Volume2,VolumeX} from "lucide-react";
import {type Episode,validClip} from "./R30Catalog";
import {setTvRadioStandby} from "./tvAudio";
import {OttFrame} from "./OttFrame";
import {activeNexoProfile} from "./OttNativeRewards";
import "./R30Vod.css";

interface Player {
  playVideo():void;pauseVideo():void;destroy():void;getCurrentTime():number;getDuration():number;
  setVolume(volume:number):void;mute():void;unMute():void;seekTo(seconds:number,allow:boolean):void;getIframe?():HTMLIFrameElement;unloadModule?(name:string):void;
}
interface Api {Player:new (node:HTMLElement,config:Record<string,unknown>)=>Player}
let pending:Promise<Api>|undefined;
function youtube(){
  const api=()=> (window as Window & {YT?:Api}).YT;
  if(api()?.Player)return Promise.resolve(api()!);
  if(!pending)pending=new Promise<Api>((resolve,reject)=>{
    const src="https://www.youtube.com/iframe_api";
    const existing=document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    const script=existing||document.createElement("script");
    // Share the script with pre-roll, without replacing its callback.
    const start=Date.now();
    const check=window.setInterval(()=>{
      if(!api()?.Player && Date.now()-start<15000)return;
      clearInterval(check);
      if(api()?.Player)resolve(api()!);
      else {pending=undefined;if(!existing)script.remove();reject(Error("YouTube"))}
    },100);
    if(!existing){script.src=src;document.head.appendChild(script)}
  });
  return pending;
}
export function vodTime(value:number){
  const seconds=Math.floor(Math.max(0,value));
  const pad=(n:number)=>String(n).padStart(2,"0");
  return (seconds>=3600?Math.floor(seconds/3600)+":":"")+pad(Math.floor(seconds/60)%60)+":"+pad(seconds%60);
}
export function vodResume(top:boolean,position:number,duration:number){
  return top||!Number.isFinite(position)||position<0||(duration>0&&position>=duration-2)?0:position;
}
export function vodLimit(seconds:number,duration:number){
  return Math.max(0,Math.min(seconds,duration-1));
}
type Props={queue:Episode[];selected:string;owner:string;user:string;top:boolean;catalog:string;
  alternate?:(episode:Episode,failed:string[],signal:AbortSignal)=>Promise<string|undefined>;
  pauseAd?:(episode:Episode,resume:()=>void)=>React.ReactNode;
  logo?:string|null;volume:number;muted:boolean;mute:(value:boolean)=>void;exit:()=>void;blocked:boolean};

export function R30Vod(p:Props){
  const [index,setIndex]=useState(()=>Math.max(0,p.queue.findIndex(v=>v.videoId===p.selected)));
  const clip=p.queue[index];
  const automatic=useRef(false);
  const [info,setInfo]=useState(false);
  const [paused,setPaused]=useState(false);
  const recovery=useRef({key:"",id:"",tries:0,failed:new Set<string>(),retried:new Set<string>()});
  const [attempt,retry]=useState(0);
  const [recoveringClip,setRecoveringClip]=useState(false);
  const failedBySong=useRef(new Map<string,Set<string>>());
  const successfulBySong=useRef(new Map<string,string>());
  const [playing,setPlaying]=useState(false),[error,setError]=useState(false),[failure,setFailure]=useState<number|null>(null);
  const [visible,show]=useState(true),[list,open]=useState(false);
  const [time,tick]=useState(0),[duration,total]=useState(0),[preview,seek]=useState<number|null>(null);
  const node=useRef<HTMLDivElement>(null),player=useRef<Player>(),ready=useRef(false);
  const play=useRef<HTMLButtonElement>(null),playlist=useRef<HTMLButtonElement>(null);
  const hide=useRef<number>(),ended=useRef(false),root=useRef<HTMLDivElement>(null);
  const latest=useRef(p);latest.current=p;
  const key=JSON.stringify(["r30-vod",p.owner,p.user,activeNexoProfile(),clip?.videoId]);
  const wake=()=>{
    clearTimeout(hide.current);show(true);
    if(playing&&!list&&preview===null)hide.current=window.setTimeout(()=>show(false),8000);
  };
  useEffect(()=>{wake();return()=>clearTimeout(hide.current)},[playing,list,preview,index]);
  useEffect(()=>{
    setTvRadioStandby(true);
    return ()=>setTvRadioStandby(false);
  },[]);
  useEffect(()=>{
    if(!clip||!validClip(clip.videoId)||!node.current||p.blocked)return;
    if(recovery.current.key!==key)recovery.current={key,id:successfulBySong.current.get(key)||clip.videoId,tries:0,failed:failedBySong.current.get(key)||new Set(),retried:new Set()};
    failedBySong.current.set(key,recovery.current.failed);
    const current=recovery.current;
    const abort=new AbortController();
    let recovering=false,delay:number|undefined,playbackConfirmed=false,autoplayBlocked=false;
    const mount=document.createElement("div");
    node.current.replaceChildren(mount);
    let active=true,instance:Player|undefined,timer:number|undefined,last=0;
    ready.current=false;ended.current=false;
    setPaused(false);setPlaying(false);setError(false);setRecoveringClip(false);setFailure(null);tick(0);total(0);seek(null);
    let start=0;
    try {
      const saved=JSON.parse(localStorage.getItem(key)||"{}");
      start=vodResume(p.top,saved.position,saved.duration);
    }catch{}
    const save=()=>{
      if(!ready.current||!instance||p.top)return;
      try {
        const position=ended.current?0:instance.getCurrentTime(),duration=instance.getDuration();
        if(duration>0&&Number.isFinite(position))localStorage.setItem(key,JSON.stringify({position,duration}));
      }catch{}
    };
    let infoStart:number|undefined,infoEnd:number|undefined;setInfo(false);
    const fail=async(event?:{data?:number})=>{
      if(!active||recovering||ended.current)return;
      recovering=true;setRecoveringClip(true);clearTimeout(timeout);setPlaying(false);setPaused(false);show(true);
      const code=event?.data??0;setFailure(code);console.warn("[Nexo VOD] erro do YouTube",{code,videoId:current.id,origin:location.origin,attempt:current.tries});
      const rejected=[2,100,101,150].includes(code);
      if(code===153){setRecoveringClip(false);setError(true);return;}
      if(current.tries<8){
        const id=current.id;
        if(!rejected&&!p.top&&!current.retried.has(id)){
          current.retried.add(id);current.tries++;
          delay=window.setTimeout(()=>{if(active&&recovering)retry(n=>n+1)},450);
          return;
        }
        current.failed.add(id);successfulBySong.current.delete(key);
        if(p.top&&p.alternate){
          delay=window.setTimeout(()=>{abort.abort();if(active){setRecoveringClip(false);setError(true)}},25000);
          try{
            const next=await p.alternate(clip,[...current.failed],abort.signal);
            if(!active||abort.signal.aborted||!recovering)return;
            if(next&&validClip(next)&&!current.failed.has(next)){
              clearTimeout(delay);current.id=next;current.tries++;retry(n=>n+1);return;
            }
          }catch{/* Keep manual retry and next available. */}
          clearTimeout(delay);
        }
      }
      if(active&&recovering){setRecoveringClip(false);setError(true);}
    };
    const timeout=window.setTimeout(()=>{if(!playbackConfirmed&&!autoplayBlocked)void fail()},18000);
    void youtube().then(api=>{
      if(!active)return;
      const frame=document.createElement("iframe");frame.title="Videoclipe";frame.referrerPolicy="strict-origin-when-cross-origin";frame.allow="autoplay; encrypted-media; fullscreen; picture-in-picture";frame.allowFullscreen=true;
      const params=new URLSearchParams({enablejsapi:"1",origin:window.location.origin,autoplay:"1",controls:"0",playsinline:"1",rel:"0",cc_load_policy:"0",mute:latest.current.muted?"1":"0",start:String(Math.floor(start))});
      frame.id="nexo-vod-"+Math.random().toString(36).slice(2);frame.width="100%";frame.height="100%";
      frame.src="https://www.youtube.com/embed/"+current.id+"?"+params;node.current?.replaceChildren(frame);
      instance=new api.Player(frame,{videoId:current.id,width:"100%",height:"100%",
        playerVars:{autoplay:1,controls:0,playsinline:1,enablejsapi:1,disablekb:1,rel:0,cc_load_policy:0,origin:window.location.origin,start:Math.floor(start)},
        events:{
          onApiChange:()=>{try{instance?.unloadModule?.("captions");}catch{}},
          onReady:({target}:{target:Player})=>{
            if(!active)return;
            ready.current=true;player.current=target;const frame=target.getIframe?.();if(frame){frame.referrerPolicy="strict-origin-when-cross-origin";frame.setAttribute("allow","autoplay; encrypted-media; fullscreen; picture-in-picture");}
            try{target.unloadModule?.("captions");}catch{}
            target.setVolume(latest.current.volume);
            if(latest.current.muted)target.mute();else target.unMute();
            target.playVideo();
            timer=window.setInterval(()=>{
              const t=target.getCurrentTime(),d=target.getDuration();
              if(Number.isFinite(t))tick(t);
              if(t>0.25&&d>0){playbackConfirmed=true;clearTimeout(timeout);setRecoveringClip(false);}
              if(Number.isFinite(d))total(d);
              if(Date.now()-last>=5000&&t>0){save();last=Date.now()}
            },500);
          },
          onStateChange:({data}:{data:number})=>{
            if(!active)return;
            if(data===1){
              if(p.top&&infoStart===undefined){
                infoStart=window.setTimeout(()=>{setInfo(true);infoEnd=window.setTimeout(()=>setInfo(false),7000)},automatic.current?5000:4000);
              }
              playbackConfirmed=true;autoplayBlocked=false;successfulBySong.current.set(key,current.id);recovering=false;setRecoveringClip(false);clearTimeout(delay);setPaused(false);clearTimeout(timeout);setError(false);setPlaying(true);ended.current=false}
            if(data===2){setPlaying(false);setPaused(true)}
            if(data===0&&!ended.current&&!recovering){
              setPaused(false);clearTimeout(timeout);
              ended.current=true;save();setPlaying(false);
              if(p.top){
                if(index+1<latest.current.queue.length){automatic.current=true;setIndex(index+1)}
                else latest.current.exit();
              }
            }
          },
          onError:fail,
          onAutoplayBlocked:()=>{if(active&&!recovering){autoplayBlocked=true;setPaused(false);setPlaying(false);show(true);}},
        }});
    }).catch(fail);
    return ()=>{
      active=false;clearTimeout(infoStart);clearTimeout(infoEnd);abort.abort();clearTimeout(delay);clearInterval(timer);clearTimeout(timeout);save();
      ready.current=false;player.current=undefined;instance?.destroy();
    };
  },[key,attempt,p.blocked]);
  useEffect(()=>{
    const target=player.current;if(!target)return;
    target.setVolume(p.volume);if(p.muted)target.mute();else target.unMute();
  },[p.volume,p.muted]);
  useEffect(()=>{
    if(!visible)return;
    const entry=root.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');
    if(list&&entry){entry.focus();entry.scrollIntoView?.({block:"nearest"})}
    else play.current?.focus({preventScroll:true});
  },[list,index,visible]);
  const select=(i:number)=>{if(!p.queue[i])return;automatic.current=false;open(false);if(i===index)retry(n=>n+1);else setIndex(i)};
  const step=(direction:number)=>{if(duration>0)seek(v=>vodLimit((v??time)+direction*5,duration))};
  const toggle=()=>{
    if(recoveringClip)return;
    if(error){failedBySong.current.delete(key);recovery.current.key="";retry(n=>n+1);return}
    if(preview!==null){player.current?.seekTo(preview,true);seek(null);player.current?.playVideo()}
    else if(playing)player.current?.pauseVideo();else player.current?.playVideo();
  };
  const back=()=>{
    if(list){open(false);playlist.current?.focus()}
    else if(preview!==null)seek(null);
    else p.exit();
  };
  useEffect(()=>{
    const handler=(e:KeyboardEvent)=>{
      if(e.altKey||e.metaKey||e.ctrlKey||p.blocked)return;
      if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Enter"," ","Escape","Backspace"].includes(e.key))return;
      const resume=root.current?.querySelector<HTMLButtonElement>(".r30-resume");
      if(resume){
        if(root.current?.querySelector(".nexo-ad-qr"))return;
        if(["Escape","Backspace","Enter"," "].includes(e.key))resume.click();
        e.preventDefault();e.stopImmediatePropagation();return;
      }
      wake();
      const target=document.activeElement;
      const buttons=Array.from(root.current?.querySelectorAll<HTMLButtonElement>(list?"aside button":"nav button:not(:disabled)")??[]);
      const i=buttons.findIndex(b=>b===target);
      if(e.key==="Escape"||e.key==="Backspace")back();
      else if(!visible)show(true);
      else if(e.key==="Enter"||e.key===" "){if(preview!==null||i<0)toggle();else buttons[i].click()}
      else if(list)buttons[i+(e.key==="ArrowUp"?-1:1)]?.focus();
      else if(e.key==="ArrowUp")root.current?.querySelector("input")?.focus();
      else if(e.key==="ArrowDown")play.current?.focus();
      else if(target?.tagName==="INPUT"||preview!==null)step(e.key==="ArrowLeft"?-1:1);
      else buttons[i+(e.key==="ArrowLeft"?-1:1)]?.focus();
      e.preventDefault();e.stopImmediatePropagation();
    };
    window.addEventListener("keydown",handler,true);
    return()=>window.removeEventListener("keydown",handler,true);
  });
  if(!clip||!validClip(clip.videoId))return <button onClick={p.exit}>Vídeo indisponível. Voltar</button>;
  const left=Math.floor(duration)-Math.floor(time);
  const next=left>=21&&left<=30?p.queue[index+1]:undefined;
  const card=next||clip;
  const transitionClip=p.top&&!paused&&!error&&!p.blocked?(duration>0&&left>=0&&left<=6&&p.queue[index+1]?p.queue[index+1]:automatic.current&&time<6?clip:undefined):undefined;
  return <OttFrame className="r30-vod" root={root}>
    {paused&&!p.blocked&&!error&&!list&&preview===null&&p.pauseAd?.(clip,()=>player.current?.playVideo())}
    <div className="r30-screen" data-error={error} ref={node}/>
    {transitionClip&&<div className="r05-vod-transition"><img src={transitionClip.thumbnail} alt=""/><small>Já vai começar</small><strong>{transitionClip.title}</strong><span>{transitionClip.artist}</span></div>}
    <div className="r30-vod-surface" onPointerMove={wake} onClick={()=>visible?toggle():wake()}/>
    {(visible||p.top)&&p.logo&&<img className="r30-vod-brand" src={p.logo} alt=""/>}{p.top&&<div className="r05-vod-seal"><small>SEU</small><b>TOP 10</b></div>}
    {p.top&&!visible&&!paused&&!p.blocked&&(info||next)&&<div className="r30-clip-info" key={card.videoId}>
      {card.thumbnail&&<img src={card.thumbnail} alt=""/>}
      <div>{next&&<small>Próxima música</small>}<strong>{card.title}</strong><span>{card.artist}</span></div>
    </div>}
    {visible&&<div className="r30-controls" onPointerMove={wake}>
      <section data-top={p.top}>
        {p.top&&clip.thumbnail&&<img className="r05-vod-cover" src={clip.thumbnail} alt=""/>}{!p.top&&<span>{p.catalog}</span>}<strong>{clip.title}</strong><small>{clip.artist}</small>
      </section>
      <input type="range" min={0} max={duration} disabled={!duration} value={preview??time} step={1} aria-label="Posição"
        onChange={e=>seek(vodLimit(Number(e.target.value),duration))} onPointerUp={()=>{if(preview!==null)toggle()}}/>
      <div><time>{vodTime(preview??time)}</time>{preview!==null&&"OK para confirmar"}<time>{vodTime(duration)}</time></div>
      <nav>
        <button onClick={back} aria-label="Voltar"><Undo2/></button>
        <button onClick={()=>step(-1)} aria-label="Retroceder">◀◀</button>
        <button ref={play} onClick={toggle} aria-label={playing?"Pausar":"Reproduzir"}>{playing?<Pause/>:<Play/>}</button>
        <button onClick={()=>step(1)} aria-label="Avançar">▶▶</button>
        <button onClick={()=>p.mute(!p.muted)} aria-label="Som">{p.muted?<VolumeX/>:<Volume2/>}</button>
        <button disabled={!index} onClick={()=>select(index-1)} aria-label="Anterior"><SkipBack/></button>
        <button ref={playlist} onClick={()=>open(!list)} aria-label="Playlist"><List/></button>
        <button disabled={index+1>=p.queue.length} onClick={()=>select(index+1)} aria-label="Próximo"><SkipForward/></button>
      </nav>
      {list&&<aside className="r06-vod-playlist" aria-label="Sua playlist"><h2>Sua playlist <span>{index+1}/{p.queue.length}</span></h2>{p.queue.map((item,i)=><button key={item.videoId+":"+i} aria-current={i===index} onClick={()=>select(i)}>
        <img src={item.thumbnail} alt=""/><span className="r06-vod-list-copy"><b>{item.title}</b><small>{item.artist}</small></span><span className="r06-vod-list-rank">{i===index?"▶":"#"+(i+1)}</span>
      </button>)}</aside>}
      {recoveringClip&&!error&&!list&&<div className="r05-vod-failure" role="status"><strong>Buscando uma versão disponível deste videoclipe…</strong></div>}
      {error&&!list&&<div className="r05-vod-failure" role="status"><strong>{failure===153?"O YouTube não reconheceu a origem deste Player.":"Não foi possível reproduzir este videoclipe."}{failure!==null&&<small className="r06-error-code">Código YouTube: {failure||"tempo limite"}</small>}</strong><button onClick={toggle}>Tentar novamente</button>{index+1<p.queue.length&&<button onClick={()=>select(index+1)}>Próxima música</button>}</div>}
    </div>}
  </OttFrame>;
}
