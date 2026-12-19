import { useEffect, useRef, useState } from "react";
import type { LocalProgramsRequest } from "@/hooks/useLocalCommercial";

export default function AdsMediaPreview({ src, request, kind, className, alt="" }: {
  src:string; request?:LocalProgramsRequest; kind:"image"|"audio"|"video"; className?:string; alt?:string;
}) {
  const container=useRef<HTMLDivElement>(null);
  const [loaded,setLoaded]=useState<{source:string;url:string}>();
  const [failed,setFailed]=useState<string>();
  const read=request?.mediaBlob;
  const hash=/^\/__housemix_program_media\/([a-f0-9]{64})$/.exec(src)?.[1];
  useEffect(()=>{
    if(!read||!hash||!container.current)return;
    const controller=new AbortController();
    let objectUrl:string|undefined;
    function load(){
      void read!(hash!,controller.signal).then(blob=>{
        if(controller.signal.aborted)return;
        if(!blob.type.startsWith(kind+"/"))throw Error("invalid_commercial_media");
        objectUrl=URL.createObjectURL(blob);
        setLoaded({source:src,url:objectUrl});
      }).catch(()=>{if(!controller.signal.aborted)setFailed(src);});
    }
    const observer=typeof IntersectionObserver==="undefined"?null:new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){observer?.disconnect();load();}
    });
    if(observer)observer.observe(container.current);
    else load();
    return ()=>{controller.abort();observer?.disconnect();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[src,read,hash,kind]);
  const url=request&&!src.startsWith("blob:")?(loaded?.source===src?loaded.url:undefined):src;
  return <div ref={container} className="w-full">
    {url ? kind==="video" ? <video src={url} controls preload="metadata" className={className}/> :
      kind==="audio" ? <audio src={url} controls preload="metadata" className={className}/> :
      <img src={url} alt={alt} className={className}/> :
      <span className="text-xs text-slate-500">{hash&&failed!==src?"Carregando mídia…":"Mídia indisponível localmente."}</span>}
  </div>;
}
