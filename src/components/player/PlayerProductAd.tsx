import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Image as ImageIcon } from "lucide-react";
import { load, sendAdEvent, type Campaign } from "./tv/OttCommercialHomeBanner";

const stationDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });
const trackPart = (value?: string) => (value || "").normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");

export function selectProductAd(campaigns: Campaign[], day: string, programId?: string, song?: string, artist?: string) {
  const title = trackPart(song);
  const performer = trackPart(artist);
  if (!title || !performer) return undefined;
  return campaigns
    .filter(campaign => campaign.start_date <= day && day <= campaign.end_date &&
      (!campaign.program_ids?.length || campaign.program_ids.includes(programId || "")))
    .flatMap(campaign => campaign.media)
    .find(media => media.placement === "product" && /^https?:\/\//i.test(media.link) &&
      trackPart(media.song) === title && trackPart(media.artist) === performer);
}

export default function PlayerProductAd({ stationId, listenerId, programId, song, artist, tv = false }: {
  stationId?: string | null;
  listenerId?: string;
  programId?: string;
  song?: string;
  artist?: string;
  tv?: boolean;
}) {
  const [snapshot, setSnapshot] = useState<{ stationId: string; campaigns: Campaign[]; day: string }>();
  useEffect(() => {
    if (!stationId) return;
    let active = true;
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const campaigns = await load(stationId);
        if (active) setSnapshot({ stationId, campaigns, day: stationDay.format(new Date()) });
      } catch {
        if (active) setSnapshot(undefined);
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [stationId]);

  const media = snapshot && snapshot.stationId === stationId &&
    selectProductAd(snapshot.campaigns, snapshot.day, programId, song, artist);
  const element=useRef<HTMLElement>(null);
  const campaign=media ? media.localCampaignId : undefined;
  useEffect(()=>{
    if(!element.current||!stationId||!listenerId||!campaign||typeof IntersectionObserver==="undefined")return;
    const observer=new IntersectionObserver(entries=>{
      if(!document.hidden&&entries.some(entry=>entry.intersectionRatio>=.5))
        void sendAdEvent(stationId,listenerId,campaign,"impression",Math.floor(Date.now()/300000),"product");
    },{threshold:.5});
    observer.observe(element.current);
    return()=>observer.disconnect();
  },[stationId,listenerId,campaign]);
  if (!media) return null;
  const linkMode = media.productType === "link";
  const label = linkMode ? media.linkLine2 : media.productName;
  return (
    <aside ref={element} aria-label="Publicidade vinculada à música" className="absolute bottom-28 right-4 z-30 flex max-w-xs items-center gap-3 rounded-xl bg-slate-950/90 p-3 text-white">
      {!linkMode && (media.url ? <img src={media.url} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" onError={e=>{e.currentTarget.style.visibility="hidden";}}/> : <span className="h-16 w-16 shrink-0 grid place-items-center rounded-lg bg-white/10" aria-hidden="true"><ImageIcon size={20}/></span>)}
      <div>
        {linkMode && <p className="text-xs">{media.linkLine1 || "Acesse"}</p>}
        <p className="text-sm font-bold">{label}</p>
        <p className="text-xs">{linkMode ? media.linkDescription : media.productDescription}</p>
        {!linkMode && <p className="text-sm font-semibold">{media.productPrice}</p>}
        {!tv && <a href={media.link} target="_blank" rel="noopener noreferrer" className="text-sm text-sky-300 underline" onClick={()=>{
          if(stationId&&listenerId&&campaign)void sendAdEvent(stationId,listenerId,campaign,"click",Math.floor(Date.now()/300000),"product");
        }}>{linkMode ? "Abrir link" : media.buttonLabel || "Comprar"}</a>}
      </div>
      {tv && <QRCodeSVG value={media.link} size={72} marginSize={2} title={label} />}
    </aside>
  );
}
