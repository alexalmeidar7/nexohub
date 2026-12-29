import {LOCAL_LOCUTOR} from "@/lib/localSupabase";
import { useLocalCommercial, type LocalProgramsRequest } from "@/hooks/useLocalCommercial";
import LocutorPreview from "./promo/LocutorPreview";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { GradientPicker } from "@/components/ui/GradientPicker";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { toast } from "sonner";
import { Palette, Image as ImageIcon, Layers, ExternalLink, Save, Monitor, Type, Square, Sparkles } from "lucide-react";

type BgType = "cor" | "imagem" | "degrade";
type CardStyle = "rounded" | "sharp" | "pill";

export interface TelaPromoConfig {
  bg_type: BgType;
  bg_color: string;
  bg_image_url: string;
  bg_opacity: number;
  gradient_color_a: string;
  gradient_color_b: string;
  gradient_angle: number;
  btn_color_a: string;
  btn_color_b: string;
  btn_text_color: string;
  card_style: CardStyle;
  card_border_color: string;
  header_text_color: string;
  show_audience?: boolean;
}

export const defaultTelaPromoConfig: TelaPromoConfig = {
  bg_type: "cor",
  bg_color: "#000000",
  bg_image_url: "",
  bg_opacity: 50,
  gradient_color_a: "#1a1a2e",
  gradient_color_b: "#16213e",
  gradient_angle: 135,
  btn_color_a: "#1a1a1a",
  btn_color_b: "#dc2626",
  btn_text_color: "#ffffff",
  card_style: "rounded",
  card_border_color: "#ffffff",
  header_text_color: "#ffffff",
  show_audience: true,
};

export function buildTelaPromoBgStyle(config: TelaPromoConfig): React.CSSProperties {
  const gradientFallback = { background: `linear-gradient(${config.gradient_angle}deg, ${config.gradient_color_a}, ${config.gradient_color_b})` };
  switch (config.bg_type) {
    case "cor":
      return { backgroundColor: config.bg_color };
    case "imagem":
      return config.bg_image_url
        ? { backgroundImage: `url(${config.bg_image_url})`, backgroundSize: "cover", backgroundPosition: "center" }
        : gradientFallback;
    case "degrade":
      return gradientFallback;
    default:
      return gradientFallback;
  }
}

const PRESETS: { name: string; config: Partial<TelaPromoConfig> }[] = [
  { name: "🔴 Vermelho Clássico", config: { bg_type: "degrade", gradient_color_a: "#1a1a2e", gradient_color_b: "#16213e", gradient_angle: 135, btn_color_a: "#1a1a1a", btn_color_b: "#dc2626", btn_text_color: "#ffffff", card_border_color: "#ffffff", header_text_color: "#ffffff", card_style: "rounded" } },
  { name: "🔵 Azul Moderno", config: { bg_type: "degrade", gradient_color_a: "#0f172a", gradient_color_b: "#1e3a5f", gradient_angle: 160, btn_color_a: "#1e40af", btn_color_b: "#3b82f6", btn_text_color: "#ffffff", card_border_color: "#93c5fd", header_text_color: "#e0f2fe", card_style: "rounded" } },
  { name: "🟢 Verde Neon", config: { bg_type: "degrade", gradient_color_a: "#022c22", gradient_color_b: "#064e3b", gradient_angle: 145, btn_color_a: "#065f46", btn_color_b: "#10b981", btn_text_color: "#ffffff", card_border_color: "#34d399", header_text_color: "#d1fae5", card_style: "pill" } },
  { name: "🟡 Dourado Premium", config: { bg_type: "degrade", gradient_color_a: "#1c1917", gradient_color_b: "#292524", gradient_angle: 135, btn_color_a: "#92400e", btn_color_b: "#f59e0b", btn_text_color: "#1c1917", card_border_color: "#fbbf24", header_text_color: "#fef3c7", card_style: "rounded" } },
  { name: "🟣 Roxo Vibrante", config: { bg_type: "degrade", gradient_color_a: "#1e1b4b", gradient_color_b: "#312e81", gradient_angle: 150, btn_color_a: "#5b21b6", btn_color_b: "#a78bfa", btn_text_color: "#ffffff", card_border_color: "#c4b5fd", header_text_color: "#ede9fe", card_style: "rounded" } },
  { name: "⬛ Escuro Minimalista", config: { bg_type: "cor", bg_color: "#0a0a0a", btn_color_a: "#262626", btn_color_b: "#404040", btn_text_color: "#ffffff", card_border_color: "#525252", header_text_color: "#e5e5e5", card_style: "sharp" } },
];

const inputStyle = { backgroundColor: "#f8fafc", color: "#0f172a", borderColor: "rgba(226, 232, 240, 0.9)", border: "1px solid rgba(226, 232, 240, 0.9)", borderRadius: 999 };

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <Label className="text-[10px] font-extrabold uppercase tracking-wider block mb-1" style={{ color: "#64748b", letterSpacing: "1.2px" }}>{label}</Label>
      <div className="flex items-center gap-2">
        <input type="color" value={value} onChange={e => onChange(e.target.value)} className="w-8 h-8 rounded-full border-0 cursor-pointer shrink-0" style={{ background: "transparent" }} />
        <Input value={value} onChange={e => onChange(e.target.value)} style={inputStyle} className="h-10 text-xs font-mono uppercase px-4" />
      </div>
    </div>
  );
}

function SectionCard({ icon: Icon, title, children }: { icon: any; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-3xl p-6 space-y-4" style={{ background: "#ffffff", border: "1px solid rgba(226, 232, 240, 0.9)", boxShadow: "0 4px 24px rgba(0, 0, 0, 0.03)" }}>
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: "rgba(0, 85, 255, 0.1)", color: "#0055ff" }}>
          <Icon size={14} />
        </div>
        <h3 className="text-xs font-black uppercase tracking-wider" style={{ color: "#002132" }}>{title}</h3>
      </div>
      {children}
    </div>
  );
}

interface Props {
  localRequest?: LocalProgramsRequest;
  renderLocalPreview?: (config:TelaPromoConfig)=>React.ReactNode;
  effectiveUserId?: string | null;
}

export default function ConfigTelaPromoPage({ effectiveUserId, localRequest, renderLocalPreview }: Props) {
  const { user } = useAuth();
  const targetUserId = effectiveUserId || user?.id;
  const [config, setConfig] = useState<TelaPromoConfig>(defaultTelaPromoConfig);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<"idle" | "sending" | "done" | "failed">("idle");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string>("");

  const catalogue = useLocalCommercial("promo-screen", localRequest);
  const current = catalogue.rows[0];
  const [imagePreview, setImagePreview] = useState("");
  useEffect(() => {
    if (localRequest && current) {
      const { data } = current;
      setConfig(Object.fromEntries(Object.entries(defaultTelaPromoConfig).map(([key,value]) =>
        [key, data[key] ?? value])) as unknown as TelaPromoConfig);
    }
  }, [localRequest, current?.version]);
  useEffect(() => {
    if (!localRequest) return;
    let active = true;
    setImagePreview("");
    const hash = /^\/__housemix_program_media\/([a-f0-9]{64})$/.exec(config.bg_image_url)?.[1];
    if (hash) void localRequest("media", hash).then(value => {
      if (active && typeof value === "string") setImagePreview(value);
    }).catch(() => {});
    return () => { active = false; };
  }, [localRequest, config.bg_image_url]);
  const displayConfig = localRequest ? { ...config, bg_image_url: imagePreview } : config;
  const persistLocal = (data: TelaPromoConfig) => catalogue.commit(
    "10a90eb3-dcb9-4477-a7cd-82a7749f6f63", current?.version ?? 0, data);

  const getLocalStorageKey = (uId: string) => `nexohub_telapromo_${uId}`;

  useEffect(() => {
    if (localRequest || !targetUserId) return;
    (async () => {
      let cfg: any = null;
      try {
        const { data } = await supabase
          .from("user_settings")
          .select("cenario_config")
          .eq("user_id", targetUserId)
          .maybeSingle();
        if (data?.cenario_config) {
          const raw = data.cenario_config as any;
          if (raw.tela_promo_bg) {
            cfg = raw.tela_promo_bg;
          }
        }
      } catch {}

      if (!cfg) {
        try {
          const stored = localStorage.getItem(getLocalStorageKey(targetUserId));
          if (stored) cfg = JSON.parse(stored);
        } catch {}
      }

      if (cfg) {
        setConfig({ ...defaultTelaPromoConfig, ...cfg });
      }
    })();
  }, [targetUserId, localRequest]);

  async function handleSave() {
    if (!targetUserId) return;
    setSaving(true);
    try {
      if (localRequest) {
        await persistLocal(config);
        toast.success("Configura??o salva.");
        return;
      }
      try {
        const { data: existing, error: readError } = await supabase
          .from("user_settings")
          .select("cenario_config")
          .eq("user_id", targetUserId)
          .maybeSingle();

        if(readError)throw readError;
        const prev = (existing?.cenario_config as any) || {};
        const updated = { ...prev, tela_promo_bg: config };

        const {data:confirmed,error:saveError}=await supabase
          .from("user_settings")
          .upsert({ user_id: targetUserId, cenario_config: updated as any }, { onConflict: "user_id" }).select("user_id,cenario_config").single();
        const persisted=(confirmed?.cenario_config as any)?.tela_promo_bg;
        if(saveError||!confirmed||confirmed.user_id!==targetUserId||!persisted||Object.entries(config).some(([k,v])=>persisted[k]!==v))throw saveError||Error("O servidor não confirmou as configurações gravadas");
      } catch (err) {
        console.warn("Supabase telapromo config save warning:", err);
        throw err;
      }

      try {
        localStorage.setItem(getLocalStorageKey(targetUserId), JSON.stringify(config));
        if (user?.id && user.id !== targetUserId) {
          localStorage.setItem(getLocalStorageKey(user.id), JSON.stringify(config));
        }
      } catch {}
      try {
        window.dispatchEvent(new CustomEvent("telapromo-updated", { detail: {owner:targetUserId,config} }));
      } catch {}

      toast.success("Configuração da Tela de Promoção salva e aplicada na tela do locutor!");
    } catch {
      toast.error("Erro ao salvar configuração.");
    } finally {
      setSaving(false);
    }
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if ((!localRequest && !user) || !e.target.files?.[0]) return;
    const file = e.target.files[0];
    setUploading(true);
    setUploadStatus("sending");
    setUploadError("");
    setUploadProgress(5);
    // Simulated progressive indicator (Supabase JS doesn't expose native progress)
    const timer = setInterval(() => {
      setUploadProgress(p => (p < 90 ? p + Math.max(1, Math.round((90 - p) / 8)) : p));
    }, 200);
    try {
      if (localRequest) {
        const reference = await localRequest("commercial-upload", {domain:"promo-screen",
          bytes:new Uint8Array(await file.arrayBuffer()),mime:file.type});
        if (typeof reference !== "string") throw Error("Imagem sem confirma??o do servidor.");
        const next = {...config,bg_type:"imagem" as const,bg_image_url:reference};
        await persistLocal(next);
        setConfig(next);
        setUploadProgress(100);
        setUploadStatus("done");
        return;
      }
      if (!user) return;
      const ext = (file.name.split(".").pop() || "png").toLowerCase();
      const path = `${user.id}/tela-promo/bg-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("empresa-assets").upload(path, file, { upsert: true, contentType: file.type || undefined });
      if (error) throw error;
      const { data: urlData } = supabase.storage.from("empresa-assets").getPublicUrl(path);
      const nextConfig = { ...config, bg_type: "imagem" as BgType, bg_image_url: urlData.publicUrl };

      setConfig(nextConfig);

      const { data: existing } = await supabase
        .from("user_settings")
        .select("cenario_config")
        .eq("user_id", targetUserId || user.id)
        .maybeSingle();

      const merged = {
        ...((existing?.cenario_config as Record<string, unknown>) || {}),
        tela_promo_bg: nextConfig,
      };

      const { error: saveError } = await supabase
        .from("user_settings")
        .upsert({ user_id: targetUserId || user.id, cenario_config: merged }, { onConflict: "user_id" });

      if (saveError) throw saveError;

      try {
        localStorage.setItem(getLocalStorageKey(user.id), JSON.stringify(nextConfig));
        if (targetUserId && targetUserId !== user.id) {
          localStorage.setItem(getLocalStorageKey(targetUserId), JSON.stringify(nextConfig));
        }
      } catch {}
      try {
        window.dispatchEvent(new CustomEvent("telapromo-updated", { detail: {owner:targetUserId||user.id,config:nextConfig} }));
      } catch {}

      setUploadProgress(100);
      setUploadStatus("done");
      toast.success("Imagem enviada e aplicada ao módulo locutor!");
    } catch (err: any) {
      console.error("[ConfigTelaPromo] upload error", err);
      setUploadStatus("failed");
      setUploadError(err?.message || "Falha desconhecida");
      toast.error(err?.message ? `Erro ao enviar imagem: ${err.message}` : "Erro ao enviar imagem");
    } finally {
      clearInterval(timer);
      setUploading(false);
    }
  }

  const update = (partial: Partial<TelaPromoConfig>) => setConfig(c => ({ ...c, ...partial }));

  return (
    <div className="space-y-6 animate-fade-in w-full max-w-none mx-0" style={{ fontFamily: "'Montserrat', sans-serif" }}>
      {catalogue.error && <p role="alert">{catalogue.error}</p>}
      {/* Header */}
      <div className="flex items-center gap-3">
        <div style={{ width: 48, height: 48, borderRadius: 16, background: "#0055ff", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Palette size={24} color="#fff" />
        </div>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 900, color: "#002132", letterSpacing: -0.5 }}>Configuração da Tela de Promoção</h1>
          <p style={{ fontSize: 12, color: "#64748B" }}>Personalize as cores, fundos e botões da tela do módulo locutor</p>
        </div>
      </div>

      {/* Action buttons */}
      <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
        <button
          onClick={handleSave}
          disabled={saving || uploading || Boolean(localRequest && (!catalogue.canWrite || catalogue.loading))}
          className="h-11 px-8 rounded-full bg-[#0055ff] hover:bg-[#0047d4] text-white font-extrabold text-xs uppercase tracking-wider inline-flex items-center gap-2 shadow-md hover:shadow-lg hover:shadow-blue-500/20 cursor-pointer disabled:opacity-50"
        >
          <Save size={15} />
          {saving ? "Salvando..." : "Salvar configurações"}
        </button>

        <button
          className="h-11 px-6 rounded-full bg-[#ffffff] border-2 border-[#0055ff] text-[#002132] hover:bg-[#0055ff]/10 font-extrabold text-xs uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer transition-all"
          onClick={() => {
            const targetId = effectiveUserId || user?.id;
            window.open(localRequest ? LOCAL_LOCUTOR : `/user/${targetId}/nexohub/locutor`, "_blank");
          }}
        >
          <ExternalLink size={15} /> Abrir Módulo Locutor
        </button>
      </div>

      {/* Main layout */}
      <div className="flex flex-col gap-4 lg:flex-row">
        {/* Left: config panels */}
        <div className="flex-1 space-y-4 max-w-xl">
          {/* Presets section */}
          <SectionCard icon={Palette} title="Presets de Cores">
            <div className="grid grid-cols-2 gap-2">
              {PRESETS.map(preset => (
                <button
                  key={preset.name}
                  onClick={() => setConfig(c => ({ ...c, ...preset.config }))}
                  className="text-left px-4 py-2.5 rounded-full text-xs font-bold transition-all hover:border-[#0055ff] hover:shadow-sm"
                  style={{ background: "#f8fafc", color: "#002132", border: "1px solid rgba(226, 232, 240, 0.9)" }}
                >
                  {preset.name}
                </button>
              ))}
            </div>
          </SectionCard>

          {/* Background section */}
          <SectionCard icon={Monitor} title="Fundo da Tela">
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-medium uppercase tracking-wider opacity-70" style={{ color: "#64748b" }}>Tipo de fundo</Label>
                <Select value={config.bg_type} onValueChange={v => update({ bg_type: v as BgType })}>
                  <SelectTrigger className="w-full h-9 text-sm" style={inputStyle}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cor"><span className="flex items-center gap-2"><Palette size={13} /> Cor sólida</span></SelectItem>
                    <SelectItem value="imagem"><span className="flex items-center gap-2"><ImageIcon size={13} /> Imagem</span></SelectItem>
                    <SelectItem value="degrade"><span className="flex items-center gap-2"><Layers size={13} /> Degradê</span></SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {config.bg_type === "cor" && (
                <ColorField label="Cor de fundo" value={config.bg_color} onChange={v => update({ bg_color: v })} />
              )}

              {config.bg_type === "imagem" && (
                <div className="space-y-2">
                  <Label className="text-[11px] font-medium uppercase tracking-wider opacity-70" style={{ color: "#64748b" }}>Imagem de fundo</Label>
                  <Input type="file" accept="image/*" onChange={handleImageUpload} disabled={uploading || saving || Boolean(localRequest && (!catalogue.canWrite || catalogue.loading))} className="cursor-pointer h-9 text-sm" style={inputStyle} />
                  {config.bg_image_url && (
                    <div className="overflow-hidden rounded-xl" style={{ border: "1px solid rgba(255,255,255,0.14)", background: "rgba(0,0,0,0.16)" }}>
                      <img
                        src={displayConfig.bg_image_url || undefined}
                        alt="Preview da imagem de fundo selecionada"
                        className="h-28 w-full object-cover"
                      />
                      <p className="px-3 py-2 text-[10px] font-medium" style={{ color: "#64748b" }}>
                        Preview da imagem de fundo selecionada
                      </p>
                    </div>
                  )}
                  {uploadStatus !== "idle" && (
                    <div className="space-y-1">
                      <div className="h-1.5 w-full rounded-full overflow-hidden bg-black/10">
                        <div
                          className="h-full transition-all duration-200"
                          style={{
                            width: `${uploadProgress}%`,
                            background:
                              uploadStatus === "failed"
                                ? "#ef4444"
                                : uploadStatus === "done"
                                ? "#22c55e"
                                : "var(--layout-primary, #00BFF0)",
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px]" style={{ color: "#64748b" }}>
                        <span className="opacity-80">
                          {uploadStatus === "sending" && "Enviando imagem..."}
                          {uploadStatus === "done" && "Upload concluído"}
                          {uploadStatus === "failed" && `Falhou${uploadError ? `: ${uploadError}` : ""}`}
                        </span>
                        <span className="opacity-60 font-mono">{uploadProgress}%</span>
                      </div>
                    </div>
                  )}
                  <Input readOnly={Boolean(localRequest)} value={config.bg_image_url} onChange={e => update({ bg_image_url: e.target.value })} placeholder="https://..." className="h-9 text-sm" style={inputStyle} />
                </div>
              )}

              {config.bg_type === "degrade" && (
                <GradientPicker
                  colorA={config.gradient_color_a}
                  colorB={config.gradient_color_b}
                  angle={config.gradient_angle}
                  onChangeColorA={v => update({ gradient_color_a: v })}
                  onChangeColorB={v => update({ gradient_color_b: v })}
                  onChangeAngle={v => update({ gradient_angle: v })}
                />
              )}

              <div className="space-y-3 pt-2 border-t border-white/5">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] font-medium uppercase tracking-wider opacity-70" style={{ color: "#64748b" }}>Opacidade da sobreposição (Overlay)</Label>
                  <span className="text-[10px] font-mono opacity-50">{config.bg_opacity}%</span>
                </div>
                <Slider
                  value={[config.bg_opacity]}
                  min={0}
                  max={100}
                  step={1}
                  onValueChange={([v]) => update({ bg_opacity: v })}
                  className="py-2"
                />
                <p className="text-[10px] opacity-40 leading-tight">Define quão escuro o fundo ficará para garantir a leitura dos textos.</p>
              </div>

            </div>
          </SectionCard>

          {/* Buttons section */}
          <SectionCard icon={Sparkles} title="Botões de Promoção">
            <div className="grid grid-cols-2 gap-3">
              <ColorField label="Cor início" value={config.btn_color_a} onChange={v => update({ btn_color_a: v })} />
              <ColorField label="Cor fim" value={config.btn_color_b} onChange={v => update({ btn_color_b: v })} />
              <ColorField label="Cor do texto" value={config.btn_text_color} onChange={v => update({ btn_text_color: v })} />
              <ColorField label="Cor da borda (hover)" value={config.card_border_color} onChange={v => update({ card_border_color: v })} />
            </div>
          </SectionCard>

          <SectionCard icon={Monitor} title="Audiência dos streamings"><label className="flex items-center justify-between gap-3 text-sm text-slate-700"><span>Exibir audiência dos streamings</span><input type="checkbox" checked={config.show_audience!==false} onChange={e=>update({show_audience:e.target.checked})} className="h-5 w-5 accent-[#0055ff]"/></label></SectionCard>
          {/* Cards section */}
          <SectionCard icon={Square} title="Estilo dos Cards">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-medium uppercase tracking-wider opacity-70" style={{ color: "#64748b" }}>Formato</Label>
                <Select value={config.card_style} onValueChange={v => update({ card_style: v as CardStyle })}>
                  <SelectTrigger className="w-full h-9 text-sm" style={inputStyle}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="rounded">Arredondado</SelectItem>
                    <SelectItem value="sharp">Reto</SelectItem>
                    <SelectItem value="pill">Pílula</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <ColorField label="Cor texto cabeçalho" value={config.header_text_color} onChange={v => update({ header_text_color: v })} />
            </div>
          </SectionCard>
        </div>

        <div className="flex-1 min-w-0 space-y-2 lg:sticky lg:top-4 lg:self-start">
          <label className="text-xs font-bold text-slate-600 uppercase">Pré-visualização</label>
          {localRequest ? renderLocalPreview?.(displayConfig) : <LocutorPreview owner={targetUserId || undefined} config={displayConfig}/>}
        </div>
      </div>
    </div>
  );
}
