import { useEffect, useState } from "react";
import interativa from "../../../../firetv/app/src/interativa/res/drawable-nodpi/nexo_startup_logo.png";
import { getStationLogoFallback } from "@/lib/playerBranding";
import { OTT_BUILD_VERSION } from "./nexoOttBuildVersion";
import "./R30Startup.css";

// NativeActivity.kt and StartupSplash.kt, PR 384. Keep Web release metadata separate.
export const startupStages = [
  "carregando dados da rádio", "preparando áudio", "sincronizando música no ar", "preparando sua experiência",
] as const;

export function R30Startup({slug,logo,stage=0,leaving=false}:{
  slug:string; logo?:string|null; stage?:number; leaving?:boolean;
}) {
  const src = /^positiva(fm)?$/i.test(slug) ? "/logos/nexo-positiva-splash-v17.png"
    : /^interativa(fm)?$/i.test(slug) ? interativa : logo || getStationLogoFallback(slug);
  const [dot,setDot] = useState(0);
  const [previous,setPrevious] = useState(stage);
  useEffect(() => {
    const timer = window.setInterval(() => setDot(i => (i+1)%3),500);
    return () => window.clearInterval(timer);
  },[]);
  useEffect(() => {
    const timer = window.setTimeout(() => setPrevious(stage),500);
    return () => window.clearTimeout(timer);
  },[stage]);
  return <div className="r30-startup" data-nexo-tv-splash="" data-leaving={leaving} role="status">
    <div className="r30-viewport">
      <img src={src || "/images/player-ott-seal-white.png"} alt="Logo da emissora" draggable={false}/>
      <footer>
        <div>Carregando sua experiência <span aria-hidden="true">{[0,1,2].map(i =>
          <i key={i} style={{opacity:i===dot?1:.2}}>.</i>)}</span></div>
        <div className="r30-stage" aria-live="polite">
          {previous!==stage && <span aria-hidden="true" key={"out"+stage}>{startupStages[previous]}</span>}
          <span key={stage}>{startupStages[stage]}</span>
        </div>
        <small>V - {OTT_BUILD_VERSION}</small>
      </footer>
    </div>
  </div>;
}
