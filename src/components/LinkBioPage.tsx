import { useEffect, useMemo, useState, useRef, Component, type ReactNode, type FormEvent } from "react";
import { Apple, Check, Copy, ExternalLink, Globe2, Image as ImageIcon, Instagram, Link2, Loader2, MapPin, MessageCircle, Palette, Radio, Save, Smartphone, Youtube, Facebook } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useUserSlug } from "@/hooks/useUserSlug";
import { findClientAccountById } from "@/lib/clientAuthAccounts";
import { supabase } from "@/integrations/supabase/client";
import { localStation } from "@/lib/localSupabase";
import { pageMessage, useLinkBioState } from "@/lib/linkBioState";
import LinkBioAds from "@/components/linkbio/LinkBioAds";
import LinkBioVisual, { LINK_BIO_ICON_MAP } from "@/components/linkbio/LinkBioVisual";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LINK_BIO_CUSTOM_ICONS, normalizeLinkBioButtons, resolveLinkBioButtonOrder, type LinkBioCustomButton } from "@/lib/linkBio";
import { LINK_BIO_EXTRA_COLORS, isLinkBioSlug, makeLinkBioDefaults, normalizeLinkBioUrl, resolveLinkBioOnAir, shortLinkBioUrl, type LinkBioConfig, type LinkBioOnAir } from "@/lib/linkBio";

class AdsRecovery extends Component<{children:ReactNode},{failed:boolean}> {
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(error:Error){console.error("[LinkBio ADS] render failure",error);}
 render(){return this.state.failed?<section className="rounded-2xl bg-white p-5 text-slate-800"><p>Não foi possível carregar o ADS.</p><button type="button" className="mt-2 text-blue-600" onClick={()=>this.setState({failed:false})}>Tentar novamente</button></section>:this.props.children;}
}
interface Props { effectiveUserId?: string | null }
type EditableKey = "station_name" | "logo_url" | "whatsapp_url" | "site_url" | "map_url" |
  "ios_store_url" | "android_store_url" | "instagram_url" | "facebook_url" | "youtube_url";
const allLinks: EditableKey[] = [
  "logo_url", "whatsapp_url", "site_url", "map_url", "ios_store_url", "android_store_url",
  "instagram_url", "facebook_url", "youtube_url",
];
const isPhone = (raw: string) => /^\+?\d[\d\s()+-]{8,19}$/.test(raw.trim()) && raw.replace(/\D/g, "").length >= 10;
const blue = "bg-[#0055ff] hover:bg-[#0047d6] text-white";
function FormField({ label, value, placeholder, onChange, icon: Icon, hint }: {
  label: string; value: string; placeholder?: string; onChange: (v: string) => void;
  icon?: typeof Globe2; hint?: string;
}) {
  return <label className="block min-w-0 space-y-1.5">
    <span className="flex items-center gap-1.5 text-xs font-bold text-[#18354a]">
      {Icon && <Icon size={14} className="text-[#0055ff]"/>} {label}
    </span>
    <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
      maxLength={2048} autoComplete="off"
      className="h-11 w-full rounded-xl bg-slate-100 px-3.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:bg-slate-50 focus:ring-2 focus:ring-[#0055ff]/40"/>
    {hint && <span className="block text-[11px] leading-relaxed text-slate-500">{hint}</span>}
  </label>;
}
function Section({ title, subtitle, children }: {title: string; subtitle?: string; children: React.ReactNode}) {
  return <section className="space-y-4 rounded-2xl bg-white p-5 sm:p-6">
    <div><h3 className="text-sm font-extrabold tracking-tight text-[#18354a]">{title}</h3>
      {subtitle && <p className="mt-1 text-xs leading-relaxed text-slate-500">{subtitle}</p>}</div>
    {children}
  </section>;
}
function ColorField({ label, value, onChange }: {label: string; value: string; onChange: (value: string) => void}) {
  return <label className="flex items-center gap-2.5 rounded-xl bg-slate-100 p-2.5">
    <input type="color" aria-label={label} value={value} onChange={event => onChange(event.target.value)}
      className="h-9 w-12 cursor-pointer rounded-lg border-0 bg-transparent p-0"/>
    <span className="flex-1 text-xs font-semibold text-slate-700">{label}</span>
    <span className="font-mono text-[11px] uppercase text-slate-500">{value}</span>
  </label>;
}
export default function LinkBioPage({ effectiveUserId }: Props) {
  const { user } = useAuth();
  const ownerId = effectiveUserId || user?.id || "";
  const suggestedSlug = useUserSlug(ownerId);
  const ownerName = findClientAccountById(ownerId)?.nome || "";
  const canEdit = !!user?.id && user.id === ownerId;
  const [config, setConfig] = useState<LinkBioConfig>(() => makeLinkBioDefaults(ownerId));
  const [onAir, setOnAir] = useState<LinkBioOnAir | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [bannerPreview,setBannerPreview]=useState("");
  const [dismissedBanner,setDismissedBanner]=useState("");
  const previewOuter = useRef<HTMLDivElement>(null);
  const previewInner = useRef<HTMLDivElement>(null);
  const [previewFit,setPreviewFit] = useState({scale:1,height:800});
  useEffect(()=>{
    if(loading || !previewOuter.current || !previewInner.current)return;
    const outer=previewOuter.current, inner=previewInner.current;
    const fit=()=>{const height=inner.scrollHeight;const available=Math.max(180,window.innerHeight-outer.getBoundingClientRect().top-20);const scale=Math.min(1,outer.clientWidth/440,available/Math.max(1,height));setPreviewFit(old=>old.scale===scale&&old.height===height?old:{scale,height});};
    const ro=new ResizeObserver(fit);ro.observe(outer);ro.observe(inner);window.addEventListener("resize",fit);fit();return()=>{ro.disconnect();window.removeEventListener("resize",fit);};
  },[loading]);

  const [pendingLogo, setPendingLogo] = useState<{ file: File; preview: string } | null>(null);
  const [validatingLogo, setValidatingLogo] = useState(false);
  useEffect(() => { setPendingLogo(null); }, [ownerId]);
  async function chooseLogo(file?: File) {
    if (!file || !canEdit || validatingLogo || saving) return;
    setValidatingLogo(true);
    try {
      if (file.type !== "image/png" || !/\.png$/i.test(file.name) || file.size > 5 * 1024 * 1024) throw new Error("Selecione um PNG de ate 5 MB.");
      const bytes = new Uint8Array(await file.slice(0,8).arrayBuffer());
      if (bytes.join(",") !== "137,80,78,71,13,10,26,10") throw new Error("Arquivo PNG invalido.");
      const bitmap = await createImageBitmap(file);
      try {
        if (bitmap.width !== 400 || bitmap.height !== 400) throw new Error("A logo precisa ter 400 x 400 pixels.");
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 400;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Nao foi possivel validar a imagem.");
        ctx.drawImage(bitmap, 0, 0);
        const pixels = ctx.getImageData(0,0,400,400).data;
        let transparent = false, visible = false;
        for (let i = 3; i < pixels.length; i += 4) { if (pixels[i] === 0) transparent = true; if (pixels[i] > 0) visible = true; }
        if (!transparent || !visible) throw new Error("Use uma logo com fundo transparente.");
        setPendingLogo({ file, preview: canvas.toDataURL("image/png") });
      } finally { bitmap.close(); }
    } catch (error) { toast.error(error instanceof Error ? error.message : "Imagem invalida."); }
    finally { setValidatingLogo(false); }
  }
  const [hasSaved, setHasSaved] = useState(false);
  const [buttonDraft, setButtonDraft] = useState<LinkBioCustomButton | null>(null);
  const customButtons = normalizeLinkBioButtons(config.custom_buttons);
  const buttonOrder = resolveLinkBioButtonOrder(config.button_order, customButtons);
  const [dragButton, setDragButton] = useState<string | null>(null);
  useEffect(() => { setButtonDraft(null); setDragButton(null); }, [ownerId]);
  function moveButton(id: string, target: string) {
    if (!canEdit || id === target) return;
    setConfig(prev => {
      const order = resolveLinkBioButtonOrder(prev.button_order, normalizeLinkBioButtons(prev.custom_buttons));
      const from = order.indexOf(id), to = order.indexOf(target);
      if (from < 0 || to < 0) return prev;
      order.splice(from, 1); order.splice(to, 0, id);
      return { ...prev, button_order: order };
    });
  }
  function commitCustomButton() {
    if (!buttonDraft || !canEdit) return;
    const [valid] = normalizeLinkBioButtons([buttonDraft]);
    if (!valid) { toast.error("Informe um nome e um link HTTP ou HTTPS válido."); return; }
    setConfig(prev => {
      const old = normalizeLinkBioButtons(prev.custom_buttons);
      const exists = old.some(b => b.id === valid.id);
      if (!exists && old.length >= 30) return prev;
      const next = exists ? old.map(b => b.id === valid.id ? valid : b) : [...old, valid];
      return { ...prev, custom_buttons: next, button_order: resolveLinkBioButtonOrder(prev.button_order, next) };
    });
    setButtonDraft(null);
  }
  const { page, follow, again } = useLinkBioState(Boolean(localStation()) && hasSaved), pageNow = pageMessage(page, hasSaved);
  const publicUrl = useMemo(() => shortLinkBioUrl(config.slug || ""), [config.slug]);

  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    setLoading(true);
    void (async () => {
      const [existing, radio] = await Promise.all([
        (supabase as any).from("link_bio_pages").select("*").eq("user_id", ownerId).maybeSingle(),
        supabase.from("empresa_config")
          .select("nome,logo,site,instagram,facebook,youtube,telefone_participacao").eq("user_id", ownerId).maybeSingle(),
      ]);
      if (!active) return;
      if (existing.error) {
        console.warn("[LinkBio] load failed", existing.error);
        toast.error("Não foi possível carregar o Link Bio. Verifique se o serviço foi atualizado.");
        setLoading(false);
        return;
      }
      const base = makeLinkBioDefaults(ownerId, suggestedSlug || ownerId.replace(/-/g, "").slice(0, 12));
      const company = radio.data || null;
      const initial = {
        ...base,
        station_name: company?.nome || ownerName || "Minha rádio",
        logo_url: company?.logo || "",
        site_url: company?.site?.startsWith("http") ? company.site : "",
        instagram_url: company?.instagram?.startsWith("http") ? company.instagram : "",
        facebook_url: company?.facebook?.startsWith("http") ? company.facebook : "",
        youtube_url: company?.youtube?.startsWith("http") ? company.youtube : "",
        ...(existing.data || {}),
      } as LinkBioConfig;
      if (!initial.whatsapp_url?.trim() && company?.telefone_participacao) {
        const raw = company.telefone_participacao.trim();
        const digits = raw.replace(/\D/g, "");
        const phone = !raw.startsWith("+") && (digits.length === 10 || digits.length === 11) ? "55" + digits : digits;
        if (phone.length >= 10 && phone.length <= 15) initial.whatsapp_url = "https://wa.me/" + phone;
      }
      setConfig(initial);
      setHasSaved(Boolean(existing.data));
      setLoading(false);
    })();
    return () => { active = false; };
  }, [ownerId]);

  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    const loadOnAir = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const { data, error } = await supabase.functions.invoke("public-player-data", {
          body: { slug: ownerId },
        });
        if (active && !error && data) setOnAir(resolveLinkBioOnAir(data));
      } catch (error) { console.warn("[LinkBio] current on-air unavailable", error); }
    };
    void loadOnAir();
    const id = window.setInterval(() => void loadOnAir(), 60_000);
    return () => { active = false; window.clearInterval(id); };
  }, [ownerId]);

  useEffect(() => {
    if (!hasSaved && suggestedSlug && isLinkBioSlug(suggestedSlug)) {
      setConfig(prev => prev.slug && prev.slug !== ownerId.replace(/-/g, "").slice(0, 12)
        ? prev : { ...prev, slug: suggestedSlug });
    }
  }, [suggestedSlug, hasSaved, ownerId]);

  function change(key: EditableKey, value: string) {
    setConfig(prev => ({ ...prev, [key]: value }));
  }
  async function copyLink() {
    if (!hasSaved || !config.published) {
      toast.info("Salve e publique a página antes de copiar o link.");
      return;
    }
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      toast.success("Link Bio copiado!");
      window.setTimeout(() => setCopied(false), 1800);
    } catch { toast.error("Não foi possível copiar automaticamente."); }
  }
  async function save(event: FormEvent | null, published = config.published) {
    event?.preventDefault();
    if (saving || validatingLogo || !canEdit) return;
    const slug = config.slug.trim().toLowerCase();
    if (!isLinkBioSlug(slug)) {
      toast.error("O endereço curto deve ter de 3 a 40 letras, números ou hifens.");
      return;
    }
    for (const key of allLinks) {
      const raw = config[key].trim();
      if (!raw) continue;
      if (key === "whatsapp_url" && isPhone(raw)) continue;
      if (!normalizeLinkBioUrl(raw)) {
        toast.error("Verifique a URL de " + key.replace(/_/g, " ") + ". Use https://");
        return;
      }
    }
    setSaving(true);
    try {
      let logoUrl = config.logo_url;
      if (pendingLogo) {
        const path = `${ownerId}/link-bio-${crypto.randomUUID()}.png`;
        const bucket = supabase.storage.from("empresa-assets");
        const { error: uploadError } = await bucket.upload(path, pendingLogo.file, { contentType: "image/png", upsert: false });
        if (uploadError) { toast.error("Nao foi possivel enviar a logo. Verifique as permissoes do armazenamento."); return; }
        logoUrl = bucket.getPublicUrl(path).data.publicUrl;
      }
      const payload = {
        ...config,
        published,
        slug,
        logo_url: logoUrl,
        station_name: config.station_name.trim().slice(0, 120),
        user_id: ownerId,
        updated_at: new Date().toISOString(),
      };
      let { error } = await (supabase as any).from("link_bio_pages").upsert(payload, { onConflict: "user_id" });
      if (error?.code === "PGRST204" && Object.keys(LINK_BIO_EXTRA_COLORS).some(key => String(error.message).includes(key))) {
        const unchanged = (Object.keys(LINK_BIO_EXTRA_COLORS) as (keyof typeof LINK_BIO_EXTRA_COLORS)[])
          .every(key => config[key].toLowerCase() === LINK_BIO_EXTRA_COLORS[key]);
        if (!unchanged) {
          toast.error("As novas cores precisam da atualização do banco. Nenhuma configuração foi salva.");
          return;
        }
        const { background_middle, button_text_color, icon_background_color, icon_color, ...legacy } = payload;
        ({ error } = await (supabase as any).from("link_bio_pages").upsert(legacy, { onConflict: "user_id" }));
      }
      if (error) throw error;
      setConfig(prev => ({ ...prev, published, slug, logo_url: logoUrl }));
      setPendingLogo(null);
      setHasSaved(true);
      if (localStation()) follow();
      toast.success(localStation() ? published ? "Link Bio salvo. Publicando na internet." : "Link Bio salvo. A página fica fora do ar até você publicar." : published ? "Link Bio salvo e publicado!" : "Link Bio salvo como rascunho.");
    } catch (error: any) {
      console.error("[LinkBio] save error", error);
      toast.error(error?.code === "23505"
        ? "Esse endereço curto já está sendo usado por outra rádio."
        : "Não foi possível salvar. Verifique as permissões e tente novamente.");
    } finally { setSaving(false); }
  }

  if (loading) return <div className="flex min-h-[320px] items-center justify-center gap-2 text-sm text-slate-600">
    <Loader2 size={21} className="animate-spin"/> Carregando Link Bio...
  </div>;
  const preview = <LinkBioVisual config={{ ...config, logo_url: pendingLogo?.preview || config.logo_url }} onAir={onAir} preview/>;
  return <div className="mx-auto w-full max-w-[1500px] pb-8">
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0055ff]/10 text-[#0055ff]">
          <Link2 size={23}/>
        </div>
        <div><h2 className="text-lg font-extrabold text-[#18354a]">Link Bio</h2>
          <p className="mt-0.5 text-xs text-slate-500">A página de links da rádio para a bio do Instagram.</p></div>
      </div>
      <span className={"rounded-full px-3 py-1.5 text-xs font-semibold " +
        ((localStation() ? pageNow.good : config.published && hasSaved) ? "bg-green-50 text-green-800" : localStation() && page?.state === "problem" ? "bg-amber-100 text-amber-950" : "bg-slate-100 text-slate-700")}>
        {localStation() ? pageNow.label : config.published && hasSaved ? "Publicada" : "Não publicada"}
      </span>
    </header>
    {localStation() && pageNow.text && <div role="status" className={"mb-5 flex flex-wrap items-center gap-3 rounded-2xl px-5 py-3 text-sm font-medium " + (pageNow.good ? "bg-green-50 text-green-900" : page?.state === "problem" ? "bg-amber-50 text-amber-950" : "bg-slate-100 text-slate-800")}>
      {page?.state === "waiting" && <Loader2 size={17} className="animate-spin"/>}<p className="min-w-[220px] flex-1">{pageNow.text}</p>
      {page?.state === "problem" && <button type="button" onClick={again} className="rounded-full bg-[#0055ff] px-4 py-2 text-[13px] font-bold text-white">Tentar agora</button>}
      {page?.state === "draft" && canEdit && <button type="button" disabled={saving} onClick={() => void save(null, true)} className="rounded-full bg-[#0055ff] px-4 py-2 text-[13px] font-bold text-white disabled:opacity-50">Publicar agora</button>}</div>}

    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(330px,435px)]">
      <div className="min-w-0 space-y-4"><form className="space-y-4" onSubmit={event => void save(event)}>
        <Section title="Seu endereço curto" subtitle="Um único link reúne o programa no ar, site, aplicativo e redes sociais.">
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-[#18354a]">Identificador do link</span>
            <div className="flex flex-wrap gap-2">
              <span className="flex min-h-11 items-center rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-500">/b/</span>
              <input value={config.slug}
                onChange={event => setConfig(prev => ({ ...prev, slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40) }))}
                placeholder="nomedaradio" maxLength={40}
                className="h-11 min-w-[150px] flex-1 rounded-xl bg-slate-100 px-3 text-sm font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#0055ff]/40"/>
            </div>
          </label>
          <div className="flex flex-wrap gap-2">
            <input readOnly aria-label="Link curto da rádio" value={publicUrl}
              className="h-11 min-w-[200px] flex-1 truncate rounded-xl bg-slate-100 px-3 text-xs font-semibold text-[#0055ff]"/>
            <button type="button" onClick={() => void copyLink()} disabled={!config.published || !hasSaved}
              className={"flex h-11 items-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-40 " + blue}>
              {copied ? <Check size={16}/> : <Copy size={16}/>} {copied ? "Copiado!" : "Copiar link"}
            </button>
            {config.published && hasSaved && <a href={publicUrl} target="_blank" rel="noopener noreferrer"
              className="flex h-11 items-center gap-2 rounded-xl bg-slate-100 px-4 text-xs font-bold text-slate-700 hover:bg-slate-200">
              <ExternalLink size={15}/> Abrir
            </a>}
          </div>
          </Section>

        <Section title="Identidade da rádio" subtitle="O programa, horário, foto e nome do apresentador são preenchidos automaticamente pela grade ao vivo.">
          <FormField label="Nome da emissora" value={config.station_name}
            onChange={v => change("station_name", v)} placeholder="Nome da sua rádio" icon={Radio}/>
          <div className="space-y-2">
            <span className="flex items-center gap-1.5 text-xs font-bold text-[#18354a]"><ImageIcon size={14} className="text-[#0055ff]"/> Logo</span>
            <div className="flex items-center gap-3">
              {(pendingLogo?.preview || config.logo_url) && <img src={pendingLogo?.preview || config.logo_url} alt="Logo" className="h-14 w-14 rounded-lg bg-slate-100 object-contain"/>}
              <label className={"inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-bold " + blue}>
                <ImageIcon size={16}/> {validatingLogo ? "Validando..." : "Enviar imagem"}
                <input type="file" accept="image/png,.png" className="sr-only" disabled={!canEdit || saving || validatingLogo} onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; void chooseLogo(file); }}/>
              </label>
              {pendingLogo && <button type="button" disabled={saving} onClick={() => setPendingLogo(null)} className="text-xs font-bold text-slate-600">Cancelar troca</button>}
            </div>
            <p className="text-[11px] text-slate-500">PNG · 400 x 400 pixels · fundo transparente. A logo cadastrada na empresa é usada por padrão.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ColorField label="Fundo superior" value={config.background_top}
              onChange={v => setConfig(prev => ({ ...prev, background_top: v }))}/>
            <ColorField label="Segunda cor do degradê" value={config.background_middle}
              onChange={v => setConfig(prev => ({ ...prev, background_middle: v }))}/>
            <ColorField label="Fundo inferior" value={config.background_bottom}
              onChange={v => setConfig(prev => ({ ...prev, background_bottom: v }))}/>
            <ColorField label="Fundo dos botões" value={config.button_color}
              onChange={v => setConfig(prev => ({ ...prev, button_color: v }))}/>
            <ColorField label="Texto dos botões" value={config.button_text_color}
              onChange={v => setConfig(prev => ({ ...prev, button_text_color: v }))}/>
            <ColorField label="Fundo do círculo dos ícones" value={config.icon_background_color}
              onChange={v => setConfig(prev => ({ ...prev, icon_background_color: v }))}/>
            <ColorField label="Cor dos ícones" value={config.icon_color}
              onChange={v => setConfig(prev => ({ ...prev, icon_color: v }))}/>
          </div>
        </Section>

        <Section title="Links principais" subtitle="Arraste para definir a ordem dos botões na página publicada.">
          <div className="space-y-2">
            {buttonOrder.map((id, index) => {
              const item = customButtons.find(b => b.id === id);
              const label = item?.title || ({ whatsapp: "Whats estúdio", site: "Site", map: "Localização", app: "App" } as Record<string, string>)[id];
              const Icon = item ? LINK_BIO_ICON_MAP[item.icon] : Link2;
              return <div key={id} draggable={canEdit && !saving} onDragStart={e => { setDragButton(id); e.dataTransfer.setData("text/plain", id); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDragButton(null)} onDragOver={e => { if (dragButton) e.preventDefault(); }} onDrop={e => { e.preventDefault(); if (dragButton) moveButton(dragButton, id); setDragButton(null); }} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-700">
                <span aria-hidden="true" className="cursor-grab">⋮⋮</span><Icon size={16}/><strong className="min-w-0 flex-1 break-words">{label}</strong>
                <button type="button" aria-label={"Subir " + label} disabled={!canEdit || index === 0} onClick={() => moveButton(id, buttonOrder[index - 1])} className="rounded px-2 py-1 disabled:opacity-30">↑</button>
                <button type="button" aria-label={"Descer " + label} disabled={!canEdit || index === buttonOrder.length - 1} onClick={() => moveButton(id, buttonOrder[index + 1])} className="rounded px-2 py-1 disabled:opacity-30">↓</button>
                {item && <><button type="button" disabled={!canEdit} className="text-blue-700" onClick={() => setButtonDraft({...item})}>Editar</button><button type="button" disabled={!canEdit} className="text-red-600" onClick={() => setConfig(prev => { const next = normalizeLinkBioButtons(prev.custom_buttons).filter(b => b.id !== id); return {...prev, custom_buttons: next, button_order: resolveLinkBioButtonOrder(prev.button_order, next)}; })}>Excluir</button></>}
              </div>;
            })}
            <button type="button" disabled={!canEdit || customButtons.length >= 30} onClick={() => setButtonDraft({id: "custom-" + crypto.randomUUID(), title: "", url: "", icon: "link"})} className={"rounded-xl px-4 py-3 text-xs font-bold disabled:opacity-40 " + blue}>+ Adicionar botão</button>
          </div>
          <Dialog open={!!buttonDraft} onOpenChange={open => { if (!open) setButtonDraft(null); }}>
            <DialogContent className="max-w-md bg-white text-slate-900"><DialogHeader><DialogTitle>Botão personalizado</DialogTitle></DialogHeader>
              {buttonDraft && <div className="space-y-4">
                <FormField label="Nome do botão" value={buttonDraft.title} onChange={title => setButtonDraft(prev => prev ? {...prev,title} : prev)} placeholder="Ex.: Assista ao vivo"/>
                <FormField label="Link de destino" value={buttonDraft.url} onChange={url => setButtonDraft(prev => prev ? {...prev,url} : prev)} placeholder="https://..."/>
                <p className="text-xs font-bold">Escolha um ícone</p><div className="grid grid-cols-4 gap-2">{LINK_BIO_CUSTOM_ICONS.map(icon => { const Icon = LINK_BIO_ICON_MAP[icon]; return <button key={icon} type="button" aria-label={icon} aria-pressed={buttonDraft.icon === icon} className={"flex justify-center rounded-lg border p-3 " + (buttonDraft.icon === icon ? "border-blue-600 bg-blue-50" : "border-slate-200")} onClick={() => setButtonDraft(prev => prev ? {...prev,icon} : prev)}><Icon size={20}/></button>; })}</div>
                <button type="button" className={"w-full rounded-xl px-4 py-3 text-xs font-bold " + blue} onClick={commitCustomButton}>Confirmar botão</button>
              </div>}
            </DialogContent>
          </Dialog>
          <FormField label="Whats estúdio" value={config.whatsapp_url} onChange={v => change("whatsapp_url", v)}
            placeholder="https://wa.me/5562999999999 ou número com DDI" icon={MessageCircle}/>
          <FormField label="Site" value={config.site_url} onChange={v => change("site_url", v)}
            placeholder="https://www.minharadio.com.br" icon={Globe2}/>
          <FormField label="Localização" value={config.map_url} onChange={v => change("map_url", v)}
            placeholder="https://maps.google.com/..." icon={MapPin}/>
        </Section>

        <Section title="Botão App" subtitle="Ao tocar em App, o visitante escolhe a loja correspondente ao seu celular.">
          <FormField label="Apple App Store" value={config.ios_store_url}
            onChange={v => change("ios_store_url", v)} placeholder="https://apps.apple.com/..."
            icon={Apple}/>
          <FormField label="Google Play (Android)" value={config.android_store_url}
            onChange={v => change("android_store_url", v)} placeholder="https://play.google.com/store/apps/details?id=..."
            icon={Smartphone}/>
        </Section>

        <Section title="Redes sociais" subtitle="Aparecem em uma faixa de ícones abaixo dos botões principais.">
          <FormField label="Instagram" value={config.instagram_url}
            onChange={v => change("instagram_url", v)} placeholder="https://instagram.com/suaradio" icon={Instagram}/>
          <FormField label="Facebook" value={config.facebook_url}
            onChange={v => change("facebook_url", v)} placeholder="https://facebook.com/suaradio" icon={Facebook}/>
          <FormField label="YouTube" value={config.youtube_url}
            onChange={v => change("youtube_url", v)} placeholder="https://youtube.com/@suaradio" icon={Youtube}/>
        </Section>

        <div className="rounded-2xl bg-white p-5 sm:p-6">
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" checked={config.published}
              onChange={e => setConfig(prev => ({ ...prev, published: e.target.checked }))}
              className="mt-1 h-5 w-5 accent-[#0055ff]"/>
            <span><strong className="block text-sm text-[#18354a]">Página publicada</strong>
              <span className="mt-1 block text-xs text-slate-500">
                Desative para guardar como rascunho sem exibir a página ao público.
              </span></span>
          </label>
          {!canEdit && <p className="mt-3 text-xs font-semibold text-amber-800">
            Somente o titular da emissora pode publicar ou alterar esse link.
          </p>}
          <button type="submit" disabled={saving || validatingLogo || !canEdit} className={"mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-extrabold disabled:opacity-40 " + blue}>
            {saving ? <Loader2 size={17} className="animate-spin"/> : <Save size={17}/>}
            {saving ? "Salvando..." : config.published ? "Salvar e publicar" : "Salvar rascunho"}
          </button>
        </div>
      </form>
      {!localStation() && <AdsRecovery key={ownerId}><LinkBioAds owner={ownerId} canEdit={canEdit} onBannerPreview={setBannerPreview}/></AdsRecovery>}</div>
      <aside className="xl:sticky xl:top-2">
        <div className="mb-3 flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2">
            <Smartphone size={18} className="text-[#0055ff]"/>
            <span className="text-sm font-extrabold text-[#18354a]">Prévia da página</span>
          </div>
          <span className="text-[11px] font-semibold text-slate-500">Atualizada em tempo real</span>
        </div>
        <div ref={previewOuter} className="w-full" aria-label="Prévia da página Link Bio"><div className="relative mx-auto overflow-hidden rounded-[23px] bg-[#260000] ring-4 ring-slate-800/90" style={{width:440*previewFit.scale,height:previewFit.height*previewFit.scale}}><div ref={previewInner} style={{width:440,transform:"scale("+previewFit.scale+")",transformOrigin:"top left"}}>{preview}</div>{bannerPreview&&dismissedBanner!==bannerPreview&&<div className="absolute inset-0 flex items-center justify-center pointer-events-none"><div className="relative overflow-hidden rounded-[14px] pointer-events-auto" style={{width:"75%",aspectRatio:"800 / 1050"}}><img src={bannerPreview} alt="Prévia da campanha" className="h-full w-full object-contain"/><button type="button" aria-label="Fechar prévia do banner" onClick={()=>setDismissedBanner(bannerPreview)} className="absolute right-2 top-2 rounded-full bg-black/55 px-2 text-white">×</button></div></div>}</div></div>
      </aside>
    </div>
  </div>;
}
