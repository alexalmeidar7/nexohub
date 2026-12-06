import {useEffect,useState} from 'react';
export default function LocutorArt({src,alt,className,fallback}:{src:string;alt:string;className?:string;fallback:string}){
 const [state,setState]=useState({src,attempt:0,failed:false});
 const current=state.src===src?state:{src,attempt:0,failed:false};
 useEffect(()=>{setState({src,attempt:0,failed:false})},[src]);
 let url=src;
 // A signed URL must never be modified. Only retry ordinary public HTTP URLs.
 if(current.attempt>0)try{const u=new URL(src,window.location.origin);if(['https:','http:'].includes(u.protocol)&&!u.searchParams.has('token')&&!u.searchParams.has('signature')){u.searchParams.set('nexo_retry',String(current.attempt));url=u.href}}catch{}
 useEffect(()=>{if(!current.failed||current.attempt>=2)return;const timer=setTimeout(()=>setState({src,attempt:current.attempt+1,failed:false}),1000*(current.attempt+1));return()=>clearTimeout(timer)},[src,current.failed,current.attempt]);
 if(!src||current.failed)return <span className="w-full h-full flex items-center justify-center text-center text-xs px-2" title={alt}>{fallback}</span>;
 return <img key={url} src={url} alt={alt} className={className} onError={()=>setState({src,attempt:current.attempt,failed:true})}/>;
}
