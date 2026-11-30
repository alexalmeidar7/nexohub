import { useEffect, useState } from "react";
export interface SealBackgroundConfig { programSealBackground?: "black" | "solid" | "gradient"; programSealColorA?: string; programSealColorB?: string; programSealAngle?: number; }
const validColor = (value: string | undefined, fallback: string) => /^#[0-9a-f]{6}$/i.test(value || "") ? value! : fallback;
export function sealBackground(c: SealBackgroundConfig): string {
  const a = validColor(c.programSealColorA, "#000000");
  const b = validColor(c.programSealColorB, "#333333");
  const angle = Number.isFinite(c.programSealAngle) ? Math.max(0, Math.min(360, c.programSealAngle!)) : 135;
  return c.programSealBackground === "gradient" ? `linear-gradient(${angle}deg, ${a}, ${b})` : c.programSealBackground === "solid" ? a : "#000000";
}
function ColorControl({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const color = validColor(value, "#000000");
  const [draft, setDraft] = useState(color);
  useEffect(() => setDraft(color), [color]);
  const channels = [1,3,5].map(i => parseInt(color.slice(i,i+2),16));
  return <div className="space-y-1"><label className="text-xs font-semibold">{label}</label><div className="flex flex-wrap gap-2 items-center">
    <input aria-label={label + " seletor"} type="color" value={color} onChange={e => onChange(e.target.value)} />
    <input aria-label={label + " HEX"} className="w-24 rounded border px-2 py-1 text-xs" value={draft} maxLength={7} onChange={e => {setDraft(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value);}} onBlur={() => setDraft(color)} />
    {channels.map((v,i) => <label key={i} className="text-xs">{["R","G","B"][i]} <input className="w-14 rounded border px-1 py-1" type="number" min={0} max={255} value={v} onChange={e => {const next = [...channels]; next[i] = Math.max(0, Math.min(255, Math.round(Number(e.target.value) || 0))); onChange("#" + next.map(n => n.toString(16).padStart(2,"0")).join(""));}} /></label>)}
  </div></div>;
}
export function SealBackgroundPicker({ config, onChange }: {config: SealBackgroundConfig; onChange: (patch: Partial<SealBackgroundConfig>) => void}) {
  const mode = config.programSealBackground ?? "black";
  return <div className="space-y-3 border-t pt-3"><label className="text-[10px] font-bold uppercase">Fundo do selo</label>
    <div className="flex gap-2">{(["black","solid","gradient"] as const).map(m => <button type="button" key={m} aria-pressed={mode === m} className={`flex-1 rounded-lg border px-2 py-2 text-xs font-semibold ${mode === m ? "bg-[var(--layout-accent-color)] text-white" : ""}`} onClick={() => onChange({programSealBackground:m})}>{m === "black" ? "Preto" : m === "solid" ? "Cor estática" : "Degradê"}</button>)}</div>
    {mode !== "black" && <ColorControl label={mode === "solid" ? "Cor do fundo" : "Cor 1"} value={config.programSealColorA ?? "#000000"} onChange={v => onChange({programSealColorA:v})}/>}
    {mode === "gradient" && <><ColorControl label="Cor 2" value={config.programSealColorB ?? "#333333"} onChange={v => onChange({programSealColorB:v})}/><label className="block text-xs">Ângulo: {config.programSealAngle ?? 135}°<input className="block w-full" type="range" min={0} max={360} value={config.programSealAngle ?? 135} onChange={e => onChange({programSealAngle:Number(e.target.value)})}/></label></>}
    <div className="h-8 rounded-lg border" style={{background:sealBackground(config)}}/>
  </div>;
}
