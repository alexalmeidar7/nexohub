import { useEffect, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { mergeUserDashboardItems } from "@/lib/userSettings";
import RealPlayerPreview from "@/components/RealPlayerPreview";
import { resolvePlayerColors } from "@/components/PlayerLayoutCustomizer";
import { toast } from "sonner";

const fields = [
  ["dominantColor","Cor predominante","dominantColor"],
  ["badgeBg","Cor fundo selo","homeBadgeBg"],
  ["badgeText","Cor fonte selo","homeBadgeText"],
  ["buttonBg","Cor fundo botão","loginButtonBg"],
  ["buttonIcon","Cor do ícone do botão","liveControlIcon"],
  ["buttonText","Cor da fonte do botão","loginButtonText"],
] as const;
const normalize = (v:string) => "#"+v.trim().replace(/^#/,"").toUpperCase();
const valid = (v:string) => /^#[0-9a-f]{6}$/i.test(v);
export default function PlayerDominantColorField({ userId }: { userId: string | null }) {
  const [draft,setDraft]=useState<Record<string,string>>({});
  const [initial,setInitial]=useState<Record<string,string>>({});
  const [ready,setReady]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true;setReady(false);setError("");setDraft({});setInitial({});
    if(!userId)return;
    void supabase.from("user_settings").select("dashboard_items").eq("user_id",userId).maybeSingle().then(({data,error})=>{
      if(!active)return;
      if(error){setError("Não foi possível carregar as cores.");return;}
      const raw=(data?.dashboard_items as any)?.player_colors||{};
      const resolved=resolvePlayerColors(raw);
      const next=Object.fromEntries(fields.map(([key,,legacy])=>[key,valid(raw[key])?raw[key].toUpperCase():String(resolved[legacy]).toUpperCase()]));
      setDraft(next);setInitial(next);setReady(true);
    });return()=>{active=false;};
  },[userId,retry]);
  async function save(){
    if(!userId||!ready||saving||fields.some(([key])=>!valid(normalize(draft[key]||""))))return;
    const patch=Object.fromEntries(fields.filter(([key])=>normalize(draft[key])!==initial[key]).map(([key])=>[key,normalize(draft[key])]));
    if(!Object.keys(patch).length)return;
    setSaving(true);try{
      await mergeUserDashboardItems(userId,{player_colors:patch});
      setInitial(prev=>({...prev,...patch}));setDraft(prev=>({...prev,...patch}));
      window.dispatchEvent(new Event("player-colors-updated"));toast.success("Cores do Player salvas.");
    }catch{toast.error("Não foi possível salvar as cores.");}finally{setSaving(false);}
  }
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
    <h3 className="font-bold text-[#002132]">Layout visual do Player</h3>
    {error?<div role="alert">{error} <button type="button" onClick={()=>setRetry(n=>n+1)}>Tentar novamente</button></div>:!ready?<p>Carregando cores…</p>:<>
      <div className="grid gap-3 md:grid-cols-2">{fields.map(([key,label])=><div key={key} className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
        <label htmlFor={"player-color-"+key} className="flex-1 text-[10px] font-bold uppercase text-slate-500">{label}</label>
        <input type="color" aria-label={"Selecionar "+label} value={valid(normalize(draft[key]))?normalize(draft[key]):initial[key]} disabled={saving} onChange={e=>setDraft(p=>({...p,[key]:e.target.value.toUpperCase()}))} className="h-8 w-9 rounded-lg border bg-white p-1"/>
        <input id={"player-color-"+key} value={draft[key]} disabled={saving} maxLength={7} onChange={e=>setDraft(p=>({...p,[key]:e.target.value}))} className="h-8 w-[92px] rounded-lg border bg-white px-2 font-mono text-xs uppercase"/>
      </div>)}</div>
      <RealPlayerPreview userId={userId} colors={Object.fromEntries(fields.map(([key])=>[key,valid(normalize(draft[key]))?normalize(draft[key]):initial[key]]))} />
      <button type="button" disabled={saving||fields.some(([key])=>!valid(normalize(draft[key])))||fields.every(([key])=>normalize(draft[key])===initial[key])} onClick={()=>void save()} className="flex items-center gap-2 rounded-lg bg-[#0055ff] px-4 py-2 text-white disabled:opacity-50">{saving?<Loader2 size={14} className="animate-spin"/>:<Save size={14}/>} Salvar cores</button>
    </>}
  </section>;
}
