import { DateInput } from "@/components/ui/date-input";
import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Check,
  RotateCw,
  Sparkles,
  Settings2,
  Layers,
  AlertCircle,
  Loader2,
  Tv,
  Calendar,
  Eye,
  CheckCircle2,
  X,
  Radio,
} from "lucide-react";
import {
  transformLogoWithBackend,
  dataUrlToFile,
  uploadToPngDataUrl,
  createFlatLogoOptions,
} from "@/services/logoTransformService";


export interface ProgramItem {
  id: string;
  nome: string;
  estudio?: string;
}

export interface LogoTransformVersion {
  id: string; // 'original', 'version_01', 'version_02', ...
  name: string;
  dataUrl: string;
  status: "original" | "ready" | "approved";
  isAiGenerated?: boolean;
}

interface LogoTransformModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialFile: File | null;
  programas: ProgramItem[];
  defaultExpirationDate?: string;
  preselectedProgramIds?: string[];
  /** Salva a primeira versão gerada automaticamente, sem passo de aprovação. */
  autoSave?: boolean;
  onApproveAndSave: (result: {
    file: File;
    nome: string;
    programaIds: string[];
    dataFinal: string;
    version: string;
  }) => Promise<void> | void;
}

export function LogoTransformModal({
  isOpen,
  onClose,
  initialFile,
  programas,
  defaultExpirationDate = "2026-12-31",
  preselectedProgramIds,
  autoSave = false,
  onApproveAndSave,
}: LogoTransformModalProps) {
  // Step state: 'preview' (review & retry) -> 'select_program' (pick target program)
  const [step, setStep] = useState<"preview" | "select_program">("preview");

  const [sessionId, setSessionId] = useState("");
  const [originalDataUrl, setOriginalDataUrl] = useState<string>("");
  const [versions, setVersions] = useState<LogoTransformVersion[]>([]);
  const [activeVersionId, setActiveVersionId] = useState<string>("version_01");
  const [approvedVersionId, setApprovedVersionId] = useState<string>("");

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [transformFailed, setTransformFailed] = useState(false);


  // Background style for previewing white logo
  const [previewBg, setPreviewBg] = useState<"dark" | "checker" | "black">("dark");

  // Selection step form state
  const [selectedPrograms, setSelectedPrograms] = useState<string[]>(["__none__"]);
  const [logoName, setLogoName] = useState("");
  const [expirationDate, setExpirationDate] = useState(defaultExpirationDate);
  const [savingFinal, setSavingFinal] = useState(false);

  useEffect(() => {
    if (!loading) return;
    const timer = window.setInterval(() => {
      setProgress((current) => {
        if (current < 35) return Math.min(35, current + 3);
        if (current < 70) return Math.min(70, current + 2);
        if (current < 92) return Math.min(92, current + 1);
        return current;
      });
    }, 700);
    return () => window.clearInterval(timer);
  }, [loading]);

  // Initialize session when a new initialFile is passed
  useEffect(() => {
    if (!isOpen || !initialFile) return;

    const init = async () => {
      setStep("preview");
      setErrorMessage(null);
      setInfoNotice(null);
      setTransformFailed(false);
      setSavingFinal(false);
      setSelectedPrograms(["__none__"]);

      const cleanName = initialFile.name.replace(/\.[^.]+$/, "").trim().toUpperCase();
      setLogoName(cleanName);

      const sid = `session_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setSessionId(sid);

      try {
        setProgress(4);
        setLoading(true);
        const origUrl = await uploadToPngDataUrl(initialFile);
        setProgress(12);
        setOriginalDataUrl(origUrl);


        const initialVersionsList: LogoTransformVersion[] = [
          {
            id: "original",
            name: "Original",
            dataUrl: origUrl,
            status: "original",
          },
        ];

        setProgress(24);
        let options:string[]=[];
        try{options=await createFlatLogoOptions(origUrl);}catch(error){console.warn('[Logo] Leitura local',error);}
        if(options.length<2){try{const alternative=await transformLogoWithBackend({originalDataUrl:origUrl,sessionId:sid,version:'version_02'});if(alternative.success&&alternative.imageBase64){for(const url of await createFlatLogoOptions(alternative.imageBase64))if(!options.includes(url))options.push(url);}}catch(error){console.warn('[Logo] Alternativa',error);}}
        if(!options.length)throw Error('Não foi possível ajustar a imagem. Confira o arquivo original.');
        options=options.slice(0,2);
        const prepared:LogoTransformVersion[]=options.map((dataUrl,i)=>({id:`version_0${i+1}`,name:i===0?'Preenchimento sólido':'Detalhes preservados',dataUrl,status:'ready'}));
        setVersions([...initialVersionsList,...prepared]);setActiveVersionId(prepared[0].id);setProgress(100);
      } catch (err: any) {
        setTransformFailed(true);
        setErrorMessage(err?.message || "Erro ao processar imagem da logo.");
      } finally {
        setLoading(false);
      }
    };

    init();
  }, [isOpen, initialFile]);

  const currentVersion = versions.find((v) => v.id === activeVersionId) || versions[versions.length - 1];

  // Action: TENTAR OUTRA OPÇÃO (Generates version_02, version_03, always using ORIGINAL image)
  const handleTryAnother = async () => {
    if(!originalDataUrl||loading)return;setLoading(true);setErrorMessage(null);setTransformFailed(false);
    try{const result=await transformLogoWithBackend({originalDataUrl,sessionId,version:`version_${Date.now()}`,isRetry:true});
      if(!result.success||!result.imageBase64)throw Error('Alternativa indisponível');
      // Normalize the returned artwork with the same polarity-aware mask.
      const options=await createFlatLogoOptions(result.imageBase64);
      const unique=options.filter(url=>!versions.some(v=>v.dataUrl===url));
      if(!unique.length)throw Error('Não foi encontrada outra versão diferente.');
      const extra:LogoTransformVersion[]=unique.map((dataUrl,i)=>({id:`version_${Date.now()}_${i}`,name:`Alternativa ${i+1}`,dataUrl,status:'ready'}));
      setVersions(prev=>[...prev,...extra]);setActiveVersionId(extra[0].id);setProgress(100);
    }catch(error){console.warn('[Logo] Outra opção indisponível',error);setErrorMessage('Não foi possível gerar outra opção. Confira as versões disponíveis.');}finally{setLoading(false);}
  };

  // Action: APROVAR — salva direto no(s) programa(s) já escolhido(s) no campo PROGRAMA
  const handleApprove = () => {
    if (!currentVersion || currentVersion.id === "original") return;
    return saveVersion(currentVersion, logoName);
  };

  const saveVersion = async (approved: LogoTransformVersion, name: string) => {
    setApprovedVersionId(approved.id);
    setVersions((prev) =>
      prev.map((v) => (v.id === approved.id ? { ...v, status: "approved" } : v))
    );
    const targets = (preselectedProgramIds || []).filter((p) => p && p !== "__none__");
    setSavingFinal(true);
    try {
      const finalFileName = `${(name || "LOGO_PATROCINADOR").toLowerCase().replace(/[^a-z0-9]/g, "_")}_1080.png`;
      await onApproveAndSave({
        file: dataUrlToFile(approved.dataUrl, finalFileName),
        nome: name.trim().toUpperCase() || "PATROCINADOR",
        programaIds: targets.length ? targets : ["__none__"],
        dataFinal: expirationDate,
        version: approved.id,
      });
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || "Erro ao salvar a logo.");
    } finally {
      setSavingFinal(false);
    }
  };

  // Toggle program in multi-selection
  const handleToggleProgram = (pid: string) => {
    setSelectedPrograms((prev) => {
      if (pid === "__none__") {
        return ["__none__"];
      }
      const withoutNone = prev.filter((p) => p !== "__none__");
      if (withoutNone.includes(pid)) {
        const next = withoutNone.filter((p) => p !== pid);
        return next.length === 0 ? ["__none__"] : next;
      } else {
        return [...withoutNone, pid];
      }
    });
  };

  // Final confirmation and save
  const handleFinish = async () => {
    const approved = versions.find((v) => v.id === approvedVersionId) || currentVersion;
    if (!approved) return;

    setSavingFinal(true);
    try {
      const finalFileName = `${(logoName || "LOGO_PATROCINADOR").toLowerCase().replace(/[^a-z0-9]/g, "_")}_1080.png`;
      const file = dataUrlToFile(approved.dataUrl, finalFileName);

      await onApproveAndSave({
        file,
        nome: logoName.trim().toUpperCase() || "PATROCINADOR",
        programaIds: selectedPrograms,
        dataFinal: expirationDate,
        version: approved.id,
      });

      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || "Erro ao salvar a logo.");
    } finally {
      setSavingFinal(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        hideCloseButton
        className="max-w-3xl w-full p-0 overflow-hidden border border-slate-200/90 rounded-3xl bg-white shadow-2xl"
        style={{ maxHeight: "92vh" }}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-[#001738] to-[#002b66] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-300">
              <Sparkles size={18} />
            </div>
            <div>
              <DialogTitle className="text-sm font-black uppercase tracking-wider text-white m-0">
                Transformação Automática de Logo
              </DialogTitle>
              <DialogDescription className="text-xs text-blue-200/80 m-0">
                {step === "preview"
                  ? "Logo flat branca #FFFFFF • PNG 1080×1080 • Fundo transparente"
                  : "Vincule a logo aprovada aos programas da emissora"}
              </DialogDescription>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Fechar"
            type="button"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto max-h-[calc(92vh-130px)]">
          {errorMessage && (
            <div className="mb-4 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
              <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
              <div className="flex-1 font-medium">{errorMessage}</div>
            </div>
          )}

          {/* STEP 1: PREVIEW & RETRY */}
          {step === "preview" && (
            <div className="space-y-6">
              {/* Two independently processed options; never fabricate a second identical image. */}
              {loading?<div className="h-52 flex flex-col justify-center items-center gap-2 text-slate-600"><Loader2 className="animate-spin"/>Preparando versões… {progress}%</div>:<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {versions.filter(v=>v.id!=='original').slice(-2).map(ver=><button key={ver.id} type="button" onClick={()=>setActiveVersionId(ver.id)} aria-pressed={activeVersionId===ver.id} className={`rounded-xl border-2 p-3 text-left ${activeVersionId===ver.id?'border-[#0055ff] bg-blue-50':'border-slate-200'}`}><span className="flex items-center gap-2 text-xs font-bold mb-2">{activeVersionId===ver.id&&<Check size={15}/>} {ver.name}</span><div className="aspect-square bg-[#0f172a] rounded-lg flex items-center justify-center"><img className="w-full h-full object-contain" src={ver.dataUrl} alt={ver.name}/></div></button>)}
              </div>}
              {!loading&&versions.filter(v=>v.id!=='original').length===1&&<p className="text-xs text-slate-500">Uma versão distinta disponível. Use Tentar outra opção para buscar uma alternativa.</p>}
              {!loading&&originalDataUrl&&<details className="text-xs text-slate-600"><summary>Comparar com a original</summary><img className="max-h-32 object-contain mt-2 bg-slate-100" src={originalDataUrl} alt="Original"/></details>}
              <p className="text-center text-[10px] font-bold text-slate-600">1080 × 1080 • PNG • FUNDO TRANSPARENTE</p>
              {/* Action Buttons: [ ✓ APROVAR ] and [ ↻ TENTAR OUTRA OPÇÃO ] */}
              <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleTryAnother}
                  disabled={loading}
                  className="w-full sm:w-auto min-w-[190px] h-11 px-6 rounded-full font-black text-xs uppercase tracking-wider border-2 border-slate-300 bg-white hover:bg-slate-50 hover:border-[#0055ff] text-[#002132] transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  <RotateCw size={14} className={loading ? "animate-spin" : ""} />
                  Tentar Outra Opção
                </button>

                <button
                  type="button"
                  onClick={handleApprove}
                  disabled={loading || savingFinal || transformFailed || !currentVersion || currentVersion.id === "original"}
                  title={transformFailed ? "O ajuste falhou. Tente outra opção antes de aprovar." : "Aprovar"}

                  className="w-full sm:w-auto min-w-[190px] h-11 px-8 rounded-full font-black text-xs uppercase tracking-wider text-white transition-all duration-200 hover:brightness-110 active:scale-95 flex items-center justify-center gap-2 shadow-[0_4px_16px_rgba(0,85,255,0.35)] disabled:opacity-50 cursor-pointer"
                  style={{ backgroundColor: "#0055ff" }}
                >
                  <Check size={15} strokeWidth={3} /> Aprovar
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: SELECIONE O PROGRAMA */}
          {step === "select_program" && (
            <div className="space-y-6 animate-fade-in">
              <div className="text-center pb-2">
                <h3 className="text-base font-black uppercase tracking-wider text-[#002132]">
                  SELECIONE O PROGRAMA
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Vincule a logo aprovada ao(s) programa(s) desejados ou defina como exibição geral.
                </p>
              </div>

              {/* Logo Details Overview */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center gap-4">
                <div className="w-16 h-16 rounded-xl bg-[#0f172a] p-2 flex items-center justify-center shrink-0 border border-slate-800">
                  <img
                    src={currentVersion?.dataUrl}
                    alt="Logo Aprovada"
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Nome do Patrocinador *
                    </label>
                    <input
                      type="text"
                      value={logoName}
                      onChange={(e) => setLogoName(e.target.value)}
                      placeholder="Ex: COCA COLA"
                      className="w-full px-3.5 py-1.5 text-xs font-bold uppercase rounded-full bg-white border border-slate-200 text-[#002132] focus:border-[#0055ff] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Data de Expiração *
                    </label>
                    <DateInput
                                          value={expirationDate}
                      onChange={(e) => setExpirationDate(e.target.value)}
                      className="w-full px-3.5 py-1.5 text-xs font-bold rounded-full bg-white border border-slate-200 text-[#002132] focus:border-[#0055ff] outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Program Selection Cards Grid */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                    Programas Disponíveis
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedPrograms(programas.map((p) => p.id))}
                      className="text-[11px] font-bold text-[#0055ff] hover:underline"
                    >
                      Todos
                    </button>
                    <span className="text-slate-300">•</span>
                    <button
                      type="button"
                      onClick={() => setSelectedPrograms(["__none__"])}
                      className="text-[11px] font-bold text-slate-500 hover:text-slate-800"
                    >
                      Apenas Geral
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto p-1">
                  {/* Geral / Sem Programa Card */}
                  <div
                    onClick={() => handleToggleProgram("__none__")}
                    className={`p-3 rounded-2xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                      selectedPrograms.includes("__none__")
                        ? "border-[#0055ff] bg-blue-50/60 shadow-xs"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="truncate">
                      <span className="text-xs font-black uppercase text-[#002132] block truncate">
                        [ SEM PROGRAMA ]
                      </span>
                      <span className="text-[10px] text-slate-400 font-medium">Exibição contínua geral</span>
                    </div>
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                        selectedPrograms.includes("__none__")
                          ? "bg-[#0055ff] border-[#0055ff] text-white"
                          : "border-slate-300"
                      }`}
                    >
                      {selectedPrograms.includes("__none__") && <Check size={12} strokeWidth={3} />}
                    </div>
                  </div>

                  {/* Available Station Programs */}
                  {programas.map((prog, idx) => {
                    const isSelected = selectedPrograms.includes(prog.id);
                    return (
                      <div
                        key={prog.id}
                        onClick={() => handleToggleProgram(prog.id)}
                        className={`p-3 rounded-2xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                          isSelected
                            ? "border-[#0055ff] bg-blue-50/60 shadow-xs"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                      >
                        <div className="truncate pr-2">
                          <span className="text-xs font-black uppercase text-[#002132] block truncate">
                            [ {prog.nome.toUpperCase()} ]
                          </span>
                          <span className="text-[10px] text-slate-400 font-medium truncate block">
                            {prog.estudio || "Estúdio FM"}
                          </span>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                            isSelected
                              ? "bg-[#0055ff] border-[#0055ff] text-white"
                              : "border-slate-300"
                          }`}
                        >
                          {isSelected && <Check size={12} strokeWidth={3} />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Actions for Step 2 */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStep("preview")}
                  className="px-5 py-2.5 rounded-full text-xs font-bold text-slate-600 hover:text-slate-900 transition-colors"
                >
                  ← Voltar para Prévia
                </button>

                <button
                  type="button"
                  onClick={handleFinish}
                  disabled={savingFinal}
                  className="h-11 px-8 rounded-full font-black text-xs uppercase tracking-wider text-white transition-all duration-200 hover:brightness-110 active:scale-95 flex items-center justify-center gap-2 shadow-[0_4px_16px_rgba(0,85,255,0.35)] disabled:opacity-50 cursor-pointer"
                  style={{ backgroundColor: "#0055ff" }}
                >
                  {savingFinal ? (
                    <>
                      <Loader2 size={15} className="animate-spin" /> Salvando...
                    </>
                  ) : (
                    <>
                      <Check size={16} strokeWidth={3} /> Salvar e Concluir
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
