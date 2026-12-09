import {useEffect,useState} from "react";

export type DesktopMusicConfig={owner:string;sourceOwner:string;operational:boolean;slug?:string};
export type DesktopMusicMode={kind:"cloud"}|{kind:"pending"}|{kind:"blocked";reason:string}|{kind:"local";config:DesktopMusicConfig};
type Bridge=NonNullable<NonNullable<Window["houseMixDesktop"]>["localMusic"]>;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const requests=new WeakMap<Bridge,Promise<DesktopMusicMode>>();
export function classifyDesktopMusic(value:unknown):DesktopMusicMode{
  if(value===null)return {kind:"cloud"};
  const config=value as DesktopMusicConfig;
  if(!config||!uuid.test(config.owner??"")||!uuid.test(config.sourceOwner??"")||typeof config.operational!=="boolean")
    return {kind:"blocked",reason:"Configuração local de Música inválida."};
  if(!config.operational||!config.slug||!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(config.slug))
    return {kind:"blocked",reason:"Música local ainda não autorizada para operação. Use o perfil de homologação."};
  return {kind:"local",config};
}
export function stationMusicMode(mode:DesktopMusicMode,owner?:string|null):DesktopMusicMode{
  if(mode.kind==="local"&&(!owner||owner.toLowerCase()!==mode.config.sourceOwner.toLowerCase()))
    return {kind:"blocked",reason:"A estação selecionada não corresponde ao banco local provisionado."};
  return mode;
}
export function useDesktopMusicMode():DesktopMusicMode{
  const bridge=window.houseMixDesktop?.localMusic;
  const [mode,setMode]=useState<DesktopMusicMode>(()=>bridge?{kind:"pending"}:{kind:"cloud"});
  useEffect(()=>{
    if(!bridge)return;
    let active=true;
    let request=requests.get(bridge);
    if(!request){
      request=bridge("status").then(classifyDesktopMusic).catch(()=>({kind:"blocked",reason:"Não foi possível verificar a autoridade local de Música."}));
      requests.set(bridge,request);
    }
    void request.then(value=>{if(active)setMode(value);});
    return()=>{active=false;};
  },[bridge]);
  return mode;
}
