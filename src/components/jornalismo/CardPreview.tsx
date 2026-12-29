import { useEffect, useRef, useState } from "react";
import { FORMATS, renderCard, type CardBrand, type CardFormat, type CardNews } from "@/lib/newsCards";

/** The card exactly as it is downloaded, only smaller. */
export default function CardPreview({ news, brand, format, className = "" }: { news: CardNews; brand: CardBrand; format: CardFormat; className?: string }) {
  const box = useRef<HTMLDivElement>(null), [failed, setFailed] = useState(false), key = JSON.stringify([news, brand, format]);
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => { void renderCard(news, brand, format).then(element => {
      if (!live) return; setFailed(false);
      element.style.cssText = "width:100%;height:100%;display:block"; element.setAttribute("role", "img"); element.setAttribute("aria-label", `Arte ${FORMATS[format].name}: ${news.titulo}`);
      box.current?.replaceChildren(element);
    }, error => { console.warn("[Artes]", error); if (live) setFailed(true); }); }, 120);
    return () => { live = false; window.clearTimeout(timer); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className={"relative overflow-hidden rounded-xl bg-[#dbe4f1] " + className} style={{ aspectRatio: `${FORMATS[format].width} / ${FORMATS[format].height}` }}><div ref={box} className="absolute inset-0"/><span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-xl shadow-[inset_0_0_0_1px_#d5deeb]"/>{failed && <p role="alert" className="absolute inset-0 grid place-items-center p-4 text-center text-[13px] text-[#b42318]">Não foi possível montar esta arte.</p>}</div>;
}
