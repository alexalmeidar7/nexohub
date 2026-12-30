import { useEffect, useRef, useState } from "react";
import { masterLevels, meterPlace, moveLine, restLine } from "@/lib/masterMeter";
import "./master-meter.css";

const MARKS = [0, -5, -10, -20, -30, -40, -60];
/** Master of the vMix beside the preview. The bars are moved straight on the screen, without redrawing the page. */
export default function MasterMeter({ readXml }: { readXml: () => Promise<string> }) {
  const root = useRef<HTMLDivElement>(null), target = useRef<[number, number] | null>(null), read = useRef(readXml), [live, setLive] = useState(false);
  read.current = readXml;
  useEffect(() => {
    let stopped = false, timer = 0;
    const poll = async () => {
      const began = performance.now();
      if (document.visibilityState === "visible") { const levels = await read.current().then(masterLevels, () => null); if (stopped) return; target.current = levels; setLive(Boolean(levels)); }
      // Close by, some eight times a second; far away, at the pace of the connection.
      timer = window.setTimeout(poll, target.current ? Math.min(1500, Math.max(120, (performance.now() - began) * 1.5)) : 2000);
    };
    void poll(); return () => { stopped = true; window.clearTimeout(timer); };
  }, []);
  useEffect(() => {
    let frame = 0, before = performance.now(), lines = [restLine(), restLine()];
    const bars = [...root.current!.querySelectorAll<HTMLElement>("[data-bar]")], peaks = [...root.current!.querySelectorAll<HTMLElement>("[data-peak]")];
    const draw = (now: number) => {
      const elapsed = Math.min(.25, (now - before) / 1000); before = now;
      lines = lines.map((line, i) => moveLine(line, target.current?.[i] ?? -60, now, elapsed));
      lines.forEach((line, i) => { bars[i].style.clipPath = `inset(${(meterPlace(line.shown) * 100).toFixed(2)}% 0 0 0)`; peaks[i].style.top = `${(meterPlace(line.peak) * 100).toFixed(2)}%`; peaks[i].style.opacity = line.peak > -58 ? "1" : "0"; });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw); return () => cancelAnimationFrame(frame);
  }, []);
  return <div ref={root} className="vb-master" role="img" aria-label={live ? "Nível do áudio master do vMix" : "Sem leitura do áudio master"} title={live ? "Áudio master do vMix" : "Sem leitura do áudio master do vMix"} data-live={live || undefined}>
    <span className="vb-master-name">Master</span>
    <div className="vb-master-body">{["L", "R"].map(side => <div key={side} className="vb-master-line"><div className="vb-master-bar"><i data-bar/><b data-peak/></div><span>{side}</span></div>)}
      <div className="vb-master-scale">{MARKS.map(mark => <span key={mark} style={{ top: `${meterPlace(mark) * 100}%` }}>{mark}</span>)}</div></div>
  </div>;
}
