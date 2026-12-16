import {useLayoutEffect,type RefObject} from "react";
export function useR04TransportAlignment(root:RefObject<HTMLDivElement>, enabled:boolean){
 useLayoutEffect(()=>{const el=root.current;if(!el||!enabled)return;const play=el.querySelector<HTMLElement>(".ott-watch-footer .ott-play"),chrome=el.querySelector<HTMLElement>(".ott-watch-chrome");if(!play||!chrome)return;
 let frame=0;const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const a=play.getBoundingClientRect(),b=chrome.getBoundingClientRect();if(a.width&&b.width)chrome.style.setProperty("--r04-play-center",`${(a.left+a.width/2-b.left)/b.width*100}%`);});};
 const ro=new ResizeObserver(update);ro.observe(play);ro.observe(chrome);if(play.parentElement)ro.observe(play.parentElement);if(play.parentElement?.parentElement)ro.observe(play.parentElement.parentElement);window.addEventListener("resize",update);update();return()=>{cancelAnimationFrame(frame);ro.disconnect();window.removeEventListener("resize",update);chrome.style.removeProperty("--r04-play-center");};},[root,enabled]);
}
