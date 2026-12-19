import {useLocalStudioLive} from "@/hooks/useLocalStudioLive";
import type {LocalMusicSnapshot} from "@/lib/localMusicProjection";
import {useLocalCommercial,type LocalProgramsRequest} from "@/hooks/useLocalCommercial";
import { SceneLayerCanvas, SceneLayerEditor } from "@/components/SceneLayerCanvas";
import type { SceneContent } from "@/lib/sceneLayers";
import { sceneGradientSlice,sceneAspect,sceneDimensions } from "@/lib/sceneGeometry";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Trash2, Copy, ExternalLink, Loader2, MonitorSmartphone, Sparkles, Pencil, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { confirmDialog } from "@/lib/confirmDialog";

interface WebScene {
  id: string;
  nome: string;
  orientation: "horizontal" | "vertical";
  tv_count: number;
  content: SceneContent;
  updated_at?: string;
}

const CONTENT_LABELS: Array<{ key: "gradient"|"presenter"|"artist"|"sponsors"; label: string; hint: string }> = [
  { key: "gradient", label: "Fundo em degradê", hint: "Base elegante quando não há mídia" },
  { key: "presenter", label: "Foto do locutor", hint: "Do apresentador no ar agora" },
  { key: "artist", label: "Imagem do artista", hint: "Capa da música tocando" },
  { key: "sponsors", label: "Logos dos patrocinadores", hint: "Do programa no ar" },
];

function SceneGradientControls({content,onChange,orientation,count}:{content:WebScene['content'];onChange:(patch:Partial<WebScene['content']>)=>void;orientation:WebScene['orientation'];count:number}) {
 if(!content.gradient)return null;
 return <div className="space-y-3 rounded-lg border border-slate-200 p-3">
  <div className="grid grid-cols-3 gap-3">
   <label className="text-xs font-semibold">Cor inicial<input type="color" className="block h-9 w-full" value={content.gradientStart||'#0A2540'} onChange={e=>onChange({gradientStart:e.target.value})}/></label>
   <label className="text-xs font-semibold">Cor final<input type="color" className="block h-9 w-full" value={content.gradientEnd||'#1E3A8A'} onChange={e=>onChange({gradientEnd:e.target.value})}/></label>
   <label className="text-xs font-semibold">Ângulo ({content.gradientAngle??90}°)<input type="range" min={0} max={360} value={content.gradientAngle??90} className="block w-full mt-2" onChange={e=>onChange({gradientAngle:Number(e.target.value)})}/></label>
  </div>

 </div>;
}

export default function CenariosEstudioWebPage({ effectiveUserId,localRequest,localPrograms,previewId,previewSlot,observeMusic,stationSlug,onSessionLost,onLocalPreview }: {
  effectiveUserId?: string | null;
  localRequest?: LocalProgramsRequest;
  localPrograms?: {id:string;nome:string}[];
  previewId?: string;
  previewSlot?: number;
  stationSlug?:string;
  onSessionLost?:()=>void;
  onLocalPreview?:(id:string)=>void;
  observeMusic?: (listener:(snapshot:LocalMusicSnapshot|null)=>void)=>()=>void;
} = {}) {
  const { user } = useAuth();
  const targetUserId = effectiveUserId || user?.id;
  const localLive=useLocalStudioLive(localRequest,observeMusic);
  const directPreview=Boolean(previewId&&localRequest?.studioScene);
  const catalogue = useLocalCommercial("studio-web",directPreview?undefined:localRequest);
  const [displayScene,setDisplayScene]=useState<WebScene>();
  const [displayError,setDisplayError]=useState("");
  useEffect(()=>{
    const read=localRequest?.studioScene;
    if(!read||!previewId)return;
    let live=true,reading=false,queued=false;
    setDisplayScene(undefined);
    setDisplayError("");
    const refresh=async()=>{
      if(!live)return;
      if(reading){queued=true;return;}
      reading=true;
      try{
        const result=await read(previewId);
        if(!live)return;
        if(result.id!==previewId) throw Error("local_scene_not_found");
        setDisplayScene({...result.data,id:result.id} as unknown as WebScene);
        setDisplayError("");
      }catch(error){
        if(!live)return;
        const message=String(error);
        if(/invalid_local_session|invalid_device_credentials/.test(message)){onSessionLost?.();return;}
        if(/local_scene_not_found|invalid_commercial_page/.test(message)){
          setDisplayScene(undefined);
          setDisplayError("Cenário indisponível.");
        }else setDisplayError("Conexão local indisponível.");
      }finally{
        reading=false;
        if(queued&&live){queued=false;void refresh();}
      }
    };
    const off=localRequest.subscribeCommercial?.(()=>{void refresh();});
    void refresh();
    return ()=>{live=false;off?.();};
  },[localRequest,previewId,onSessionLost]);
  const [scenes, setScenes] = useState<WebScene[]>([]);
  const [userSlug, setUserSlug] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [editVersion,setEditVersion]=useState<number>();
  const [outputSlots,setOutputSlots]=useState<Record<string,number>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [wizard, setWizard] = useState<Omit<WebScene, "id">>({
    nome: "Novo cenário web",
    orientation: "horizontal",
    tv_count: 1,
    content: { gradient: false, presenter: false, artist: false, sponsors: false, gradientStart:"#0A2540", gradientEnd:"#1E3A8A", gradientAngle:90 },
  });

  useEffect(()=>{const open=()=>{setWizard({nome:"Novo cenário web",orientation:"horizontal",tv_count:1,content:{gradient:false,presenter:false,artist:false,sponsors:false,gradientStart:"#0A2540",gradientEnd:"#1E3A8A",gradientAngle:90}});setShowWizard(true);};window.addEventListener("housemix-new-web-scene",open);return()=>window.removeEventListener("housemix-new-web-scene",open);},[]);

  const getLocalStorageKey = (uId: string) => `nexohub_cenarios_web_${uId}`;

  const load = useCallback(async () => {
    if (!targetUserId || localRequest) return;
    setLoading(true);
    let rows: WebScene[] = [];
    try {
      const [scenesRes, profileRes] = await Promise.all([
        supabase.from("cenario_estudio_web" as any).select("*").eq("user_id", targetUserId).order("created_at"),
        supabase.from("profiles").select("nome, email").eq("user_id", targetUserId).maybeSingle(),
      ]);
      if (scenesRes.error) throw scenesRes.error;
      rows = (scenesRes.data || []) as any[];
      if (profileRes.error) console.warn("Falha ao carregar perfil para o link do cenário web:", profileRes.error);
      const nome = (profileRes.data as any)?.nome || (profileRes.data as any)?.email || "";
      const slug = String(nome).toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 32) || targetUserId.slice(0, 8);
      setUserSlug(slug);
    } catch (err: any) {
      console.error("Falha ao carregar cenários web:", err);
      toast.error("Não foi possível carregar os cenários web: " + (err?.message || "verifique a conexão."));
    }

    setScenes(rows);
    setLoading(false);
  }, [targetUserId,localRequest]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!localRequest || directPreview) return;
    setScenes(previous => catalogue.rows.map(({id,data}) =>
      id===editingId ? previous.find(row=>row.id===id)??({...data,id} as unknown as WebScene) :
        ({...data,id} as unknown as WebScene)));
    setLoading(catalogue.loading);
  }, [localRequest,catalogue.rows,catalogue.loading,editingId,directPreview]);

  const buildUrl = (id: string) => localRequest
    ? `${window.location.origin}/cenario-estudio-web/${encodeURIComponent(stationSlug??"")}/${encodeURIComponent(id)}?hmo=local`
    : `${window.location.origin}/cenario-estudio-web/${userSlug}/${id}`;

  function commitScene(scene:Omit<WebScene,"id">,id:string|null) {
    const current = id ? catalogue.rows.find(row=>row.id===id) : undefined;
    if (!catalogue.canWrite || (id && !current)) throw Error("Gravacao local indisponivel.");
    const {nome,orientation,tv_count,content}=scene;
    return catalogue.commit(id,id===editingId ? editVersion??0 : current?.version??0,{nome,orientation,tv_count,content});
  }

  const createScene = async () => {
    if (!targetUserId) return;
    setSavingId("__new__");
    try {
      if (localRequest) {
        await commitScene(wizard,null);
        setShowWizard(false);
        toast.success("Cenário web criado");
        return;
      }
      const { data, error } = await (supabase as any)
        .from("cenario_estudio_web")
        .insert({
          user_id: targetUserId,
          nome: wizard.nome || "Novo cenário web",
          orientation: wizard.orientation,
          tv_count: wizard.tv_count,
          content: wizard.content,
        })
        .select()
        .single();
      if (error) throw error;
      if (!data?.id) throw new Error("O banco não confirmou a criação do cenário.");
      const newScene = data as WebScene;
      setScenes(prev => {
        const updated = [...prev, newScene];
        try { localStorage.setItem(getLocalStorageKey(targetUserId), JSON.stringify(updated)); } catch {}
        return updated;
      });
      setShowWizard(false);
      setWizard({ nome: "Novo cenário web", orientation: "horizontal", tv_count: 1, content: { gradient: false, presenter: false, artist: false, sponsors: false, gradientStart:"#0A2540", gradientEnd:"#1E3A8A", gradientAngle:90 } });
      toast.success("Cenário web criado");
    } catch (err: any) {
      console.error("Falha ao criar cenário web:", err);
      toast.error("Não foi possível criar o cenário: " + (err?.message || "falha no servidor."));
    } finally {
      setSavingId(null);
    }
  };

  const saveScene = async (scene: WebScene) => {
    if (!targetUserId) return;
    setSavingId(scene.id);
    try {
      if (localRequest) {
        await commitScene(scene,scene.id);
        setEditingId(null);
        toast.success("Cenário salvo");
        return;
      }
      const { data, error } = await (supabase as any)
        .from("cenario_estudio_web")
        .update({ nome: scene.nome, orientation: scene.orientation, tv_count: scene.tv_count, content: scene.content })
        .eq("id", scene.id)
        .eq("user_id", targetUserId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data?.id) throw new Error("O banco não confirmou a atualização do cenário.");
      setScenes(prev => {
        const updated = prev.map(item => item.id === scene.id ? scene : item);
        try { localStorage.setItem(getLocalStorageKey(targetUserId), JSON.stringify(updated)); } catch {}
        return updated;
      });
      toast.success("Cenário salvo");
      setEditingId(null);
    } catch (err: any) {
      toast.error("Não foi possível salvar o cenário: " + (err?.message || "falha no servidor."));
    } finally {
      setSavingId(null);
    }
  };

  const removeScene = async (id: string) => {
    if (!targetUserId) return;
    if (!(await confirmDialog("Excluir este cenário web?"))) return;
    try {
      if (localRequest) {
        const current = catalogue.rows.find(row=>row.id===id);
        if (!current || !catalogue.canWrite) throw Error("Gravacao local indisponivel.");
        await catalogue.commit(id,current.version,null,true);
        return;
      }
      const { data, error } = await (supabase as any).from("cenario_estudio_web")
        .delete().eq("id", id).eq("user_id", targetUserId).select("id").maybeSingle();
      if (error) throw error;
      if (!data?.id) throw new Error("O banco não confirmou a exclusão do cenário.");
      setScenes(prev => {
        const updated = prev.filter(scene => scene.id !== id);
        try { localStorage.setItem(getLocalStorageKey(targetUserId), JSON.stringify(updated)); } catch {}
        return updated;
      });
      toast.success("Cenário excluído");
    } catch (err: any) {
      toast.error("Não foi possível excluir o cenário: " + (err?.message || "falha no servidor."));
    }
  };

  const updateLocal = (id: string, patch: Partial<WebScene>) => {
    setScenes((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const copyUrl = (url: string) => {
    navigator.clipboard.writeText(url);
    toast.success("Link copiado");
  };

  if (directPreview) return displayScene ?
    <SceneLayerCanvas content={displayScene.content||{}} orientation={displayScene.orientation}
      count={displayScene.tv_count} slot={previewSlot} data={localLive}/> :
    <p role="status" className="p-4">{displayError||"Carregando cenário..."}</p>;

  if (localRequest && previewId && !loading) {
    const scene = scenes.find(row=>row.id===previewId);
    return scene ? <SceneLayerCanvas content={scene.content||{}} orientation={scene.orientation}
      count={scene.tv_count} slot={previewSlot} data={localLive}/> :
      <p role="status">{catalogue.error || "Cenário não encontrado."}</p>;
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {catalogue.error && <p role="alert">{catalogue.error}</p>}
      {/* Header handled by Dashboard Portal */}
      <div id="module-header-title" style={{ display: "none" }}>
        vMix — Cenário Web
      </div>
      {/* Wizard */}
      {showWizard && (
        <Card className="p-5 border-2 border-[#00BFF0]/30 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0A2540] flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#00BFF0]" /> Novo cenário web
            </h3>
            <button className="text-slate-400 hover:text-slate-600" onClick={() => setShowWizard(false)}>
              <X className="h-4 w-4" />
            </button>
          </div>

          <div>
            <Label className="text-xs">Nome do cenário</Label>
            <Input value={wizard.nome} onChange={(e) => setWizard({ ...wizard, nome: e.target.value })} className="mt-1" />
          </div>

          {/* 1. Formato */}
          <div>
            <Label className="text-xs mb-2 block">1. Formato</Label>
            <div className="grid grid-cols-2 gap-3">
              {(["horizontal", "vertical"] as const).map((o) => {
                const active = wizard.orientation === o;
                return (
                  <button
                    key={o}
                    onClick={() => setWizard({ ...wizard, orientation: o })}
                    style={{borderRadius:10,minHeight:122}} ref={el=>{if(el)el.style.setProperty("border-radius","10px","important");}} className={`p-4 !rounded-lg border-2 transition-all text-left ${active ? "border-[#0055ff] !bg-[#0055ff] text-white" : "border-slate-200 hover:border-slate-300"}`}
                  >
                    <div className={`text-xs font-bold uppercase tracking-wider ${active ? "!text-white" : "text-slate-600"}`}>
                      {o === "horizontal" ? "Horizontal" : "Vertical"}
                    </div>
                    <div className={`text-[10px] mt-1 ${active?"!text-white":"text-slate-500"}`}>
                      {o === "horizontal" ? "TVs lado a lado — 16:9" : "TVs lado a lado — 9:16"}
                    </div>
                    <div className="mt-3 flex flex-row gap-1 items-end">{Array.from({length:active?wizard.tv_count:1},(_,i)=><div key={i} ref={el=>{if(el)el.style.setProperty("border-radius","3px","important");}} className="bg-white border border-slate-300" style={{aspectRatio:sceneAspect(o),width:o==="horizontal"?"min(85px, 14%)":"min(38px, 14%)",flexShrink:0}}/>)}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Quantas TVs */}
          <div>
            <Label className="text-xs mb-2 block">2. Quantidade de TVs (base {wizard.orientation==="vertical"?"1080×1920":"1920×1080"})</Label>
            <div className="flex gap-2 flex-wrap">
              {[1, 2, 3, 4, 6].map((n) => {
                const active = wizard.tv_count === n;
                return (
                  <button
                    key={n}
                    onClick={() => setWizard({ ...wizard, tv_count: n })}
                    className={`h-11 min-w-[52px] px-4 rounded-full text-sm font-bold transition-all ${active ? "!bg-[#0055ff] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                  >
                    {n} TV{n > 1 ? "s" : ""}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Conteúdo */}
          <div>
            <Label className="text-xs mb-2 block">3. Conteúdo</Label>
            <div className="grid sm:grid-cols-2 gap-2">
              {CONTENT_LABELS.map((c) => {
                const active = !!wizard.content[c.key];
                return (
                  <label
                    key={c.key}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${active ? "border-[#00BFF0] bg-[#D6F4FB]" : "border-slate-200"}`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={(e) => setWizard({ ...wizard, content: { ...wizard.content, [c.key]: e.target.checked } })}
                      className="mt-1"
                    />
                    <div>
                      <div className="text-xs font-bold text-[#0A2540]">{c.label}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">{c.hint}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <SceneLayerEditor content={wizard.content} orientation={wizard.orientation} count={wizard.tv_count} uid={targetUserId} localPrograms={localRequest ? (localPrograms??[]) : undefined} localLive={localRequest ? localLive : undefined} onChange={patch=>setWizard(prev=>({...prev,content:{...prev.content,...patch}}))}/>
          <div className="flex justify-end gap-2 pt-2 border-t">
            <Button variant="ghost" onClick={() => setShowWizard(false)}>
              Cancelar
            </Button>
            <Button onClick={createScene} disabled={savingId === "__new__"} className="bg-[#C6F03C] hover:bg-[#C6F03C]/90 text-[#0A2540]">
              {savingId === "__new__" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4 mr-1" />}
              Criar cenário
            </Button>
          </div>
        </Card>
      )}

      {/* Lista */}
      {scenes.length === 0 && !showWizard && (
        <Card className="p-10 text-center border-dashed">
          <MonitorSmartphone className="mx-auto h-8 w-8 text-slate-300 mb-3" />
          <p className="text-sm text-slate-500">
            Nenhum cenário web criado. Clique em <span className="font-semibold text-[#0A2540]">Novo Template</span> para começar.
          </p>
        </Card>
      )}

      {scenes.map((s) => {
        const editing = editingId === s.id;
        const slot=(outputSlots[s.id]??0)<=s.tv_count?(outputSlots[s.id]??0):0;
        const output=new URL(buildUrl(s.id));
        if(localRequest&&slot)output.searchParams.set("slot",String(slot));
        const url=output.toString();
        return (
          <Card key={s.id} className="p-4 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center gap-3">
              {editing ? (
                <Input value={s.nome} onChange={(e) => updateLocal(s.id, { nome: e.target.value })} className="max-w-xs" />
              ) : (
                <div className="flex-1">
                  <div className="text-sm font-bold text-[#0A2540]">{s.nome}</div>
                  <div className="text-[11px] text-slate-500">
                    {s.orientation === "horizontal" ? "Horizontal" : "Vertical"} · {s.tv_count} TV{s.tv_count > 1 ? "s" : ""} · {" "}
                    {Object.entries(s.content || {})
                      .filter(([, v]) => v)
                      .map(([k]) => CONTENT_LABELS.find((c) => c.key === k)?.label)
                      .filter(Boolean)
                      .join(" · ") || "sem conteúdo"}
                  </div>
                </div>
              )}
              <div className="flex gap-2">
                {editing ? (
                  <>
                    <Button size="sm" onClick={() => saveScene(s)} disabled={savingId === s.id} className="bg-[#C6F03C] hover:bg-[#C6F03C]/90 text-[#0A2540]">
                      {savingId === s.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
                      Salvar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => { setEditingId(null); load(); }}>
                      Cancelar
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="outline" onClick={() => {setEditVersion(catalogue.rows.find(row=>row.id===s.id)?.version);setEditingId(s.id);}}>
                      <Pencil className="h-3.5 w-3.5 mr-1" /> Editar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => removeScene(s.id)} className="text-red-600 hover:text-red-700">
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </>
                )}
              </div>
            </div>

            {editing && (
              <div className="grid md:grid-cols-3 gap-4 pt-3 border-t">
                <div>
                  <Label className="text-xs">Formato</Label>
                  <div className="flex gap-2 mt-1">
                    {(["horizontal", "vertical"] as const).map((o) => (
                      <button
                        key={o}
                        onClick={() => updateLocal(s.id, { orientation: o })}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold ${s.orientation === o ? "bg-[#0A2540] text-white" : "bg-slate-100 text-slate-600"}`}
                      >
                        {o === "horizontal" ? "Horizontal" : "Vertical"}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <Label className="text-xs">Quantidade de TVs</Label>
                  <div className="flex gap-1.5 mt-1 flex-wrap">
                    {[1, 2, 3, 4, 6].map((n) => (
                      <button
                        key={n}
                        onClick={() => updateLocal(s.id, { tv_count: n })}
                        className={`h-8 min-w-[36px] px-3 rounded-full text-xs font-bold ${s.tv_count === n ? "bg-[#0A2540] text-white" : "bg-slate-100 text-slate-600"}`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <Label className="text-xs">Conteúdo</Label>
                  <div className="mt-1 space-y-1">
                    {CONTENT_LABELS.map((c) => (
                      <label key={c.key} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={!!s.content?.[c.key]}
                          onChange={(e) =>
                            updateLocal(s.id, { content: { ...(s.content || {}), [c.key]: e.target.checked } })
                          }
                        />
                        {c.label}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {editing&&<SceneLayerEditor content={s.content||{}} orientation={s.orientation} count={s.tv_count} uid={targetUserId} localPrograms={localRequest ? (localPrograms??[]) : undefined} localLive={localRequest ? localLive : undefined} onChange={patch=>setScenes(prev=>prev.map(item=>item.id===s.id?{...item,content:{...item.content,...patch}}:item))}/>}
            {localRequest && s.tv_count>1 && <label className="flex items-center gap-2 text-xs">
              Saída do cenário
              <select className="rounded border bg-background px-2 py-1" value={slot}
                onChange={event=>setOutputSlots(previous=>({...previous,[s.id]:Number(event.target.value)}))}>
                <option value={0}>Todas as TVs</option>
                {Array.from({length:s.tv_count},(_,index)=>
                  <option key={index+1} value={index+1}>TV {index+1}</option>)}
              </select>
            </label>}
            {/* URL para vMix */}
            {onLocalPreview?<Button type="button" variant="outline" onClick={()=>onLocalPreview(s.id)}>Abrir prévia</Button>:
            <div className="flex items-center gap-2 bg-slate-50 border border-[#00BFF0]/20 rounded-full pl-4 pr-1 py-1">
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
              <code className="text-[11px] font-mono truncate flex-1 text-[#0A2540]">{url}</code>
              <Button
                size="sm"
                onClick={() => copyUrl(url)}
                className="h-7 px-3 rounded-full bg-[#0A2540] hover:bg-[#0A2540]/90 text-white text-[10px] font-bold uppercase tracking-wider"
              >
                <Copy className="h-3 w-3 mr-1" /> Copiar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => window.open(url,"_blank","noopener,noreferrer")}
                className="h-7 px-3 rounded-full text-[10px] font-bold uppercase tracking-wider"
              >
                Abrir
              </Button>
            </div>}
          </Card>
        );
      })}
    </div>
  );
}
