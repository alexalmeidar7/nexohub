import workletUrl from "./r09SmartAudio.worklet.js?url";
import {isPlayerOtt,isPlayerTvApp} from "@/lib/playerTvApp";
// No media source is rerouted before the context and processor are ready.
// CORS-less external video and cross-origin YouTube iframes remain untouched.
type Graph={source:MediaElementAudioSourceNode;node:AudioWorkletNode|null;connected:boolean;volume:()=>void;reset:()=>void};
const graphs=new WeakMap<HTMLMediaElement,Graph>();
const connected=new Set<HTMLMediaElement>();
let context:AudioContext|undefined,ready:Promise<boolean>|undefined;
function eligible(media:HTMLMediaElement){
 if(media.readyState<2||media.paused||media.ended||!media.currentSrc||media.currentSrc.startsWith("data:"))return false;
 // crossOrigin must already have been applied by the playback owner. Do not change stream credentials or reload media.
 return media.crossOrigin==="anonymous"||media.crossOrigin==="use-credentials";
}
function connect(media:HTMLMediaElement){
 if(!context||context.state!=="running"||!eligible(media))return;
 let g=graphs.get(media);
 if(g){if(!g.connected){if(g.node)g.node.connect(context.destination);g.source.connect(g.node||context.destination);g.connected=true;connected.add(media);}g.volume();return;}
 try{
  const node=new AudioWorkletNode(context,"nexo-smart-audio-r09");node.connect(context.destination);
  let source:MediaElementAudioSourceNode;
  try{source=context.createMediaElementSource(media);}catch{node.disconnect();return;}
  const volume=()=>{node.port.postMessage({type:"bypass",value:media.muted||media.volume<.15,muted:media.muted||media.volume===0});};
  const reset=()=>node.port.postMessage({type:"reset"});
  g={source,node,connected:true,volume,reset};graphs.set(media,g);connected.add(media);
  const direct=()=>{if(g?.node!==node)return;source.disconnect();node.disconnect();g.node=null; if(g.connected&&context)source.connect(context.destination);media.dataset.nexoSmartAudio="bypass";};
  node.addEventListener("processorerror",direct,{once:true});
  try{source.connect(node);media.dataset.nexoSmartAudio="active";volume();}catch{direct();}
  media.addEventListener("volumechange",volume);media.addEventListener("emptied",reset);
 }catch{/* Unsupported browser: leave the original media pipeline unchanged. */}
}
function scan(){if(!isPlayerOtt()||isPlayerTvApp())return;document.querySelectorAll<HTMLMediaElement>("audio,video").forEach(connect);}
function prune(){for(const media of connected){if(media.isConnected)continue;const g=graphs.get(media);if(g){g.source.disconnect();g.node?.disconnect();g.connected=false;}connected.delete(media);}}
async function prepare(active:()=>boolean){
 if(!isPlayerOtt()||isPlayerTvApp()||typeof AudioContext==="undefined"||typeof AudioWorkletNode==="undefined")return;
 try{
  context??=new AudioContext();if(!context.audioWorklet)return;
  // Called inside a trusted gesture, before any asynchronous module fetch.
  const resume=context.state==="running"?Promise.resolve():context.resume();
  ready??=context.audioWorklet.addModule(workletUrl).then(()=>true,()=>false);
  await resume;if(await ready&&active())scan();
 }catch{/* No audio graph is created on an unsupported or locked context. */}
}
export function installWebSmartAudio(){
 if(!isPlayerOtt()||isPlayerTvApp())return ()=>{};
 let stopped=false;
 let preparing=false;
 const gesture=()=>{if(stopped||preparing)return;preparing=true;void prepare(()=>!stopped).finally(()=>{preparing=false;});};
 const playing=(event:Event)=>{const media=event.target;if(media instanceof HTMLMediaElement&&ready)void ready.then(async ok=>{if(!ok||stopped||!isPlayerOtt()||isPlayerTvApp())return;if(context?.state!=="running")await context?.resume().catch(()=>{});if(!stopped)connect(media);});};
 const wake=()=>{if(!document.hidden&&context&&context.state!=="running")void context.resume().catch(()=>{});};
 document.addEventListener("pointerdown",gesture,true);document.addEventListener("keydown",gesture,true);document.addEventListener("click",gesture,true);document.addEventListener("playing",playing,true);document.addEventListener("visibilitychange",wake);
 // Observe removals rather than polling forever; batch DOM changes into one cleanup.
 let timer:ReturnType<typeof setTimeout>|undefined;
 const observer=new MutationObserver(records=>{if(!connected.size||!records.some(r=>r.removedNodes.length))return;clearTimeout(timer);timer=setTimeout(prune,100);});
 observer.observe(document.documentElement,{childList:true,subtree:true});
 return ()=>{stopped=true;document.removeEventListener("pointerdown",gesture,true);document.removeEventListener("keydown",gesture,true);document.removeEventListener("click",gesture,true);document.removeEventListener("playing",playing,true);document.removeEventListener("visibilitychange",wake);observer.disconnect();clearTimeout(timer);prune();};
}
