import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { CARD_FONTS, defaultBrand, PLATES, type CardBrand } from "@/lib/newsCards";
import { saveConfig } from "@/lib/autoPauta";
import { field, pill } from "./ui";

/** Logo, colours and font of the cards. Empty = taken from the logo of the station. */
export default function CardBrandEditor({ brand, onChange }: { brand: CardBrand; onChange: (brand: CardBrand) => void }) {
  const [busy, setBusy] = useState(false), file = useRef<HTMLInputElement>(null), timer = useRef(0), own = !CARD_FONTS.includes(brand.font);
  const [other, setOther] = useState(own);
  const change = (patch: Partial<CardBrand>) => {
    const next = { ...brand, ...patch }; onChange(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void saveConfig({ brand: next }).catch(() => toast.error("Não foi possível guardar a marca. Tente de novo.")), 500);
  };
  const upload = async (image?: File) => {
    if (!image) return; setBusy(true);
    try {
      const bucket = supabase.storage.from("empresa-assets"), path = `artes/logo-${crypto.randomUUID()}`, { error } = await bucket.upload(path, image, { contentType: image.type });
      const logo = bucket.getPublicUrl(path).data.publicUrl; if (error || !logo) throw error ?? new Error("logo");
      change({ logo });
    } catch { toast.error("Esta logo não abriu. Use PNG, JPG ou WebP."); } finally { setBusy(false); }
  };
  const reset = async () => { setBusy(true); try { const base = await defaultBrand(); window.clearTimeout(timer.current); const kept = { model: brand.model, plate: brand.plate, plateColor: brand.plateColor }, next = { ...base, ...kept }; onChange(next); setOther(false); await saveConfig({ brand: kept }); } catch { toast.error("Não foi possível voltar agora."); } finally { setBusy(false); } };
  const color = (name: string, key: "primary" | "highlight" | "detail" | "plateColor") => <label className="flex items-center gap-2.5 rounded-xl bg-[#f3f6fb] px-3 py-2 !text-[13px] !font-semibold !normal-case !tracking-normal text-[#0a2540]"><input type="color" value={brand[key]} onChange={event => change({ [key]: event.target.value })} className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0"/><span className="min-w-0 whitespace-nowrap">{name}<span className="block text-[12px] font-medium uppercase text-[#4a5b73]">{brand[key]}</span></span></label>;
  return <div className="space-y-3">
    <div className="grid grid-cols-[repeat(auto-fit,minmax(158px,1fr))] gap-2">{color("Cor principal", "primary")}{color("Destaque", "highlight")}{color("Detalhe", "detail")}</div>
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Fonte do título" value={other ? "outra" : brand.font} onChange={event => { if (event.target.value === "outra") setOther(true); else { setOther(false); change({ font: event.target.value }); } }} className={field + "h-10 w-auto min-w-[190px]"}>
        {CARD_FONTS.map(font => <option key={font} value={font}>{font}</option>)}<option value="outra">Outra, instalada no Windows</option>
      </select>
      {other && <input aria-label="Nome da fonte instalada" defaultValue={own ? brand.font : ""} placeholder="Nome da fonte" onChange={event => { if (event.target.value.trim().length > 1) change({ font: event.target.value.trim() }); }} className={field + "h-10 w-auto min-w-[180px] flex-1"}/>}
      <button type="button" disabled={busy} onClick={() => file.current?.click()} className={pill + "bg-[#eaf0fa] text-[#0a2540] hover:bg-[#dbe6f7]"}>{busy ? <Loader2 size={15} className="animate-spin"/> : <Upload size={15}/>}{brand.logo ? "Trocar a logo" : "Usar outra logo"}</button>
      <button type="button" disabled={busy} onClick={() => void reset()} className={pill + "text-[#0055ff] hover:bg-[#e5eeff]"}>Voltar às cores da rádio</button>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-label="Logo das artes" onChange={event => { void upload(event.target.files?.[0]); event.target.value = ""; }}/>
    </div>
    <div className="flex flex-wrap items-center gap-2"><span className="mr-1 text-[13px] font-semibold text-[#0a2540]">Fundo da logo</span>
      <div role="radiogroup" aria-label="Fundo da logo" className="flex flex-wrap gap-1.5">{PLATES.map(({ key, name }) => <button key={key} type="button" role="radio" aria-checked={brand.plate === key} onClick={() => change({ plate: key })} className={pill + (brand.plate === key ? "bg-[#e5eeff] text-[#0047d4] ring-2 ring-[#0055ff]" : "bg-[#f3f6fb] text-[#0a2540] hover:bg-[#eaf0fa]")}>
        <span aria-hidden="true" className={"h-4 w-4 border-2 border-current " + (key === "circulo" ? "rounded-full" : key === "quadrado" ? "rounded-[5px]" : "rounded-[5px] border-dashed opacity-50")}/>{name}</button>)}</div>
      {brand.plate !== "nenhum" && color("Cor do fundo", "plateColor")}</div>
    {other && <p className="text-[12px] text-[#4a5b73]">A fonte precisa estar instalada no computador que faz a arte. Onde ela não existir, sai Montserrat.</p>}
  </div>;
}
