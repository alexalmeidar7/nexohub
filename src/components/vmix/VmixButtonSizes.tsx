import { useEffect, useState } from "react";

export type ButtonSizes = { icon: number; text: number };
const KEY = "housemix_vmix_button_sizes", MIN = 70, MAX = 130;
const clean = (value: unknown) => { const number = Math.round(Number(value) / 5) * 5; return Number.isFinite(number) && number ? Math.min(MAX, Math.max(MIN, number)) : 100; };
/** Icon and text of every button, in percent. Kept in this computer. */
export function useButtonSizes(): [ButtonSizes, (next: ButtonSizes) => void] {
  const [sizes, setSizes] = useState<ButtonSizes>(() => { try { const saved = JSON.parse(localStorage.getItem(KEY) || "{}"); return { icon: clean(saved.icon), text: clean(saved.text) }; } catch { return { icon: 100, text: 100 }; } });
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(sizes)); } catch { /* kept only while the window is open */ } }, [sizes]);
  return [sizes, next => setSizes({ icon: clean(next.icon), text: clean(next.text) })];
}
export default function VmixButtonSizes({ sizes, onChange }: { sizes: ButtonSizes; onChange: (next: ButtonSizes) => void }) {
  const line = (key: keyof ButtonSizes, name: string) => <div className="vb-size">
    <span>{name}</span>
    <button type="button" aria-label={`Diminuir ${name.toLowerCase()}`} disabled={sizes[key] <= MIN} onClick={() => onChange({ ...sizes, [key]: sizes[key] - 10 })}>−</button>
    <input type="range" aria-label={`Tamanho do ${name.toLowerCase()}`} min={MIN} max={MAX} step={5} value={sizes[key]} onChange={event => onChange({ ...sizes, [key]: Number(event.target.value) })}/>
    <button type="button" aria-label={`Aumentar ${name.toLowerCase()}`} disabled={sizes[key] >= MAX} onClick={() => onChange({ ...sizes, [key]: sizes[key] + 10 })}>+</button>
    <strong>{sizes[key]}%</strong>
  </div>;
  return <div className="vb-sizes"><p>Tamanho nos botões</p>{line("icon", "Ícone")}{line("text", "Texto")}
    <button type="button" className="vb-size-reset" disabled={sizes.icon === 100 && sizes.text === 100} onClick={() => onChange({ icon: 100, text: 100 })}>Voltar ao padrão</button></div>;
}
