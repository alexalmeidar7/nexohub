import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { RadioTower } from "lucide-react";
import "@/index.css";
import LinkBioVisual from "@/components/linkbio/LinkBioVisual";
import LinkBioAdPopup from "@/components/linkbio/LinkBioAdPopup";
import { makeLinkBioDefaults, normalizeLinkBioWhatsApp, resolveLinkBioOnAir, type LinkBioConfig } from "@/lib/linkBio";
import { setContent } from "./client";

type Page = { config: Partial<LinkBioConfig> & { user_id: string; slug: string }; dados: { empresa?: { telefone_participacao?: string } } & Record<string, unknown> };
const slug = location.pathname.replace(/\/+$/, "").split("/").pop()?.toLowerCase() ?? "";

function App() {
  const [page, setPage] = useState<Page | null>(null), [missing, setMissing] = useState(false), [, tick] = useState(0);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch(`/nexo-master/index.php?r=linkbio&slug=${encodeURIComponent(slug)}`, { cache: "no-store" });
        if (!active) return;
        if (response.status === 404) return setMissing(true);
        if (!response.ok) throw new Error(String(response.status));
        const next = await response.json() as Page;
        const live = resolveLinkBioOnAir(next.dados);
        setContent({ ...next.dados, live: live?.isLive ? live.programIdV14 : "" });
        setPage(next);
      } catch { if (active) setPage(current => { if (!current) window.setTimeout(load, 5000); return current; }); }
    };
    void load();
    // The program on air changes by the clock; the content is read again every 5 minutes.
    const clock = window.setInterval(() => tick(n => n + 1), 30_000);
    const again = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 300_000);
    return () => { active = false; window.clearInterval(clock); window.clearInterval(again); };
  }, []);
  if (missing) return <main className="flex min-h-svh flex-col items-center justify-center gap-4 bg-[#290000] px-6 text-center text-white">
    <RadioTower size={46} className="text-[#ff171d]"/>
    <h1 className="text-2xl font-extrabold">Página não disponível</h1>
    <p className="max-w-sm text-sm text-white/65">O endereço pode estar incorreto ou a rádio ainda não publicou seus links.</p>
  </main>;
  if (!page) return <div className="min-h-svh bg-[#290000]" role="status" aria-label="Carregando página"/>;
  const config = { ...makeLinkBioDefaults(page.config.user_id, page.config.slug), ...page.config } as LinkBioConfig;
  return <><LinkBioVisual config={{ ...config, whatsapp_url: normalizeLinkBioWhatsApp(config.whatsapp_url) || normalizeLinkBioWhatsApp(page.dados.empresa?.telefone_participacao) || "" }}
    onAir={resolveLinkBioOnAir(page.dados)}/><LinkBioAdPopup owner={config.user_id}/></>;
}
createRoot(document.getElementById("root")!).render(<App/>);
