import {useEffect,useState} from 'react';
import Hls from 'hls.js';
import type {SceneContent} from '@/lib/sceneLayers';
export default function SceneSpectrum({content,url,width,height}:{content:SceneContent;url?:string|null;width:number;height:number}){
 const [bins,setBins]=useState<number[]>([]),[status,setStatus]=useState('');
 useEffect(()=>{
  setBins([]);setStatus('');if(!content.spectrum)return;
  if(!url){setStatus('Streaming de áudio não disponível');return}
  let ctx:AudioContext|undefined,audio:HTMLAudioElement|undefined,hls:Hls|undefined,frame=0,alive=true;
  let unsubscribe=()=>{};
  try{
   const u=new URL(url);if(!['http:','https:'].includes(u.protocol))throw Error('invalid stream');
   ctx=new AudioContext();audio=new Audio();audio.crossOrigin='anonymous';audio.preload='auto';
   const analyser=ctx.createAnalyser();analyser.fftSize=512;analyser.smoothingTimeConstant=.82;
   const source=ctx.createMediaElementSource(audio),gain=ctx.createGain();gain.gain.value=0;
   source.connect(analyser);analyser.connect(gain);gain.connect(ctx.destination);
   const values=new Uint8Array(analyser.frequencyBinCount);let last=0,silentSince=0;
   const draw=(t:number)=>{if(!alive)return;if(t-last>40){last=t;analyser.getByteFrequencyData(values);const next=Array.from({length:96},(_,i)=>values[Math.min(values.length-1,Math.round(i*1.65))]/255);setBins(next);if(next.some(v=>v>.005)){silentSince=0;setStatus('')}else{if(!silentSince)silentSince=t;if(t-silentSince>8000)setStatus('Sem sinal de áudio analisável (silêncio ou CORS)')}}frame=requestAnimationFrame(draw)};
   const start=()=>{void ctx!.resume().then(()=>audio!.play()).then(()=>{if(alive){setStatus('');cancelAnimationFrame(frame);frame=requestAnimationFrame(draw)}}).catch(()=>{if(alive)setStatus('Clique no cenário para ativar o áudio')})};
   const fail=()=>{if(alive)setStatus('Áudio indisponível para análise (CORS/formato)')};
   audio.addEventListener('error',fail);window.addEventListener('pointerdown',start);window.addEventListener('keydown',start);
   unsubscribe=()=>{window.removeEventListener('pointerdown',start);window.removeEventListener('keydown',start);audio?.removeEventListener('error',fail)};
   if(/\.m3u8(?:$|[?#])/i.test(url)&&Hls.isSupported()&&!audio.canPlayType('application/vnd.apple.mpegurl')){
    hls=new Hls();hls.on(Hls.Events.MANIFEST_PARSED,start);hls.on(Hls.Events.ERROR,(_e,d)=>{if(d.fatal)fail()});hls.loadSource(url);hls.attachMedia(audio);
   }else{audio.src=url;start()}
  }catch{setStatus('Análise de áudio indisponível')}
  return()=>{alive=false;unsubscribe();cancelAnimationFrame(frame);hls?.destroy();if(audio){audio.pause();audio.removeAttribute('src');audio.load()}void ctx?.close().catch(()=>{})}
 },[content.spectrum,url]);
 const h=height*Math.min(100,Math.max(5,content.spectrumHeight??35))/100,y=height*Math.min(100,Math.max(0,content.spectrumY??75))/100,color=content.spectrumColor||'#FFFFFF';
 const step=width/Math.max(bins.length,1),wave=bins.map((v,i)=>`${(i+.5)*step},${y-v*h}`).join(' ');
 return <g pointerEvents="none" opacity=".8">{content.spectrumStyle==='wave'?<polyline points={wave} fill="none" stroke={color} strokeWidth={height*.009} strokeLinejoin="round"/>:bins.map((v,i)=><rect key={i} x={i*step+step*.12} y={y-v*h*(content.spectrumStyle==='mirror'?.5:1)} width={step*.76} height={Math.max(0,v*h)} rx={step*.12} fill={color}/>)}{status&&<text x={width*.5} y={height*.96} fontSize={height*.025} fill={color} textAnchor="middle" opacity=".85">{status}</text>}</g>
}
