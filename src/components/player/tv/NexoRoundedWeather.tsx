import {useId} from "react";
import {isPlayerTvApp} from "@/lib/playerTvApp";
export function NexoRoundedWeather({code,night}:{code:number;night:boolean}) {
  if(!isPlayerTvApp())return <R06WeatherIcon code={code} night={night}/>;
  const clear=code===0, partly=code===1||code===2;
  const thunder=code>=95, snow=(code>=71&&code<=77)||code===85||code===86;
  const rain=(code>=51&&code<=67)||(code>=80&&code<=82);
  const fog=code===45||code===48;
  return <svg className="nexo-rounded-weather" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="3.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {(clear||partly)&&<g transform={partly?'translate(-5 -6) scale(.77)':undefined}>
      {night?<path className="nexo-wx5-moon" d="M29 7a17 17 0 1 0 12 24A16 16 0 0 1 29 7Z"/>:<g className="nexo-wx5-sun"><circle cx="24" cy="24" r="9"/>{[0,45,90,135,180,225,270,315].map(n=><path key={n} d="M24 4v5" transform={`rotate(${n} 24 24)`}/>)}</g>}
    </g>}
    {!clear&&<g className="nexo-wx5-cloud"><path d="M12 34a8 8 0 0 1-1-16 12 12 0 0 1 23-1 9 9 0 0 1 1 17Z"/></g>}
    {rain&&<g className="nexo-wx5-rain"><path d="m15 39-2 4m12-4-2 4m12-4-2 4"/></g>}
    {snow&&<g className="nexo-wx5-snow"><path d="M15 37v8m-4-4h8m14-4v8m-4-4h8"/></g>}
    {thunder&&<path className="nexo-wx5-flash" d="m25 27-8 10h8l-3 8 12-14h-9Z" fill="currentColor" stroke="none"/>}
    {fog&&<g className="nexo-wx5-fog"><path d="M9 39h30M15 44h18"/></g>}
  </svg>;
}

/** R06: monochrome solid icons with separated layers, no intersecting outlines. */
export function R06WeatherIcon({code,night=false,large=false}:{code:number;night?:boolean;large?:boolean}){
 const id=useId().replace(/:/g,"");const shade=`url(#${id}-shade)`,light=`url(#${id}-light)`;
 const clear=code===0,part=code===1||code===2,storm=code>=95,snow=(code>=71&&code<=77)||code===85||code===86,rain=(code>=51&&code<=67)||(code>=80&&code<=82),fog=code===45||code===48;
 const cloud="M15 43C8 43 5 39 5 33C5 27 10 22 17 22C19 13 25 9 33 9C43 9 49 16 50 24C58 24 61 29 61 34C61 40 57 43 50 43Z";
 return <svg className={`r06-weather-icon${large?" r06-weather-large":""}`} viewBox="0 0 64 64" aria-hidden="true" fill="none">
  <defs><linearGradient id={id+"-shade"} x1="0" y1="0" x2=".7" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="#fff"/><stop offset=".48" stopColor="#dedade"/><stop offset="1" stopColor="#887f86"/></linearGradient><linearGradient id={id+"-light"} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#c8c3c5"/></linearGradient></defs>
  {(clear||part)&&<g transform={part?"translate(-1 -3) scale(.73)":""}>{night?<g><path d="M35 6C18 4 7 17 8 32C9 48 23 58 38 54C46 52 51 47 54 39C34 45 19 25 35 6Z" fill={light}/><g className="r06-weather-stars" fill="#fff"><path d="M46 8l2 5 5 2-5 2-2 5-2-5-5-2 5-2Z"/><path d="M56 24l1.5 3.5L61 29l-3.5 1.5L56 34l-1.5-3.5L51 29l3.5-1.5Z"/></g></g>:<g className="r06-weather-sun" stroke="#f2eff0" strokeWidth="4" strokeLinecap="round"><circle cx="32" cy="32" r="14" fill={light} stroke="none"/>{[0,45,90,135,180,225,270,315].map(a=><path key={a} d="M32 5v6" transform={`rotate(${a} 32 32)`}/>)}</g>}</g>}
  {!clear&&<g className="r06-weather-cloud">{!part&&!rain&&!snow&&!storm&&!fog&&<path d={cloud} transform="translate(14 -4) scale(.74)" fill="#a9a3a8"/>}<path d={cloud} transform={part?"translate(1 14) scale(.94)":rain||snow||storm?"translate(2 2) scale(.94)":"translate(1 10) scale(.94)"} fill={shade}/></g>}
  {(rain||storm)&&<g className="r06-weather-drops" stroke="#eee9eb" strokeWidth="4" strokeLinecap="round"><path d="M19 48l-4 8M32 48l-4 8M45 48l-4 8"/></g>}
  {snow&&<g className="r06-weather-drops" fill="#f5f4f4"><circle cx="19" cy="51" r="2.6"/><circle cx="32" cy="56" r="2.6"/><circle cx="45" cy="51" r="2.6"/></g>}
  {storm&&<path className="r06-weather-stars" d="M34 36L24 49h9l-4 12 15-17h-10l5-8Z" fill="#fff"/>}
  {fog&&<g className="r06-weather-cloud" stroke="#d8d3d6" strokeWidth="3" strokeLinecap="round"><path d="M13 51h38M20 58h24"/></g>}
 </svg>;
}
