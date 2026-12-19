import {useEffect,useMemo,useState} from "react";
import TpMenu from "./TpMenu";
import {TP_RESPONSIVE_STYLES} from "./tp-utils";
import {createTpLocal,type TpClient} from "./tp-local";
import TpController from "./TpController";
import TpScreen from "./TpScreen";
import TpMessage from "./TpMessage";

export default function LocalTpWorkspace({client,initialView,onLogout,inline=false}:{
  client:TpClient;initialView:"menu"|"tp"|"controlar";onLogout:()=>void;inline?:boolean;
}){
  const local=useMemo(()=>createTpLocal(client),[client]);
  const [view,setView]=useState<"menu"|"tp"|"controlar"|"mensagem">(initialView);
  useEffect(()=>{
    const style=document.createElement("style");
    style.textContent=TP_RESPONSIVE_STYLES;
    document.head.appendChild(style);
    return ()=>style.remove();
  },[]);
  const back=()=>setView("menu");
  if(view==="tp")return <TpScreen user={null} local={local} onBack={back}/>;
  if(view==="controlar")return <TpController user={null} local={local} onBack={back}/>;
  if(view==="mensagem")return <TpMessage onBack={back}
    sendLocal={message=>local.send({event:"tp-message",payload:message})}/>;
  const open=(target:"tp"|"controlar")=>{
    if(inline){setView(target);return;}
    const url=new URL("/tp-externo",location.origin);
    url.searchParams.set("hmo","local");
    url.searchParams.set("view",target);
    window.open(url,"_blank","noopener,noreferrer");
  };
  return <TpMenu local={local} onLogout={onLogout} onMessage={()=>setView("mensagem")}
    onControl={()=>open("controlar")} onOpenTp={()=>open("tp")}/>;
}
