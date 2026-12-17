import { useEffect, useRef, useState } from "react";
import { FileText, FolderOpen } from "lucide-react";
import { parseMonitoredRoteiro, type ImportedRoteiro } from "@/lib/roteiroImportSettings";
export default function RoteiroFileMonitor({ sourceId, open, enrichment, onRetryEnrichment, onEnabled, onImport }: { sourceId: string; open: boolean; enrichment?: string; onRetryEnrichment?: () => void; onEnabled: (enabled: boolean) => void; onImport: (value: ImportedRoteiro) => boolean }) {
  const bridge = window.houseMixDesktop;
  const supported = Boolean(bridge?.getLocalRoteiroSource && bridge?.pickLocalRoteiroSource && bridge?.readLocalRoteiroSource);
  const [enabled,setEnabled] = useState(false);
  const [source,setSource] = useState("");
  const [status,setStatus] = useState("");
  const [metadata,setMetadata] = useState("");
  const [revision,setRevision] = useState(0);
  const [readyId,setReadyId] = useState("");
  const current = useRef(onImport); current.current = onImport;
  const applied = useRef({id:"", content:""});
  const notify = useRef(onEnabled); notify.current=onEnabled;
  useEffect(()=>{
    let active=true;
    applied.current={id:"",content:""}; setSource(""); setStatus(""); setMetadata(""); setReadyId(""); setEnabled(false); notify.current(false);
    if (!sourceId || !supported) return;
    void bridge!.getLocalRoteiroSource!(sourceId).then(result=>{
      if(!active)return;
      setSource(result.name || "");setReadyId(sourceId);
      const value=localStorage.getItem("housemix:roteiro-monitor:"+sourceId)==="true";
      setEnabled(value);notify.current(value);
    }).catch(()=>{if(active)setStatus("Não foi possível consultar o arquivo selecionado.");});
    return()=>{active=false};
  },[sourceId,supported]);
  useEffect(()=>{
    if(!open || !enabled || readyId!==sourceId || !source || !supported)return;
    let active=true, timer:ReturnType<typeof setTimeout>, lastContent="";
    applied.current={id:"",content:""};
    const tick=async()=>{
      try {
        const result=await bridge!.readLocalRoteiroSource!(sourceId);
        if(!active)return;
        if(!result || typeof result.content!=="string")throw Error("Arquivo não disponível.");
        // Read twice before parsing: avoid a writer's partially replaced XML.
        if(result.content!==lastContent){lastContent=result.content;setStatus("Verificando atualização…");}
        else if(applied.current.id!==sourceId || applied.current.content!==result.content){
          const parsed=parseMonitoredRoteiro(result.content);
          if(current.current(parsed)){
            applied.current={id:sourceId,content:result.content};
            setMetadata([parsed.data,parsed.diasemana,parsed.fechamento,`${parsed.participantes.length} participantes`,`${parsed.blocos.length} blocos`,`${parsed.blocos.reduce((sum,b)=>sum+b.noticias.length,0)} notícias`].filter(Boolean).join(" · "));
            setStatus("Roteiro atualizado às "+new Date().toLocaleTimeString("pt-BR"));
          }else setStatus("Aguardando o formulário ficar disponível…");
        }else setStatus("Monitoramento ativo · arquivo sem alterações");
      }catch(error){if(active)setStatus((error instanceof Error?error.message:"Erro de leitura")+" Último roteiro preservado.");}
      finally{if(active)timer=setTimeout(tick,2000);}
    };
    void tick(); return()=>{active=false;clearTimeout(timer);};
  },[sourceId,readyId,enabled,open,source,supported,revision]);
  const toggle=(next:boolean)=>{setEnabled(next);notify.current(next);if(sourceId)localStorage.setItem("housemix:roteiro-monitor:"+sourceId,String(next));};
  const choose=async()=>{
    try{const picked=await bridge!.pickLocalRoteiroSource!(sourceId);if(picked?.configured){setSource(picked.name);applied.current={id:"",content:""};setRevision(n=>n+1);setStatus("Arquivo selecionado.");}}
    catch(error){setStatus(error instanceof Error?error.message:"Falha ao selecionar arquivo.");}
  };
  return <section className="rounded-2xl border border-blue-200 bg-white p-5 space-y-3 text-[#002132]">
    <h3 className="flex items-center gap-2 text-xs font-bold"><FileText size={14} className="text-blue-600"/> Monitor arquivo de roteiro</h3>
    {!supported?<p className="text-[11px] text-slate-500">Disponível no House Mix Desktop atualizado.</p>:<><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={enabled} disabled={!sourceId || readyId!==sourceId} onChange={e=>{toggle(e.target.checked);}}/> Habilitar monitoramento automático</label>
    {enabled&&<><div className="flex gap-2 items-center"><span className="flex-1 truncate rounded-lg bg-slate-100 p-2 text-xs">{source || "Nenhum arquivo escolhido"}</span><button type="button" onClick={()=>void choose()} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white flex gap-1 items-center"><FolderOpen size={14}/> Procurar</button></div><p role="status" className="text-[11px] text-slate-600">{status || "Aguardando arquivo"}</p>{metadata&&<p className="text-[10px] text-slate-500">{metadata}</p>}{enrichment&&<p role="status" className="text-[11px] text-slate-600">{enrichment} <button type="button" onClick={onRetryEnrichment} className="text-blue-600 underline">Tentar pendências</button></p>}<p className="text-[10px] text-slate-500">O XML atualiza o formulário. Use Salvar para publicar. O salvamento automático fica suspenso enquanto o monitor estiver ativo.</p></>}</>}
  </section>;
}
