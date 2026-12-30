import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Mic, Trophy } from "lucide-react";
import { portraitFrame, readPerson, type Frame } from "@/lib/portraitFrame";
import { Swap } from "./Swap";
import { playScore, type SoundPlace } from "@/lib/scoreSound";
import { flushVmixInteractions, readPendingVmixInteractions, readVmixScores, VMIX_POINTS_EVENT, type VmixAuditRow } from "@/lib/vmixInteractionAudit";

export type StagePresenter = { nome: string; foto?: string | null };
/** Each presenter stays this long when the programme has more than one. */
export const PRESENTER_MS = 4000;

/** width / height of the place of the photo, the same of .vb-stage. */
const STAGE_RATIO = 220 / 252;
function Portrait({ src, onError }: { src: string; onError: () => void }) {
  const [frame, setFrame] = useState<Frame | null>(null);
  useEffect(() => { let live = true; void readPerson(src).then(found => { if (live) setFrame(found ? portraitFrame(found.person, found.image, STAGE_RATIO, found.cutOut) : { left: 0, top: 0, width: 100 }); }); return () => { live = false; }; }, [src]);
  return <img src={src} alt="" onError={onError} style={frame ? { left: `${frame.left}%`, top: `${frame.top}%`, width: `${frame.width}%` } : { visibility: "hidden" }}/>;
}

/** The presenter on air rises from the bottom edge and leaves by it; with more than one, they take turns. */
export function PresenterStage({ presenters, onShow }: { presenters: StagePresenter[]; onShow: (name: string) => void }) {
  const key = presenters.map(person => person.nome + "|" + (person.foto ?? "")).join("\n");
  const [turn, setTurn] = useState(0);
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    setTurn(0);
    if (presenters.length < 2) return;
    const timer = window.setInterval(() => setTurn(value => value + 1), PRESENTER_MS);
    return () => window.clearInterval(timer);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const person = presenters.length ? presenters[turn % presenters.length] : null, name = person?.nome || "";
  useEffect(() => { onShow(name); }, [name, onShow]);
  const photo = person?.foto && !broken.has(person.foto) ? person.foto : "";
  return <Swap id={name + "|" + photo} className="vb-stage" ms={560}><div className="vb-person" title={name || "Locutor"}>{photo ? <Portrait src={photo} onError={() => setBroken(old => new Set(old).add(photo))}/> : <span className="vb-mic"><Mic size={44}/></span>}</div></Swap>;
}

const now = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`; };
const sameMonth = (row: { created_at: string }, month: string) => { const date = new Date(row.created_at); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}` === month; };
const people = (row: Pick<VmixAuditRow, "locutores" | "locutor_nome">) => row.locutores?.length ? row.locutores : row.locutor_nome ? [row.locutor_nome] : [];

/** Points of the month of the presenter being shown. A pressed button sends its points flying here. */
export function PresenterScore({ name, userId, sound = "vmix" }: { name: string; userId?: string; sound?: SoundPlace }) {
  const badge = useRef<HTMLDivElement>(null), totals = useRef(new Map<string, number>()), shown = useRef(0), month = useRef(now()), nameRef = useRef(name), frame = useRef(0);
  const [value, setValue] = useState(0);
  const [flying, setFlying] = useState<{ id: string; points: number; path: { x: number; y: number }[] }[]>([]);
  nameRef.current = name;
  const show = (target: number, animate: boolean) => {
    cancelAnimationFrame(frame.current);
    const start = shown.current, began = performance.now();
    if (!animate || start === target) { shown.current = target; setValue(target); return; }
    const step = (time: number) => {
      const part = Math.min(1, (time - began) / 380); shown.current = start + (target - start) * (1 - (1 - part) ** 3); setValue(shown.current);
      if (part < 1) frame.current = requestAnimationFrame(step); else shown.current = target;
    };
    frame.current = requestAnimationFrame(step);
  };
  // Another presenter: the points of the last one leave and the new ones come in.
  const before = useRef("");
  useEffect(() => {
    const had = before.current; before.current = name;
    const target = () => show(totals.current.get(name) ?? 0, false), element = badge.current;
    if (!had || had === name || !element?.animate) { target(); return; }
    const out = element.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-14px)" }], { duration: 220, easing: "ease-in", fill: "forwards" });
    const timer = window.setTimeout(() => { target(); out.cancel(); element.animate([{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.22,1,.36,1)" }); }, 230);
    return () => { window.clearTimeout(timer); out.cancel(); target(); };
  }, [name]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!userId) return;
    let live = true, arrived = new Map<string, number>(), known = "";
    const add = (map: Map<string, number>, key: string, points: number) => map.set(key, (map.get(key) ?? 0) + points);
    const load = async () => {
      await flushVmixInteractions(userId, true).catch(() => {});
      const before = arrived; arrived = new Map();
      const scores = await readVmixScores().catch(() => null);
      if (!live) return;
      if (!scores) { before.forEach((points, key) => add(arrived, key, points)); if (month.current === now() && totals.current.size) return; }
      month.current = scores?.month ?? now();
      const next = new Map<string, number>();
      scores?.rows.filter(row => row.month === month.current).forEach(row => next.set(row.name, row.points));
      // Presses not yet in the database, and the ones that arrived while it was being read.
      readPendingVmixInteractions(userId).filter(row => sameMonth(row, month.current)).forEach(row => people(row).forEach(person => add(next, person, row.points)));
      arrived.forEach((points, key) => { if (scores) add(next, key, points); });
      // Points made in another computer: the ones of who is on the screen make the same sound here.
      const had = totals.current.get(nameRef.current), has = next.get(nameRef.current) ?? 0, more = known === month.current && had !== undefined && has > had + .01;
      known = month.current; totals.current = next; show(has, more); if (more) playScore(sound);
    };
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    const timers = new Set<number>();
    const onPoints = (event: Event) => {
      const row = (event as CustomEvent<VmixAuditRow>).detail;
      void flushVmixInteractions(userId).catch(() => {});
      if (row.user_id !== userId || !row.points || !people(row).length) return;
      const from = document.querySelector(`[data-vmix-button="${CSS.escape(row.button_id)}"]`)?.getBoundingClientRect(), to = badge.current?.getBoundingClientRect();
      const land = () => {
        playScore(sound);
        people(row).forEach(person => { add(totals.current, person, row.points); add(arrived, person, row.points); });
        if (people(row).includes(nameRef.current)) { show(totals.current.get(nameRef.current) ?? 0, true); badge.current?.animate([{ transform: "scale(1)" }, { transform: "scale(1.16)" }, { transform: "scale(1)" }], { duration: 340, easing: "ease-out" }); }
      };
      if (!from?.width || !to?.width || matchMedia("(prefers-reduced-motion: reduce)").matches) { land(); return; }
      const a = { x: from.left + from.width / 2, y: from.top + from.height / 2 }, b = { x: to.left + to.width / 2, y: to.top + to.height / 2 };
      const path = Array.from({ length: 17 }, (_, index) => { const part = index / 16, ease = part < .5 ? 4 * part ** 3 : 1 - (-2 * part + 2) ** 3 / 2; return { x: a.x + (b.x - a.x) * ease, y: a.y + (b.y - a.y) * ease - Math.sin(Math.PI * ease) * 70 }; });
      setFlying(list => [...list, { id: row.id, points: row.points, path }]);
      const id = window.setTimeout(() => { timers.delete(id); setFlying(list => list.filter(item => item.id !== row.id)); land(); }, 800); timers.add(id);
    };
    window.addEventListener(VMIX_POINTS_EVENT, onPoints);
    return () => { live = false; window.clearInterval(timer); timers.forEach(id => window.clearTimeout(id)); cancelAnimationFrame(frame.current); window.removeEventListener(VMIX_POINTS_EVENT, onPoints); };
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!name) return null;
  const text = (points: number) => points.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  return <>
    <div ref={badge} className="vb-score" aria-label={`Pontos do mês: ${text(value)}`} title={`Pontos de ${name} neste mês`}><Trophy size={15}/><b>{Number.isInteger(value) ? text(value) : text(Math.abs(value - Math.round(value)) < .05 ? Math.round(value) : Math.round(value * 10) / 10)}</b></div>
    {createPortal(flying.map(item => <span key={item.id} aria-hidden className="vb-fly" ref={element => {
      if (!element || element.dataset.on) return; element.dataset.on = "1";
      element.animate(item.path.map((point, index) => { const part = index / 16; return { transform: `translate(${point.x}px, ${point.y}px) translate(-50%, -50%) scale(${part < .18 ? .6 + part * 2.8 : 1.1 - (part - .18) * .5})`, opacity: Math.min(1, part * 9, (1 - part) * 9 + .001) }; }), { duration: 820, fill: "forwards" });
    }}>+{text(item.points)}</span>), document.body)}
  </>;
}
