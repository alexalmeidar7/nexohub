import {useEffect,useRef,useState} from 'react';
import type {TelaPromoConfig} from '@/components/ConfigTelaPromoPage';
export default function LocutorPreview({owner,config}:{owner?:string;config:TelaPromoConfig}){
 const frame=useRef<HTMLIFrameElement>(null),host=useRef<HTMLDivElement>(null);const [scale,setScale]=useState(.5),[ready,setReady]=useState(false);const [attempt,setAttempt]=useState(0);
 const send=()=>frame.current?.contentWindow?.postMessage({type:'nexo-locutor-preview',config},location.origin);
 useEffect(()=>{const node=host.current;if(!node)return;const resize=()=>setScale(node.clientWidth/1200);resize();const obs=new ResizeObserver(resize);obs.observe(node);return()=>obs.disconnect()},[]);
 useEffect(()=>{const listen=(e:MessageEvent)=>{if(e.origin===location.origin&&e.source===frame.current?.contentWindow&&e.data?.type==='nexo-locutor-preview-ready'){setReady(true);send();}};window.addEventListener('message',listen);send();return()=>window.removeEventListener('message',listen)},[config,attempt]);
 return <><div ref={host} className="relative w-full overflow-hidden rounded-xl border border-slate-200 bg-black" style={{height:760*scale}}>{owner&&<iframe key={`${owner}-${attempt}`} ref={frame} title="Prévia real do módulo locutor" src={`/user/${encodeURIComponent(owner)}/nexohub/locutor?locutorPreview=1`} onLoad={send} style={{width:1200,height:760,border:0,transform:`scale(${scale})`,transformOrigin:'top left',pointerEvents:'none'}}/>}</div><div className="flex items-center justify-between text-xs text-slate-600"><span>{ready?'Prévia real · alterações não salvas':'Aguardando prévia real do módulo'}</span><button type="button" onClick={()=>{setReady(false);setAttempt(n=>n+1)}}>Recarregar prévia</button></div></>;
}
