import { SceneLayerCanvas,useSceneLive } from "@/components/SceneLayerCanvas";
import type { SceneContent } from "@/lib/sceneLayers";
import { sceneGradientSlice, sceneDimensions } from "@/lib/sceneGeometry";
import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";

/**
 * Cenário Estúdio — Web
 * Renderiza um "cenário" em página web para ser usado como fonte no navegador do vMix.
 * Rota: /cenario-estudio-web/:userSlug/:id
 *
 * Consome public-cenario-data (locutor no ar + música tocando) e a tabela
 * public.cenario_estudio_web (layout/opções escolhidas pelo usuário).
 */

interface WebSceneConfig {
  id: string;
  user_id: string;
  nome: string;
  orientation: "horizontal" | "vertical";
  tv_count: number;
  content: SceneContent;
}

export default function CenarioEstudioWebTela() {
  const { userSlug, id } = useParams<{ userSlug: string; id: string }>();
  const [params] = useSearchParams();
  const previewSlot = Number(params.get("slot") || 0); // if >0, renderiza só uma TV isolada

  const [cfg, setCfg] = useState<WebSceneConfig | null>(null);
  const data=useSceneLive(cfg?.user_id);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.body.style.margin = "0";
    document.body.style.background = "#000";
    return () => {
      document.body.style.margin = "";
      document.body.style.background = "";
    };
  }, []);

  // Carrega config a cada 30s (permite ao usuário editar sem recarregar o vMix)
  useEffect(() => {
    if (!id) return;
    let alive = true;
    const load = async () => {
      try {
      const local=await supabase.from("cenario_estudio_web" as any).select("id,user_id,nome,orientation,tv_count,content").eq("id",id).maybeSingle();
      let row:any=local.data;
      if(!row){const remote=await supabase.functions.invoke("public-cenario-data?sceneId="+encodeURIComponent(id),{method:"GET"});if(!remote.error&&remote.data?.ok)row=remote.data.scene;}
      if(!alive)return;
      if(!row){setError("Cenário não encontrado ou link público ainda não publicado");return;}
      setError(null);
            setCfg(row as any);
      } catch { if(alive)setError("Não foi possível carregar o cenário"); }
    };
    load();
    const t = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [id]);

  if (error) {
    return (
      <div style={{ position: "fixed", inset: 0, background: "#000", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "system-ui" }}>
        <div style={{ opacity: 0.6, fontSize: 14 }}>{error}</div>
      </div>
    );
  }
  if (!cfg) {
    return <div style={{ position: "fixed", inset: 0, background: "#000" }} />;
  }

  return <div style={{position:"fixed",inset:0,background:"#000",overflow:"hidden"}}><SceneLayerCanvas content={cfg.content||{}} orientation={cfg.orientation} count={cfg.tv_count} data={data} slot={previewSlot}/></div>;
}
