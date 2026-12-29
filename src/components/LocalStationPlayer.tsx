import {useEffect,useState} from "react";
import {supabase} from "@/integrations/supabase/client";
import {getPlayerVideoHost} from "@/lib/playerVideoHost";

export type StationChannel={id:string;nome:string;url:string;type:string;art:string|null};
export type StationPlayerState={station:{nome:string;logo:string|null};channels:StationChannel[];activeIdx:number;activeChannel:StationChannel|null;
  isPlaying:boolean;isLoading:boolean;isMuted:boolean;volume:number};
export const STATION_PLAYER_EVENT="housemix:station-player";
let last:StationPlayerState|null=null;
export const readStationPlayer=()=>last;

const text=(value:unknown)=>typeof value==="string"?value.trim():"";
export function stationChannels(rows:Record<string,unknown>[]|null|undefined):StationChannel[]{
  return (rows??[]).filter(row=>row.active!==false&&row.type!=="catalog"&&/^https?:\/\//i.test(text(row.url)))
    .sort((a,b)=>(Number(a.numero_canal)||0)-(Number(b.numero_canal)||0))
    .map(row=>({id:text(row.id),nome:text(row.name),url:text(row.url),type:text(row.type),art:text(row.logo_url)||text(row.cover_url)||text(row.background_url)||null}));
}

// The sound of the home mini player in the local House Mix: the station's own channels. Only plays when someone asks.
export default function LocalStationPlayer({owner}:{owner:string}){
  const [channels,setChannels]=useState<StationChannel[]>([]);
  const [station,setStation]=useState<{nome:string;logo:string|null}>({nome:"",logo:null});
  useEffect(()=>{
    let live=true;
    const load=async()=>{
      const [list,company]=await Promise.all([supabase.from("streaming_channels").select("*").eq("user_id",owner),
        supabase.from("empresa_config").select("*").eq("user_id",owner).maybeSingle()]);
      if(!live)return;
      const keep=<T,>(next:T)=>(old:T)=>JSON.stringify(old)===JSON.stringify(next)?old:next;
      if(!list.error)setChannels(keep(stationChannels(list.data as Record<string,unknown>[])));
      if(!company.error&&company.data){const data=company.data as Record<string,unknown>;setStation(keep({nome:text(data.nome),logo:text(data.logo)||null}));}
    };
    const read=()=>void load().catch(()=>{});
    read();
    const timer=window.setInterval(read,60_000);
    return()=>{live=false;window.clearInterval(timer);};
  },[owner]);

  useEffect(()=>{
    let activeIdx=Math.max(0,channels.findIndex(channel=>channel.id===last?.activeChannel?.id));
    let volume=last?.volume??0.8,isMuted=last?.isMuted??false,isPlaying=false,isLoading=false;
    let media:HTMLVideoElement|null=null,hls:{destroy():void}|null=null,retry=0,tries=0,turn=0;
    const publish=()=>{
      last={station,channels,activeIdx,activeChannel:channels[activeIdx]??null,isPlaying,isLoading,isMuted,volume};
      window.dispatchEvent(new CustomEvent(STATION_PLAYER_EVENT,{detail:last}));
    };
    const release=()=>{
      turn++;window.clearTimeout(retry);hls?.destroy();hls=null;
      if(media){const old=media;media=null;old.pause();old.removeAttribute("src");old.load();old.remove();}
    };
    const stop=()=>{release();tries=0;isPlaying=false;isLoading=false;publish();};
    const start=async()=>{
      const channel=channels[activeIdx];
      if(!channel)return;
      release();
      const mine=turn,element=document.createElement("video");
      media=element;isLoading=true;publish();
      element.volume=volume;element.muted=isMuted;element.playsInline=true;
      element.style.cssText="width:100%;height:100%;object-fit:cover";
      getPlayerVideoHost()?.appendChild(element);
      // A live stream may drop: it comes back by itself, but an address that never answers stops asking.
      const again=()=>{
        if(mine!==turn)return;
        window.clearTimeout(retry);
        if(++tries>8){stop();return;}
        isPlaying=false;isLoading=true;publish();
        retry=window.setTimeout(()=>void start(),Math.min(800*tries,5000));
      };
      element.addEventListener("playing",()=>{if(mine!==turn)return;window.clearTimeout(retry);tries=0;isPlaying=true;isLoading=false;publish();});
      element.addEventListener("waiting",()=>{if(mine!==turn)return;isLoading=true;publish();window.clearTimeout(retry);retry=window.setTimeout(again,12_000);});
      element.addEventListener("ended",again);
      element.addEventListener("error",again);
      retry=window.setTimeout(again,15_000);
      if(/\.m3u8(?:$|\?)/i.test(channel.url)){
        const {default:Hls}=await import("hls.js");
        if(mine!==turn)return;
        if(Hls.isSupported()){
          const player=new Hls({maxBufferLength:30,maxMaxBufferLength:60});hls=player;
          player.on(Hls.Events.ERROR,(_event,problem)=>{if(problem.fatal)again();});
          player.loadSource(channel.url);player.attachMedia(element);
        }else element.src=channel.url;
      }else element.src=channel.url;
      element.play().catch(error=>{if(mine===turn&&(error as Error)?.name==="NotAllowedError")stop();});
    };
    const move=(step:number)=>{
      if(channels.length<2)return;
      const on=isPlaying||isLoading;
      activeIdx=(activeIdx+step+channels.length)%channels.length;tries=0;
      if(on)void start();else publish();
    };
    const toggle=()=>{if(isPlaying||isLoading)stop();else{tries=0;void start();}};
    const previous=()=>move(-1),next=()=>move(1);
    const change=(event:Event)=>{
      const value=Number((event as CustomEvent).detail?.volume);
      if(!(value>=0&&value<=1))return;
      volume=value;isMuted=value===0;
      if(media){media.volume=value;media.muted=isMuted;}
      publish();
    };
    const listeners:[string,(event:Event)=>void][]=[["player:toggle",toggle],["player:prev",previous],["player:next",next],["player:volume",change]];
    for(const [name,run] of listeners)window.addEventListener(name,run);
    // Channels edited while it plays: carries on with the same one.
    if(last?.isPlaying&&last.activeChannel?.id===channels[activeIdx]?.id)void start();else publish();
    return()=>{for(const [name,run] of listeners)window.removeEventListener(name,run);release();};
  },[channels,station]);
  useEffect(()=>()=>{last=null;},[]);
  return null;
}
