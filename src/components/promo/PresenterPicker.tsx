import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { swapProblem } from "@/lib/presenterSwap";
import type { LocalLocutorRequest } from "@/lib/localLocutor";
import LocalLocutorArt from "./LocalLocutorArt";
import "./presenter-picker.css";

export type PickerPerson = { id: string; nome: string; foto?: string; hours?: string };
const initials = (name: string) => { const parts = name.trim().split(/\s+/).filter(Boolean); return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2)).toUpperCase(); };
/** "Quem está no estúdio?": opens from the photo of the presenter. The change is only of this edition of the programme. */
export default function PresenterPicker({ request, program, people, usual, current, accent, ink, onChange, onClose }: {
  request: LocalLocutorRequest; program: string; people: PickerPerson[]; usual: string[]; current: string[]; accent: string; ink: string; onChange: (ids: string[]) => Promise<void>; onClose: () => void;
}) {
  // A programme of two (or more) people is chosen by ticking; the others, by touching who came.
  const several = usual.length > 1, [chosen, setChosen] = useState(current), [busy, setBusy] = useState(false), [error, setError] = useState(""), box = useRef<HTMLDivElement>(null);
  useEffect(() => { const before = document.activeElement as HTMLElement | null; box.current?.querySelector<HTMLElement>("[aria-pressed=true], .pp-card")?.focus(); return () => before?.focus?.(); }, []);
  const same = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id)), name = (ids: string[]) => ids.map(id => people.find(person => person.id === id)?.nome.split(" ")[0] ?? "").filter(Boolean).join(" e ");
  const save = async (ids: string[]) => { setBusy(true); setError(""); try { await onChange(ids); onClose(); } catch (reason) { setError(swapProblem(reason)); setBusy(false); } };
  return createPortal(<div className="pp-back" onClick={event => { if (event.target === event.currentTarget && !busy) onClose(); }} onKeyDown={event => { if (event.key === "Escape" && !busy) { event.stopPropagation(); onClose(); } }}>
    <div ref={box} role="dialog" aria-modal="true" aria-labelledby="pp-title" className="pp-box" style={{ "--pp-accent": accent, "--pp-ink": ink } as React.CSSProperties}>
      <header><div><h2 id="pp-title">Quem está no estúdio?</h2><p>A troca vale só para o {program} de agora. Depois a grade volta sozinha.</p></div><button type="button" className="pp-close" aria-label="Fechar" disabled={busy} onClick={onClose}><X size={20}/></button></header>
      <div className="pp-list">{people.map(person => { const on = chosen.includes(person.id); return <button key={person.id} type="button" className="pp-card" aria-pressed={on} disabled={busy} onClick={() => setChosen(old => !several ? [person.id] : on ? old.length > 1 ? old.filter(id => id !== person.id) : old : [...old, person.id].slice(-6))}>
        <span className="pp-photo">{person.foto ? <LocalLocutorArt request={request} src={person.foto} alt="" className="h-full w-full object-cover object-top"/> : initials(person.nome)}</span><strong>{person.nome}</strong><small>{usual.includes(person.id) ? "Neste horário" : person.hours || "Sem horário fixo"}</small></button>; })}</div>
      {error && <p role="alert">{error}</p>}
      <footer>{!same(current, usual) ? <button type="button" className="pp-undo" disabled={busy} onClick={() => void save([])}>Voltar ao locutor da grade</button> : <span>{several ? "Marque todos que estão no ar." : "Nome, foto e pontos passam para quem está no ar."}</span>}
        <button type="button" className="pp-save" disabled={busy} onClick={() => same(chosen, current) ? onClose() : void save(chosen)}>{busy ? <Loader2 size={18} className="animate-spin"/> : null}{same(chosen, current) ? `Continuar com ${name(chosen)}` : `Trocar para ${name(chosen)}`}</button></footer>
    </div></div>, document.body);
}
