import { curiosityState } from "@/lib/curiosityState";
import { mergeCuriosityRows } from "@/lib/mergeCuriosity";
// HOUSEMIX_PENDING_20261204
import { withLocalMusicHistory, readCachedMusicHistory, cacheMusicHistory, MUSIC_JOURNAL_CHANGED } from "@/lib/musicOfflineJournal";
// HOUSEMIX_MUSIC_AUTHORITY_20261203
import { mergeUserDashboardItems } from "@/lib/userSettings";
import { CURIOSITY_TTL_MS } from "@/lib/musicTrackUpdate";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { Sparkles, Loader2, Trash2, RefreshCw, Ban, Save, Send, Music, Search, X, AlertTriangle, CheckCircle2, HelpCircle, Plus, Download, Upload, ImagePlus, Settings } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import BlockedArtSlot from "@/components/BlockedArtSlot";
import BlockedMusicWindow, { type Cleaning } from "@/components/BlockedMusicWindow";
import { localStation } from "@/lib/localSupabase";
import { localBlockedDefaults, localMusicCall } from "@/lib/localMusicTables";
import { createLocalCuriosityImport, prepareLocalCuriosityImport } from "@/lib/localCuriosityImport";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { normalizeMusicExceptionTerm, formatMusicExceptionTerms, splitMusicExceptionTerms, MUSIC_EXCEPTIONS_CHANGED, fetchAllMusicExceptions, invalidateMusicExceptionsCache, includePendingMusicExceptions, matchesMusicException, queueMusicExceptionTerms, readCachedMusicExceptions, storeCachedMusicExceptions, syncQueuedMusicExceptionTerms } from "@/lib/musicExceptions";
import { parseCuriositySheet, importTrackKey, retryCuriosity, confirmedBatches } from "@/lib/curiosityImport";
import { fetchAllInfomusic } from "@/lib/missingCuriosities";
import { latestValidPlays, musicKey, validMusic } from "@/lib/musicAuthority";

interface InfoMusicRow {
  id: string;
  artista: string;
  musica: string;
  curiosidade: string;
  deezer_artist_img?: string;
  created_at: string;
  expires_at: string;
}

interface HistoryRow {
  id: string;
  artista: string;
  musica: string;
  created_at: string;
  dia: string;
  horario: string;
  curiosidade?: string;
}

const PAGE_SIZE = 50;
const HARD_CAP = 50;

async function loadCuriosityCatalog(_userId: string): Promise<InfoMusicRow[]> {
  try {
    const shared=await fetchAllInfomusic<InfoMusicRow>(async(from,to)=>{
      const result=await (supabase.from("music_curiosity_catalog" as any) as any).select("*").order("created_at",{ascending:false}).order("id",{ascending:false}).range(from,to);
      if(result.error)throw result.error;
      return {data:(result.data||[]).map((row:any)=>({...row,id:"shared:"+row.id,expires_at:""})),error:null};
    });
    return shared;
  }catch(error){
    console.warn("[InfoMusic] Migration do catalogo compartilhado ainda indisponivel",error);
    const all=await fetchAllInfomusic<InfoMusicRow>(async(from,to)=>{
      const r=await supabase.from("infomusic").select("*").neq("curiosidade","").order("created_at",{ascending:false}).order("id",{ascending:false}).range(from,to);if(r.error)throw r.error;return r;
    });
    const seen=new Set<string>();return all.filter(r=>{const k=musicKey(r.artista,r.musica);if(!r.curiosidade?.trim()||seen.has(k))return false;seen.add(k);return true;});
  }
}

const Highlight = ({ text, term }: { text: string; term: string }) => {
  if (!term.trim()) return <>{text}</>;
  const parts = text.split(new RegExp(`(${term})`, "gi"));
  return (
    <>
      {parts.map((p, i) =>
        p.toLowerCase() === term.toLowerCase() ? (
          <mark key={i} className="bg-yellow-200 text-black px-0.5 rounded">
            {p}
          </mark>
        ) : (
          p
        )
      )}
    </>
  );
};

export default function InfoMusicSection({ music, effectiveUserId, curiosidade, setCuriosidade, manualCuriosityRef }: any) {
  const { user } = useAuth();
  const [isOpen, setIsOpen] = useState(false); // Forced closed by default per user request
  const [rows, setRows] = useState<InfoMusicRow[]>([]);
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [playedCatalog,setPlayedCatalog]=useState<HistoryRow[]>([]);
  const playedCatalogRef=useRef<{owner:string;latest:string;rows:Map<string,HistoryRow>}|null>(null);
  const authorityLoadRevision=useRef(0);
  const [loading, setLoading] = useState(true);
  const [testArtista, setTestArtista] = useState("");
  const [testMusica, setTestMusica] = useState("");
  const [testing, setTesting] = useState(false);
  const [excecoes, setExcecoes] = useState<any[]>([]);
  const [defaultCapaUrl, setDefaultCapaUrl] = useState<string | null>(null);
  const [defaultArtistaUrl, setDefaultArtistaUrl] = useState<string | null>(null);

  const [savingExcecoes, setSavingExcecoes] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [togglingAi, setTogglingAi] = useState(false);
  const [lastManualId, setLastManualId] = useState<string | null>(null);
  const [monthlyQuota, setMonthlyQuota] = useState({ count: 0, limit: 20 });
  const [fetchSpeed, setFetchSpeed] = useState(10); // Velocidade padrão: 10 requisições por minuto (1 a cada 6s)
  const lastFetchTimeRef = useRef<number>(0);
  const [nowPlaying, setNowPlaying] = useState<{ musica: string; artista: string; capa: string; curiosity?: string } | null>(null);
  const [lastTrackKey, setLastTrackKey] = useState<string>("");
  const [manualCuriosityText, setManualCuriosityText] = useState("");
  const [savingManualCuriosity, setSavingManualCuriosity] = useState(false);
  const [blockDialog, setBlockDialog] = useState(false);
  const [blockTerms, setBlockTerms] = useState("");
  const [blockDirty, setBlockDirty] = useState(false);
  useEffect(()=>{ if(blockDialog && !blockDirty) setBlockTerms(formatMusicExceptionTerms(excecoes)); },[blockDialog,blockDirty,excecoes]);
  const [blockSaving, setBlockSaving] = useState(false);
  const exceptionsLoadRevision = useRef(0);
  const [showManualForm, setShowManualForm] = useState(false);
  const curiosityFetchKeyRef = useRef<string>("");
  const [xmlTelemetry, setXmlTelemetry] = useState<{ source: "manual" | "ai" | "none"; text: string; until?: string }>({ source: "none", text: "" });
  const [xmlCheck, setXmlCheck] = useState<{ status: "idle" | "checking" | "ok" | "diverge" | "error"; xmlText: string; checkedAt: number; error?: string }>({ status: "idle", xmlText: "", checkedAt: 0 });
  
  const [newExcecao, setNewExcecao] = useState("");
  const [newExcecaoCapa, setNewExcecaoCapa] = useState("");
  const [newExcecaoFundo, setNewExcecaoFundo] = useState("");
  const [uploadProgress, setUploadProgress] = useState<{ active: boolean; stage: string; percent: number }>({ active: false, stage: "", percent: 0 });
  const [editMusic, setEditMusic] = useState<any | null>(null);
  const [curiosidadeText, setCuriosidadeText] = useState("");
  const [search, setSearch] = useState("");
  const [filterField, setFilterField] = useState<"all" | "artista" | "musica" | "curiosidade" | "sem_curiosidade">("all");
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [importingXlsx, setImportingXlsx] = useState(false);
  const importBusyRef=useRef(false);
  const [importProgress,setImportProgress]=useState("");
  const [importComplete,setImportComplete]=useState<number|null>(null);
  const [catalogReadyOwner,setCatalogReadyOwner]=useState("");
  const [catalogError,setCatalogError]=useState(false);
  const [importSummary, setImportSummary] = useState<{ filled: number; inserted: number; overwritten: number; notFound: string[] } | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [fetchingIds, setFetchingIds] = useState<string[]>([]);
  const isFetchingRef = useRef(false);
  const [allCuriosities, setAllCuriosities] = useState<InfoMusicRow[]>([]);
  const [loadingAllCuriosities, setLoadingAllCuriosities] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);
  const importNoCuriosityRef = useRef<HTMLInputElement | null>(null);
  const [readingExcel, setReadingExcel] = useState(false);

  // Efeito para busca automática sequencial
  useEffect(() => {
    if (!aiEnabled || isFetchingRef.current || !user || localStation()) return;
    
    // Controle de velocidade: verifica se passou tempo suficiente desde a última requisição
    const now = Date.now();
    const minInterval = (60 / fetchSpeed) * 1000;
    if (now - lastFetchTimeRef.current < minInterval) {
      const timer = setTimeout(() => {
        load(); // Trigger a re-render to re-run the effect
      }, minInterval - (now - lastFetchTimeRef.current));
      return () => clearTimeout(timer);
    }

    const exceptionsArray = [...excecoes.map(e => e.termo?.toLowerCase()).filter(Boolean), "break"];
    
    const noCuriosity = rows
      .filter(r => !r.curiosidade || !r.curiosidade.trim())
      .filter(r => !fetchingIds.includes(r.id))
      .filter(r => {
        const artistaLower = r.artista.toLowerCase();
        const musicaLower = r.musica.toLowerCase();
        return !exceptionsArray.some(exc => artistaLower.includes(exc) || musicaLower.includes(exc));
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    if (noCuriosity.length === 0) return;

    const target = noCuriosity[0];
    
    const fetchAiCuriosity = async () => {
      isFetchingRef.current = true;
      lastFetchTimeRef.current = Date.now();
      setFetchingIds(prev => [...prev, target.id]);
      
      try {
        const { data, error } = await supabase.functions.invoke("get-music-curiosity", {
          body: { artista: target.artista, musica: target.musica, userId: user.id }
        });

        if (error || !data?.curiosidade) {
          console.warn("Retorno inválido ou pulado pela função:", data);
          throw new Error(data?.reason || "Falha na busca");
        }

        const expiresAt = new Date();
        expiresAt.setMonth(expiresAt.getMonth() + 6);

        const { error: updateError } = await supabase
          .from("infomusic")
          .update({ 
            curiosidade: data.curiosidade.trim(), 
            expires_at: expiresAt.toISOString() 
          })
          .eq("id", target.id);

        if (updateError) throw updateError;
        
        // Atualiza o estado local para mover a música de lista
        setRows(prev => prev.map(r => 
          r.id === target.id ? { ...r, curiosidade: data.curiosidade.trim() } : r
        ));
        
        // Atualiza a lista completa de curiosidades também
        setAllCuriosities(prev => [
          { ...target, curiosidade: data.curiosidade.trim() },
          ...prev
        ]);

        
      } catch (e) {
        if (e instanceof Error && e.message === "monthly_quota_exceeded") {
          setAiEnabled(false);
        } else if (e instanceof Error && e.message === "ai_disabled") {
          setAiEnabled(false);
        }
        console.error("Erro na busca automática:", e);
      } finally {
        setFetchingIds(prev => prev.filter(id => id !== target.id));
        isFetchingRef.current = false;
      }
    };

    fetchAiCuriosity();
  }, [aiEnabled, rows, fetchingIds, user, fetchSpeed]);


  const trackKey = (r: { artista?: string | null; musica?: string | null }) => importTrackKey(r.artista,r.musica);
  const load = async (append = false) => {
    if(!user||importBusyRef.current)return;
    const owner=effectiveUserId||user.id, revision=++authorityLoadRevision.current;
    setCatalogError(false);if(!append)setLoading(true);else setLoadingMore(true);
    setHistoryRows(latestValidPlays(withLocalMusicHistory(owner,readCachedMusicHistory(owner)),readCachedMusicExceptions(owner),50));
    try{
      const terms=includePendingMusicExceptions(owner,await fetchAllMusicExceptions(owner).catch(()=>readCachedMusicExceptions(owner)));
      const raw:HistoryRow[]=[];let latest:HistoryRow[]=[];
      for(let offset=0;;offset+=100){
        const r=await supabase.from("musicas_tocadas").select("*").eq("user_id",owner).order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+99);
        if(r.error)throw r.error;
        raw.push(...(r.data||[]));latest=latestValidPlays(raw,terms,50);
        if(revision!==authorityLoadRevision.current)return;
        if(latest.length===50||(r.data||[]).length<100)break;
      }
      cacheMusicHistory(owner,latest);
      setHistoryRows(latestValidPlays(withLocalMusicHistory(owner,latest),terms,50));
      const previous=playedCatalogRef.current?.owner===owner?playedCatalogRef.current:null;
      const catalog=new Map(previous?.rows||[]);
      let newest=previous?.latest||"";
      for(let offset=0;;offset+=500){
        let query=supabase.from("musicas_tocadas").select("*").eq("user_id",owner);
        if(previous?.latest)query=query.gte("created_at",previous.latest);
        const page=await query.order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+499);
        if(page.error)throw page.error;
        if(revision!==authorityLoadRevision.current)return;
        for(const row of page.data||[]){const key=musicKey(row.artista,row.musica);const old=catalog.get(key);if(!old||row.created_at>old.created_at)catalog.set(key,row);if(row.created_at>newest)newest=row.created_at;}
        if((page.data||[]).length<500)break;
      }
      playedCatalogRef.current={owner,latest:newest,rows:catalog};
      const currentRows=await fetchAllInfomusic<InfoMusicRow>(async(from,to)=>{
        const r=await supabase.from("infomusic").select("*").eq("user_id",owner).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from,to);if(r.error)throw r.error;return r;
      });
      const shared=await loadCuriosityCatalog(owner);
      if(revision!==authorityLoadRevision.current)return;
      const known=new Map(shared.map(r=>[musicKey(r.artista,r.musica),r.curiosidade]));
      setPlayedCatalog([...catalog.values()]);setRows(currentRows);setTotalCount(currentRows.length);setAllCuriosities(mergeCuriosityRows(shared,currentRows,true));setCatalogReadyOwner(owner);
      const confirmed=latest.map(r=>({...r,curiosidade:known.get(musicKey(r.artista,r.musica))||""}));
      cacheMusicHistory(owner,confirmed);
      setHistoryRows(latestValidPlays(withLocalMusicHistory(owner,confirmed),terms,50).map(r=>({...r,curiosidade:known.get(musicKey(r.artista,r.musica))||""})));
    }catch(e){if(revision===authorityLoadRevision.current)setCatalogError(true);console.warn("[InfoMusic] authoritative load failed",e);}
    finally{if(revision===authorityLoadRevision.current){setLoading(false);setLoadingMore(false);}}
  };

  const loadExcecoes = async () => {
    if (!user) return;
    const revision = ++exceptionsLoadRevision.current;
    const owner = effectiveUserId || user.id;
    setLoadingAllCuriosities(true);
    const [settingsRes, exceptionsRes, curiositiesRes] = await Promise.all([
      supabase.from("user_settings").select("*").eq("user_id", owner).maybeSingle(),
      fetchAllMusicExceptions(owner).then(data=>({data,error:null})).catch(error=>({data:null,error})),
      loadCuriosityCatalog(owner).catch(error => {
        console.warn("[InfoMusic] Failed to load curiosity catalog:", error);
        return null;
      }),
    ]);
    if (revision === exceptionsLoadRevision.current) {
      const exceptions = exceptionsRes.error ? readCachedMusicExceptions(owner) : (exceptionsRes.data || []);
      // The station's database may still be answering its first request: the list is asked again, never left empty.
      if (exceptionsRes.error && localStation()) setTimeout(() => { if (revision === exceptionsLoadRevision.current) void loadExcecoes(); }, 3000);
      if (!exceptionsRes.error) storeCachedMusicExceptions(owner, exceptions);
      setExcecoes(includePendingMusicExceptions(owner, exceptions));
    }
    if (revision !== exceptionsLoadRevision.current) return;
    // The complete catalog is published only by load().
    setLoadingAllCuriosities(false);

    const data = settingsRes.data as any;
    const local = localStation() ? await localBlockedDefaults().catch(() => null) : null;
    setDefaultCapaUrl(local?.cover || data?.infomusic_excecoes_capa_url || null);
    setDefaultArtistaUrl(local?.artist || data?.infomusic_excecoes_artista_url || null);
    setAiEnabled(data?.infomusic_ai_enabled !== false);

    setMonthlyQuota(prev => ({ ...prev, count: data?.infomusic_ai_monthly_count || 0 }));
    setLastManualId(data?.last_manual_curiosity_id || null);
    
  };

  /** Faz upload de uma imagem e devolve a URL pública */
  const uploadExcecaoImage = async (file: File, prefix: string): Promise<string | null> => {
    if (!user) return null;
    const ext = (file.name.split(".").pop() || "png").toLowerCase();
    const path = `${user.id}/${prefix}-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("xml-files").upload(path, file, { upsert: true });
    if (upErr) throw upErr;
    const { data } = supabase.storage.from("xml-files").getPublicUrl(path);
    return data.publicUrl;
  };

  const pickImage = (onPick: (file: File) => void) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = (e: any) => {
      const file = e.target.files?.[0];
      if (file) onPick(file);
    };
    input.click();
  };

  /** Salva a imagem geral da lista de BLOQUEADAS (vale para todos os termos sem imagem própria) */
  const saveDefaultExcecaoImage = async (kind: "capa" | "artista", file: File) => {
    if (!user) return;
    try {
      const url = await uploadExcecaoImage(file, `excecao-geral-${kind}`);
      if (!url) return;
      const column = kind === "capa" ? "infomusic_excecoes_capa_url" : "infomusic_excecoes_artista_url";
      const { error } = localStation() ? await localMusicCall("save-blocked-images", { term: null, [kind === "capa" ? "cover" : "artist"]: url }).then(() => ({ error: null })) : await supabase
        .from("user_settings")
        .upsert({ user_id: user.id, [column]: url } as any, { onConflict: "user_id" });
      if (error) throw error;
      if (kind === "capa") setDefaultCapaUrl(url); else setDefaultArtistaUrl(url);
      try {
        invalidateMusicExceptionsCache(effectiveUserId || user.id);
      } catch {}
      toast.success(kind === "capa" ? "Capa padrão salva!" : "Artista padrão salvo!");
    } catch (e) {
      console.error(e);
      toast.error("Erro no upload da imagem geral");
    }
  };

  const clearDefaultExcecaoImage = async (kind: "capa" | "artista") => {
    if (!user) return;
    const column = kind === "capa" ? "infomusic_excecoes_capa_url" : "infomusic_excecoes_artista_url";
    const { error } = localStation() ? await localMusicCall("save-blocked-images", { term: null, [kind === "capa" ? "cover" : "artist"]: null }).then(() => ({ error: null }), error => ({ error })) : await supabase
      .from("user_settings")
      .upsert({ user_id: user.id, [column]: null } as any, { onConflict: "user_id" });
    if (error) { toast.error("Erro ao remover imagem"); return; }
    if (kind === "capa") setDefaultCapaUrl(null); else setDefaultArtistaUrl(null);
    try {
      invalidateMusicExceptionsCache(effectiveUserId || user.id);
    } catch {}
    toast.success("Imagem padrão removida");
  };



  // Live card has one source: the station's current state supplied by MusicaNoAr.
  useEffect(()=>{
    const owner=effectiveUserId||user?.id||"";
    const terms=includePendingMusicExceptions(owner,[...readCachedMusicExceptions(owner),...excecoes]);
    if(!music||!validMusic(music.titulo,music.artista,terms)){setNowPlaying(null);return;}
    setNowPlaying({musica:music.titulo,artista:music.artista,capa:music.capa||"",curiosity:curiosidade||""});
  },[music?.titulo,music?.artista,music?.capa,curiosidade,excecoes,effectiveUserId,user?.id]);
  useEffect(()=>{
    if(!user)return;
    const owner=effectiveUserId||user.id;
    setPlayedCatalog([]);setRows([]);setAllCuriosities([]);setCatalogReadyOwner("");setCatalogError(false);
    let timer:ReturnType<typeof setTimeout>|undefined;
    const schedule=()=>{if(importBusyRef.current)return;clearTimeout(timer);timer=setTimeout(()=>{if(!importBusyRef.current)void load();},400);};
    const localHistoryChanged=()=>{setHistoryRows(latestValidPlays(withLocalMusicHistory(owner,readCachedMusicHistory(owner)),readCachedMusicExceptions(owner),50));};
    window.addEventListener(MUSIC_JOURNAL_CHANGED,localHistoryChanged);
    void load();void loadExcecoes();
    const channel=supabase.channel("info-music-authority-"+owner)
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"musicas_tocadas",filter:"user_id=eq."+owner},schedule)
      .on("postgres_changes",{event:"*",schema:"public",table:"infomusic",filter:"user_id=eq."+owner},schedule)
      .on("postgres_changes",{event:"*",schema:"public",table:"infomusic_excecoes",filter:"user_id=eq."+owner},()=>{void loadExcecoes();schedule();})
      .subscribe();
    // Realtime (INSERT/edits) and the track-change effect reload at once; this is only
    // a repair pass for lost events. Each pass re-reads the whole catalog (~130 KB).
    const fallback=setInterval(schedule,5*60_000);
    return()=>{authorityLoadRevision.current++;clearTimeout(timer);clearInterval(fallback);window.removeEventListener(MUSIC_JOURNAL_CHANGED,localHistoryChanged);void supabase.removeChannel(channel);};
  },[user?.id,effectiveUserId]);
  useEffect(()=>{if(music?.titulo||music?.artista){const t=setTimeout(()=>void load(),750);return()=>clearTimeout(t);}},[music?.titulo,music?.artista]);

  // Exact songs blocked by the cleaning robot leave every list, like the registered words.
  const [cleaned, setCleaned] = useState<Cleaning | null>(null);
  const [cleaningOpen, setCleaningOpen] = useState(false);
  const loadCleaned = () => { if (localStation()) void localMusicCall("cleaning").then(value => setCleaned(value as Cleaning)).catch(() => {}); };
  useEffect(() => { loadCleaned(); const timer = setInterval(loadCleaned, 120_000); return () => clearInterval(timer); }, []);
  const robotSongs = useMemo(() => (cleaned?.rows ?? []).filter(row => row.verdict === "bloqueada"), [cleaned]);
  const robotBlocked = useMemo(() => new Set((cleaned?.rows ?? []).filter(row => row.verdict === "bloqueada").map(row => row.artist_key + "\n" + row.title_key)), [cleaned]);
  const isRobotBlocked = (artist: unknown, title: unknown) => { const plain = (value: unknown) => String(value ?? "").normalize("NFC").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " "); return robotBlocked.has(plain(artist) + "\n" + plain(title)); };
  const doubts = cleaned?.rows.filter(row => row.verdict === "duvida").length ?? 0;

  const catalogReady=catalogReadyOwner===(effectiveUserId||user?.id||"")&&!!catalogReadyOwner;
  const pendingCuriosityRows = useMemo(() => {
    if(!catalogReady)return [];
    const known = new Set([...rows, ...allCuriosities].filter(r => r.curiosidade?.trim()).map(trackKey));
    const pending = new Map<string, InfoMusicRow>();
    for (const r of [...rows, ...playedCatalog.map(h => ({ ...h, id: "history:" + h.id, curiosidade: h.curiosidade || "", expires_at: "" }))]) {
      const key = trackKey(r);
      if (!validMusic(r.musica,r.artista,excecoes) || isRobotBlocked(r.artista,r.musica) || known.has(key) || pending.has(key)) continue;
      pending.set(key, r);
    }
    return Array.from(pending.values());
  }, [rows, playedCatalog, allCuriosities, excecoes,catalogReady,robotBlocked]);

  const filteredHistoryRows = useMemo(() => {
    let list = historyRows.filter(r => !matchesMusicException(excecoes, r.artista, r.musica) && !isRobotBlocked(r.artista, r.musica));
    if (filterField === "sem_curiosidade") {
      list = list.filter(r => !r.curiosidade || !r.curiosidade.trim());
    } else if (filterField === "artista") {
      list = list.filter(r => r.curiosidade && r.curiosidade.trim());
    }
    if (!search.trim()) return list;
    const s = search.toLowerCase();
    return list.filter(r => 
      r.artista.toLowerCase().includes(s) || 
      r.musica.toLowerCase().includes(s) || 
      (r.curiosidade || "").toLowerCase().includes(s)
    );
  }, [historyRows, search, filterField, excecoes, robotBlocked]);

  const filteredRows = useMemo(() => {
    let list = rows;
    if (filterField === "sem_curiosidade") {
      list = list.filter(r => !r.curiosidade || !r.curiosidade.trim());
    } else if (filterField === "artista") {
      list = list.filter(r => r.curiosidade && r.curiosidade.trim());
    }
    if (!search.trim()) return list;
    const s = search.toLowerCase();
    return list.filter(r => 
      r.artista.toLowerCase().includes(s) || 
      r.musica.toLowerCase().includes(s) || 
      (r.curiosidade || "").toLowerCase().includes(s)
    );
  }, [rows, search, filterField]);

  const handleSaveCuriosity = async () => {
    if (!editMusic || !curiosidadeText.trim() || !user) return;
    try {
      const expiresAt = new Date();
      expiresAt.setMonth(expiresAt.getMonth() + 6);
      
      const payload = { curiosidade: curiosidadeText.trim(), expires_at: expiresAt.toISOString() };
      const owner=effectiveUserId||user.id;
      const existing=rows.find(r=>trackKey(r)===trackKey(editMusic));
      const {data:confirmed,error}=existing
        ? await supabase.from("infomusic").update(payload).eq("user_id",owner).eq("id",existing.id).select("*").single()
        : await supabase.from("infomusic").insert({...payload,user_id:owner,artista:editMusic.artista,musica:editMusic.musica}).select("*").single();
      if (error) throw error;
      if(!confirmed||confirmed.user_id!==owner||confirmed.curiosidade!==payload.curiosidade)throw Error("Gravação não confirmada");
      ++authorityLoadRevision.current;
      setRows(old=>mergeCuriosityRows(old,[confirmed]));setAllCuriosities(old=>mergeCuriosityRows(old,[confirmed],true));
      toast.success("Curiosidade salva!");
      setEditMusic(null);
      setCuriosidadeText("");
      await Promise.all([load(), loadExcecoes()]);

    } catch (e) {
      console.error("[InfoMusic] gravação manual",e);
      toast.error("Não foi possível gravar a curiosidade. O registro não foi confirmado pelo banco.");
    }
  };

  const exportSemCuriosidadesExcel = async () => {
    try {
      setExportingXlsx(true);
      const semCuriosidade = pendingCuriosityRows;
      
      const data = semCuriosidade.map(r => ({
        "ARTISTA": r.artista,
        "MUSICA": r.musica,
        "CURIOSIDADE": ""
      }));

      const XLSX = await import("xlsx");
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Sem Curiosidades");
      XLSX.writeFile(wb, "musicas_sem_curiosidades.xlsx");
      toast.success("Excel exportado com sucesso!");
    } catch (e) {
      toast.error("Erro ao exportar Excel");
    } finally {
      setExportingXlsx(false);
    }
  };

  const handleImportExcelNoCuriosity = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file=e.target.files?.[0];if(!file||!user||importBusyRef.current)return;
    const owner=effectiveUserId||user.id;importBusyRef.current=true;++authorityLoadRevision.current;setReadingExcel(true);setImportProgress('Lendo planilha…');
    let done=0;let total=0;
    const confirm=(records:InfoMusicRow[])=>{if(!records.length)return;setRows(old=>mergeCuriosityRows(old,records));setAllCuriosities(old=>mergeCuriosityRows(old,records,true));};
    try{
      const XLSX=await import('xlsx');const wb=XLSX.read(await file.arrayBuffer(),{type:'array'});const sheet=wb.Sheets[wb.SheetNames[0]];if(!sheet)throw Error('Planilha vazia');
      const {items}=parseCuriositySheet(XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:''}));if(!items.length){toast.info('Nenhuma curiosidade válida encontrada.');return;}
      if(localStation()){
        const job=createLocalCuriosityImport(prepareLocalCuriosityImport(XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:''})).rows);
        const progress=()=>{const state=job.status();done=state.inserted;setImportProgress(`Importando ${state.processed} de ${state.total}…`);};progress();
        await job.run(batch=>localMusicCall('import-curiosities',batch),progress);
        setImportComplete(job.status().inserted);setImportProgress('');return;
      }
      const existing=await fetchAllInfomusic<InfoMusicRow>(async(from,to)=>{const r=await supabase.from('infomusic').select('*').eq('user_id',owner).order('created_at',{ascending:false}).order('id',{ascending:false}).range(from,to);if(r.error)throw r.error;return r;},500);
      const shared=await loadCuriosityCatalog(owner);const known=new Set([...existing,...shared].filter(r=>r.curiosidade?.trim()).map(r=>importTrackKey(r.artista,r.musica)));
      const byKey=new Map<string,InfoMusicRow>();for(const row of existing){const key=importTrackKey(row.artista,row.musica);if(!byKey.has(key))byKey.set(key,row);}
      const expires=new Date();expires.setMonth(expires.getMonth()+6);const expires_at=expires.toISOString();const pending=items.filter(i=>!known.has(importTrackKey(i.artista,i.musica)));total=pending.length;
      const progress=()=>setImportProgress(`Importando ${done} de ${total}…`);progress();
      // Probe the first write before submitting hundreds. Existing rows use conditional UPDATE, new rows stable UUIDs.
      const newRows: Array<{id:string;user_id:string;artista:string;musica:string;curiosidade:string;expires_at:string}>=[];
      const updates:Array<{row:InfoMusicRow;item:typeof items[number]}>=[];
      for(const item of pending){const k=importTrackKey(item.artista,item.musica),row=byKey.get(k);if(row){updates.push({row,item});continue;}const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([owner,k]))));digest[6]=(digest[6]&15)|80;digest[8]=(digest[8]&63)|128;const h=Array.from(digest.slice(0,16),v=>v.toString(16).padStart(2,'0')).join('');newRows.push({...item,id:[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20,32)].join('-'),user_id:owner,expires_at});}
      const writeBatch=async(batch:typeof newRows)=>{const {error}=await supabase.from('infomusic').upsert(batch,{onConflict:'id',ignoreDuplicates:true});if(error)throw error;const r=await supabase.from('infomusic').select('*').eq('user_id',owner).in('id',batch.map(x=>x.id));if(r.error)throw r.error;const confirmed=(r.data||[]).filter(row=>row.curiosidade?.trim());confirm(confirmed);const ids=new Set(confirmed.map(x=>x.id));if(batch.some(x=>!ids.has(x.id)))throw Object.assign(Error('Gravação não confirmada'),{rowSpecific:true});};
      // First update confirms permission; on a permanent RLS error stop rather than spam requests.
      const writeUpdate=async({row,item}:typeof updates[number])=>{let q=supabase.from('infomusic').update({curiosidade:item.curiosidade,expires_at}).eq('user_id',owner).eq('id',row.id);q=row.curiosidade==null?q.is('curiosidade',null):q.eq('curiosidade',row.curiosidade);const r=await q.select('*');if(r.error)throw r.error;const confirmed=r.data?.[0]||await (async()=>{const check=await supabase.from('infomusic').select('*').eq('user_id',owner).eq('id',row.id).maybeSingle();if(check.error)throw check.error;return check.data;})();if(!confirmed?.curiosidade?.trim())throw Object.assign(Error('Gravação não autorizada ou não confirmada'),{code:'42501'});confirm([confirmed]);};
      if(updates.length){await retryCuriosity(()=>writeUpdate(updates[0]));done++;progress();updates.shift();}
      else if(newRows.length){await retryCuriosity(()=>writeBatch(newRows.slice(0,1)));done++;progress();newRows.shift();}
      const before=done;const inserted=await confirmedBatches(newRows,writeBatch,n=>{done=before+n;progress();});done=before+inserted.done;progress();
      if(inserted.interrupted)throw Error('Gravação interrompida');
      let failed=inserted.failed.length;
      for(let offset=0;offset<updates.length;offset+=6){const results=await Promise.allSettled(updates.slice(offset,offset+6).map(item=>retryCuriosity(()=>writeUpdate(item))));for(const r of results){if(r.status==='fulfilled')done++;else{failed++;console.warn('[InfoMusic] gravação pendente',r.reason);}}progress();if(results.every(r=>r.status==='rejected'))break;}
      if(failed||done!==total)throw Error('Há registros sem confirmação');
      setImportComplete(done);setImportProgress('');
    }catch(error){console.error('[InfoMusic] importação',error);toast.error(done?`Importação parcial: ${done} curiosidades cadastradas. Reimporte o arquivo para continuar.`:'Não foi possível gravar as curiosidades. Verifique a conexão e a autorização de gravação.');setImportProgress('');}
    finally{importBusyRef.current=false;setReadingExcel(false);if(importNoCuriosityRef.current)importNoCuriosityRef.current.value='';void load();void loadExcecoes();}
  };

  return (
    <div
      className="relative space-y-5 rounded-3xl p-6 transition-all"
      style={{
        backgroundColor: "#ffffff",
        border: "1px solid rgba(226, 232, 240, 0.9)",
        boxShadow: "0 4px 24px rgba(0, 0, 0, 0.03)",
      }}
    >
      <div 
        className="flex items-center justify-between mb-2 cursor-pointer group" 
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="flex items-center gap-3">
          <div className="w-1.5 h-6 bg-[#0055ff] rounded-full" />
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl flex items-center justify-center bg-blue-50">
                <Music size={18} style={{ color: "#0055ff" }} />
              </div>
              <h3 className="text-xl font-black uppercase tracking-tighter" style={{ color: "#002132" }}>
                INFO MUSIC
              </h3>
            </div>
          <div className="ml-2 transition-transform duration-200" style={{ transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M2 4L6 8L10 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
        </div>
        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          {isOpen && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-full text-black/40 hover:text-black/70 hover:bg-black/5"
              onClick={() => setIsOpen(false)}
            >
              <X size={16} />
            </Button>
          )}
        </div>
      </div>

      {isOpen && (
        <>

      {/* No Ar Agora em destaque no topo */}
      {nowPlaying && validMusic(nowPlaying.musica,nowPlaying.artista,excecoes) && (
        <div className="p-4 rounded-2xl bg-[#0055ff]/5 border border-[#0055ff]/20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative group">
              {nowPlaying.capa ? (
                <img src={nowPlaying.capa} className="w-16 h-16 rounded-lg object-cover shadow-lg" alt="Capa" />
              ) : (
                <div className="w-16 h-16 rounded-lg bg-gray-200 flex items-center justify-center">
                  <Music className="text-gray-400" size={24} />
                </div>
              )}
              <div className="absolute -top-2 -right-2 bg-red-500 text-white text-[8px] font-bold px-1.5 py-0.5 rounded-full animate-pulse">NO AR</div>
            </div>
            <div className="min-w-0">
              <h4 className="text-[10px] font-bold uppercase text-[#0055ff] tracking-widest mb-1">Tocando Agora</h4>
              <div className="font-black text-lg truncate leading-tight" style={{ color: "var(--layout-page-text, #1a1a1a)" }}>{nowPlaying.musica}</div>
              <div className="text-sm opacity-70 truncate font-medium">{nowPlaying.artista}</div>
            </div>
          </div>
          {nowPlaying.curiosity && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="hidden md:block flex-1 max-w-xl bg-white/40 p-3 rounded-lg border border-white/60 italic text-xs leading-relaxed opacity-90 shadow-sm line-clamp-2 cursor-pointer">
                    <Sparkles size={14} className="text-[#0055ff] mb-1 inline mr-2" />
                    "{nowPlaying.curiosity}"
                  </div>
                </TooltipTrigger>
                <TooltipContent className="max-w-md p-3 text-xs leading-relaxed bg-[#0A2540] text-white border-none shadow-xl z-50">
                  <div className="flex items-start gap-2">
                    <Sparkles size={14} className="text-[#0055ff] mt-0.5 shrink-0" />
                    <span>{nowPlaying.curiosity}</span>
                  </div>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
          <div className="flex items-center gap-2 flex-shrink-0">
            <Button 
              variant="ghost" 
              size="sm" 
              className="text-amber-500 hover:bg-amber-100 hover:text-amber-600 border border-amber-200"
              onClick={async () => {
                if (!user || !nowPlaying) return;
                try {
                  const { error } = await supabase.from("infomusic_excecoes").upsert({
                    user_id: (effectiveUserId || user.id),
                    termo: nowPlaying.artista
                  }, { onConflict: 'user_id,termo' });
                  
                  if (error) throw error;
                  
                  // Invalidação de cache global
                  try {
                    invalidateMusicExceptionsCache(effectiveUserId || user.id);
                  } catch (e) {
                    console.warn("Could not invalidate music exceptions cache", e);
                  }

                  loadExcecoes();
                  toast.success(`"${nowPlaying.artista}" inserido na lista de EXCEÇÕES`);
                } catch (e: any) {
                  console.error("Erro ao adicionar exceção:", e);
                  if (e.code === '23505') {
                    toast.error(`"${nowPlaying.artista}" já está na lista de bloqueadas`);
                  } else {
                    toast.error("Erro ao adicionar exceção");
                  }
                }
              }}
            >
              <Ban size={16} className="mr-2" />
              inserir essa música na lista de EXCEÇÕES
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
        {/* Coluna 1: ULTIMAS TOCADAS */}
        <div className="space-y-3 flex flex-col h-[500px]">
          <div className="flex items-center justify-between flex-shrink-0 h-10">
            <div className="flex items-center gap-2">
              <div className="w-1 h-4 bg-[#0055ff] rounded-full" />
              <h4 className="text-xs font-black uppercase tracking-wider">Últimas Tocadas ({filteredHistoryRows.length})</h4>
            </div>
          </div>
          <div style={{ overflowX: "auto", borderRadius: 16, border: "1px solid rgba(226, 232, 240, 0.9)", flex: 1, backgroundColor: "rgba(255, 255, 255, 0.5)" }}>
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: 12 }}>
              <thead>
                <tr style={{ background: "#0055ff", color: "#FFFFFF" }}>
                  <th style={{ padding: "12px 14px", textAlign: "left", fontWeight: 800, letterSpacing: 1.2, textTransform: "uppercase", fontSize: 10, whiteSpace: "nowrap" }}>Data / Hora</th>
                  <th style={{ padding: "12px 14px", textAlign: "left", fontWeight: 800, letterSpacing: 1.2, textTransform: "uppercase", fontSize: 10, whiteSpace: "nowrap" }}>Música / Artista</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistoryRows.map((r, idx) => (
                  <tr 
                    key={r.id} 
                    className="group relative"
                    style={{ 
                      background: r.curiosidade ? "rgba(16,185,129,0.08)" : (idx % 2 === 0 ? "transparent" : "#F7FCFE"),
                      color: "#0A2540"
                    }}
                  >
                    <td style={{ padding: "12px 14px", whiteSpace: "nowrap", opacity: 0.7, fontWeight: 500 }}>
                      <div className="flex flex-col">
                        <span className="text-[10px]">{new Date(r.created_at).toLocaleDateString("pt-BR")}</span>
                        <span>{new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </td>
                    <td style={{ padding: "12px 14px" }}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div style={{ fontWeight: 700, fontSize: 13 }}>{r.musica}</div>
                          <div style={{ opacity: 0.6, fontSize: 11 }}>{r.artista}</div>
                          {r.curiosidade && (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <div className="mt-1 text-[10px] italic line-clamp-2 cursor-pointer" style={{ color: "#059669" }}>
                                    {r.curiosidade}
                                  </div>
                                </TooltipTrigger>
                                <TooltipContent className="max-w-xs p-2 text-xs bg-[#0A2540] text-white border-none shadow-lg z-50">
                                  {r.curiosidade}
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                        </div>
                        
                        <div className="opacity-0 group-hover:opacity-100 transition-opacity z-20">
                          <Button 
                            size="icon" 
                            variant="ghost" 
                            className="h-7 w-7 text-amber-500 hover:bg-amber-100 bg-white/80 shadow-sm border border-amber-200"
                            title="INSERIR O REGISTRO NA LISTA DE EXCEÇÕES"
                            onClick={async (e) => {
                              e.stopPropagation();
                              if (!user) return;
                              try {
                                const { error } = await supabase.from("infomusic_excecoes").upsert({
                                  user_id: (effectiveUserId || user.id),
                                  termo: r.artista
                                }, { onConflict: 'user_id,termo' });
                                
                                if (error) throw error;

                                try {
                                  invalidateMusicExceptionsCache(effectiveUserId || user.id);
                                } catch (e) {
                                  console.warn("Could not invalidate music exceptions cache", e);
                                }

                                loadExcecoes();
                                toast.success(`"${r.artista}" adicionado às exceções`);
                              } catch (e: any) {
                                console.error("Erro ao adicionar exceção:", e);
                                if (e.code === '23505') {
                                  toast.error(`"${r.artista}" já está na lista de exceções`);
                                } else {
                                  toast.error("Erro ao adicionar exceção");
                                }
                              }
                            }}
                          >
                            <Ban size={14} />
                          </Button>
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredHistoryRows.length === 0 && (
                  <tr>
                    <td colSpan={2} style={{ padding: "40px 0", textAlign: "center", opacity: 0.4, fontStyle: "italic" }}>Nenhum registro encontrado</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Coluna 2: EXCEÇÕES */}
        <div className="space-y-3 flex flex-col h-[500px]">
          <div className="flex items-center justify-between flex-shrink-0 h-10">
            <div className="flex items-center gap-2">
              <div className="w-1 h-4 bg-amber-500 rounded-full" />
              <h4 className="text-xs font-black uppercase tracking-wider">BLOQUEADAS ({excecoes.length + robotBlocked.size})</h4>
              <button type="button" title="Configurar bloqueio automático" aria-label="Configurar bloqueio automático" onClick={() => { if (localStation()) { setCleaningOpen(true); return; } setBlockDirty(false); setBlockTerms(formatMusicExceptionTerms(excecoes)); setBlockDialog(true); }}><Settings size={16} /></button>
              {doubts > 0 && <button type="button" onClick={() => setCleaningOpen(true)} className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">{doubts} {doubts === 1 ? "dúvida" : "dúvidas"}</button>}
              {cleaningOpen && <BlockedMusicWindow onClose={() => setCleaningOpen(false)} onChanged={() => { loadCleaned(); invalidateMusicExceptionsCache(user?.id); void loadExcecoes(); window.dispatchEvent(new Event(MUSIC_EXCEPTIONS_CHANGED)); }}/>}
              <Dialog open={blockDialog} onOpenChange={open=>{if(!blockSaving)setBlockDialog(open);}}>
                <DialogContent overlayClassName="bg-transparent" style={{top:"50%",maxWidth:"min(760px, 94vw)"}} className="-translate-y-1/2 bg-white text-slate-900">
                  <DialogHeader><DialogTitle>Bloqueio automático ({excecoes.length} termos)</DialogTitle></DialogHeader>
                  <p className="text-sm text-slate-600">Separe as palavras por vírgula, ponto e vírgula ou quebra de linha. As palavras existentes serão preservadas; novas palavras serão adicionadas.</p>
                  <textarea aria-label="Palavras-chave de bloqueio" className="w-full min-h-[230px] max-h-[48vh] resize-y overflow-y-auto rounded-xl border border-slate-300 bg-slate-50 p-4 text-sm font-bold uppercase leading-relaxed outline-none focus:border-[#0055ff]" value={blockTerms} onChange={e=>{setBlockDirty(true);setBlockTerms(e.target.value.toLocaleUpperCase("pt-BR"));}} placeholder="VINHETA, COMERCIAL, BREAK" />
                  <DialogFooter><Button className="bg-[#0055ff] hover:bg-[#0044dd] text-white shadow-none" disabled={blockSaving || !blockTerms.trim()} onClick={async()=>{
                    if(!user || blockSaving)return;
                    const owner = effectiveUserId || user.id;
                    setBlockSaving(true);
                    try {
                      const known = new Set(excecoes.filter(e=>!String(e.id).startsWith("pending:")).map(e=>normalizeMusicExceptionTerm(String(e.termo||""))));
                      const terms=splitMusicExceptionTerms(blockTerms).filter(t=>!known.has(t));
                      ++exceptionsLoadRevision.current;
                      if(terms.length)queueMusicExceptionTerms(owner,terms);
                      setExcecoes(current=>includePendingMusicExceptions(owner,current));
                      if(navigator.onLine||localStation()){
                        try { await syncQueuedMusicExceptionTerms(owner); ++exceptionsLoadRevision.current; setExcecoes(current=>includePendingMusicExceptions(owner,[...readCachedMusicExceptions(owner),...current])); await loadExcecoes(); window.dispatchEvent(new Event(MUSIC_EXCEPTIONS_CHANGED)); toast.success("Palavras-chave confirmadas no banco"); }
                        catch(error){ console.warn("[InfoMusic] Regras aguardando sincronização",error); toast.warning("Palavras salvas localmente. Sincronização online pendente."); }
                      } else {toast.success("Palavras salvas neste dispositivo (offline)");}
                      setBlockDialog(false);
                    }catch(error){console.error("[InfoMusic] Falha no bloqueio",error);toast.error("Não foi possível salvar as regras");}
                    finally{setBlockSaving(false);}
                  }}>{blockSaving?"Salvando…":"Salvar"}</Button></DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          </div>

          <div style={{ overflowX: "auto", borderRadius: 16, border: "1px solid #E5F5FB", flex: 1, backgroundColor: "rgba(255, 255, 255, 0.3)" }}>
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: 12 }}>
              <thead>
                <tr style={{ background: "#F59E0B", color: "#FFFFFF" }}>
                  <th style={{ padding: "12px 14px", textAlign: "left", fontWeight: 800, letterSpacing: 1.2, textTransform: "uppercase", fontSize: 10, whiteSpace: "nowrap" }}>Termo</th>
                  <th style={{ padding: "12px 14px", textAlign: "center", fontWeight: 800, letterSpacing: 1.2, textTransform: "uppercase", fontSize: 10, whiteSpace: "nowrap", width: 120 }}>Imagens</th>
                  <th style={{ padding: "12px 14px", textAlign: "center", fontWeight: 800, letterSpacing: 1.2, textTransform: "uppercase", fontSize: 10, whiteSpace: "nowrap", width: 60 }}>Ação</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ background: "#EEF4FF", color: "#0A2540" }}>
                  <td style={{ padding: "12px 14px" }}>
                    <div style={{ fontWeight: 800, fontSize: 13 }}>Imagem padrão</div>
                    <div style={{ fontSize: 11, color: "#64748b" }}>Vale para toda música sem imagem própria</div>
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    <div className="flex items-start justify-center gap-1">
                      <BlockedArtSlot kind="capa" isDefault own={defaultCapaUrl} onPick={() => pickImage((f) => void saveDefaultExcecaoImage("capa", f))} onClear={() => void clearDefaultExcecaoImage("capa")} />
                      <BlockedArtSlot kind="artista" isDefault own={defaultArtistaUrl} onPick={() => pickImage((f) => void saveDefaultExcecaoImage("artista", f))} onClear={() => void clearDefaultExcecaoImage("artista")} />
                    </div>
                  </td>
                  <td />
                </tr>
                {robotSongs.map((song, idx) => {
                  const key = { artist_key: song.artist_key, title_key: song.title_key };
                  const change = async (values: Record<string, string | null>, done: string) => {
                    try { await localMusicCall("save-blocked-images", { song: key, ...values }); loadCleaned(); invalidateMusicExceptionsCache(user?.id); toast.success(done); }
                    catch { toast.error("Não foi possível salvar a imagem"); }
                  };
                  const own = async (kind: "capa" | "artista", file: File) => {
                    const url = await uploadExcecaoImage(file, `robo-${kind}-${crypto.randomUUID()}`).catch(() => null);
                    if (!url) { toast.error("Erro no upload"); return; }
                    await change({ [kind === "capa" ? "cover" : "artist"]: url }, kind === "capa" ? "Capa desta música salva!" : "Artista desta música salvo!");
                  };
                  const clear = (kind: "capa" | "artista") => change({ [kind === "capa" ? "cover" : "artist"]: null }, "Voltou a usar a imagem padrão");
                  return <tr key={song.artist_key + "\n" + song.title_key} style={{ background: idx % 2 === 0 ? "transparent" : "rgba(245, 158, 11, 0.03)", color: "#0A2540" }}>
                    <td style={{ padding: "12px 14px" }} title={song.reason}>
                      <div style={{ fontWeight: 700, fontSize: 13, overflowWrap: "anywhere" }}>{song.musica.toLocaleUpperCase("pt-BR")}</div>
                      <div style={{ fontSize: 11, color: "#64748b", overflowWrap: "anywhere" }}>{song.artista.toLocaleUpperCase("pt-BR")}</div>
                      <span className="mt-1 inline-block rounded-full bg-[#e5eeff] px-2 py-0.5 text-[10px] font-bold text-[#0055ff]">{song.reason === "Bloqueada por você" ? "Você" : "Robô"}</span>
                    </td>
                    <td style={{ padding: "12px 14px", textAlign: "center" }}><div className="flex items-start justify-center gap-1">
                      <BlockedArtSlot kind="capa" own={song.cover_url || null} fallback={defaultCapaUrl} onPick={() => pickImage((f) => void own("capa", f))} onClear={() => void clear("capa")} />
                      <BlockedArtSlot kind="artista" own={song.artist_url || null} fallback={defaultArtistaUrl} onPick={() => pickImage((f) => void own("artista", f))} onClear={() => void clear("artista")} />
                    </div></td>
                    <td style={{ padding: "12px 14px", textAlign: "center" }}>
                      <Button size="icon" variant="ghost" title="Liberar esta música" aria-label={`Liberar ${song.musica}`} className="h-6 w-6 text-red-400 hover:text-red-600 hover:bg-red-50" onClick={async () => {
                        try { await localMusicCall("cleaning", { op: "release", ...key }); loadCleaned(); window.dispatchEvent(new Event(MUSIC_EXCEPTIONS_CHANGED)); toast.success("Música liberada. O robô não bloqueia mais."); }
                        catch { toast.error("Não foi possível liberar"); }
                      }}><X size={12} /></Button>
                    </td>
                  </tr>;
                })}
                {excecoes.map((exc, idx) => (
                  <tr 
                    key={exc.id} 
                    style={{ 
                      background: idx % 2 === 0 ? "transparent" : "rgba(245, 158, 11, 0.03)",
                      color: "#0A2540"
                    }}
                  >
                    <td style={{ padding: "12px 14px", fontWeight: 700, fontSize: 13 }}>{String(exc.termo||"").toLocaleUpperCase("pt-BR")}</td>
                    <td style={{ padding: "12px 14px", textAlign: "center" }}>
                      {(() => {
                        const ownCapa = exc.capa_url || null;
                        const ownArtista = (exc as any).artista_url || null;
                        const saveOwn = async (kind: "capa" | "artista", file: File) => {
                          try {
                            const url = await uploadExcecaoImage(file, `excecao-${kind}-${exc.id}`);
                            if (!url) return;
                            const column = kind === "capa" ? "capa_url" : "artista_url";
                            const { data, error } = await supabase
                              .from("infomusic_excecoes")
                              .update({ [column]: url } as any)
                              .eq("id", exc.id)
                              .eq("user_id", (effectiveUserId || user?.id))
                              .select("id")
                              .maybeSingle();
                            if (error) throw error;
                            if (!data?.id) throw new Error("O banco não confirmou a atualização da imagem.");
                            invalidateMusicExceptionsCache(user?.id);
                            loadExcecoes();
                            toast.success(kind === "capa" ? "Capa desta música salva!" : "Artista desta música salvo!");
                          } catch {
                            toast.error("Erro no upload");
                          }
                        };
                        const clearOwn = async (kind: "capa" | "artista") => {
                          const column = kind === "capa" ? "capa_url" : "artista_url";
                          const { data, error } = await supabase
                            .from("infomusic_excecoes")
                            .update({ [column]: null } as any)
                            .eq("id", exc.id)
                            .eq("user_id", (effectiveUserId || user?.id))
                            .select("id")
                            .maybeSingle();
                          if (error || !data?.id) { toast.error(error?.message || "O banco não confirmou a remoção."); return; }
                          invalidateMusicExceptionsCache(user?.id);
                          loadExcecoes();
                          toast.success("Voltou a usar a imagem padrão");
                        };
                        return (
                          <div className="flex items-start justify-center gap-1">
                            <BlockedArtSlot kind="capa" own={ownCapa} fallback={defaultCapaUrl} onPick={() => pickImage((f) => void saveOwn("capa", f))} onClear={() => void clearOwn("capa")} />
                            <BlockedArtSlot kind="artista" own={ownArtista} fallback={defaultArtistaUrl} onPick={() => pickImage((f) => void saveOwn("artista", f))} onClear={() => void clearOwn("artista")} />
                          </div>
                        );
                      })()}
                    </td>

                    <td style={{ padding: "12px 14px", textAlign: "center" }}>
                      <Button 
                        size="icon" 
                        variant="ghost" 
                        className="h-6 w-6 text-red-400 hover:text-red-600 hover:bg-red-50" 
                        onClick={async () => {
                          try {
                            const { data, error } = await supabase.from("infomusic_excecoes")
                              .delete().eq("id", exc.id).eq("user_id", (effectiveUserId || user?.id)).select("id").maybeSingle();
                            if (error) throw error;
                            if (!data?.id) throw new Error("O banco não confirmou a exclusão da exceção.");
                            loadExcecoes();
                            toast.success("Exceção removida");
                          } catch (e) {
                            toast.error("Erro ao remover");
                          }
                        }}
                      >
                        <X size={12} />
                      </Button>
                    </td>
                  </tr>
                ))}
                {excecoes.length + robotSongs.length === 0 && (
                  <tr>
                    <td colSpan={3} style={{ padding: "40px 0", textAlign: "center", opacity: 0.4, fontStyle: "italic" }}>Nenhuma música bloqueada</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Coluna 3: MUSICAS SEM CURIOSIDADES */}
        <div className="space-y-3 flex flex-col h-[500px]">
          <div className="flex items-center justify-between flex-shrink-0 h-10">
            <div className="flex items-center gap-2">
              <div className="w-1 h-4 bg-red-500 rounded-full" />
              <h4 className="text-xs font-black uppercase tracking-wider">MUSICAS SEM CURIOSIDADES ({catalogReady?pendingCuriosityRows.length:"…"})</h4>
              <div className="flex gap-1 ml-auto">
                <input 
                  type="file" 
                  className="hidden" 
                  accept=".xlsx,.xls" 
                  ref={importNoCuriosityRef}
                  onChange={handleImportExcelNoCuriosity}
                />
                <Button 
                  size="icon" 
                  variant="outline" 
                  className="h-6 w-6 text-emerald-600 border-emerald-200 hover:bg-emerald-50 rounded-full bg-white/50"
                  title="Exportar musicas sem curiosidades para Excel"
                  onClick={(e) => {
                    e.stopPropagation();
                    exportSemCuriosidadesExcel();
                  }}
                  disabled={exportingXlsx||!catalogReady||readingExcel}
                >
                  {exportingXlsx ? <Loader2 size={10} className="animate-spin" /> : <Download size={10} />}
                </Button>
                <Button 
                  size="icon" 
                  variant="outline" 
                  className="h-6 w-6 text-[#00BFF0] border-[#00BFF0]/20 hover:bg-[#00BFF0]/5 rounded-full bg-white/50"
                  title="Importar curiosidades de Excel"
                  onClick={(e) => {
                    e.stopPropagation();
                    importNoCuriosityRef.current?.click();
                  }}
                  disabled={readingExcel}
                >
                  {readingExcel ? <Loader2 size={10} className="animate-spin" /> : <Upload size={10} />}
                </Button>
              </div>
            </div>
          </div>
          {importProgress && <p role="status" aria-live="polite" className="text-[11px] text-slate-600">{importProgress}</p>}
          <div style={{ overflowX: "auto", borderRadius: 16, border: "1px solid #E5F5FB", flex: 1, backgroundColor: "rgba(255, 255, 255, 0.3)" }}>
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: 12 }}>
              <thead>
                <tr style={{ background: "#EF4444", color: "#FFFFFF" }}>
                  <th style={{ padding: "12px 14px", textAlign: "left", fontWeight: 800, letterSpacing: 1.2, textTransform: "uppercase", fontSize: 10, whiteSpace: "nowrap" }}>Música / Artista</th>
                  <th style={{ padding: "12px 14px", textAlign: "center", fontWeight: 800, letterSpacing: 1.2, textTransform: "uppercase", fontSize: 10, whiteSpace: "nowrap", width: 80 }}>Ação</th>
                </tr>
              </thead>
              <tbody>
                {pendingCuriosityRows.map((r, idx) => (
                  <tr 
                    key={r.id} 
                    style={{ 
                      background: idx % 2 === 0 ? "transparent" : "rgba(239, 68, 68, 0.03)",
                      color: "#0A2540"
                    }}
                  >
                    <td style={{ padding: "12px 14px" }}>
                      <div className="flex items-center gap-2">
                        <div className="min-w-0">
                          <div style={{ fontWeight: 700, fontSize: 13 }}>{r.musica}</div>
                          <div style={{ opacity: 0.6, fontSize: 11 }}>{r.artista}</div>
                        </div>
                        {fetchingIds.includes(r.id) && (
                          <div className="flex items-center gap-1 text-[8px] text-red-400 animate-pulse font-bold bg-red-50 px-1 rounded border border-red-100">
                            <Loader2 size={8} className="animate-spin" />
                            BUSCANDO...
                          </div>
                        )}
                      </div>
                    </td>
                    <td style={{ padding: "12px 14px", textAlign: "center" }}>
                      <Button 
                        size="sm" 
                        variant="outline" 
                        className="h-7 text-[9px] font-bold border-red-200 text-red-600 hover:bg-red-50 flex items-center gap-1"
                        onClick={() => {
                          setEditMusic(r);
                          setCuriosidadeText("");
                        }}
                      >
                        <Plus size={10} />
                        ESCREVER
                      </Button>
                    </td>
                  </tr>
                ))}
                {pendingCuriosityRows.length === 0 && (
                  <tr>
                    <td colSpan={2} style={{ padding: "40px 0", textAlign: "center", opacity: 0.4, fontStyle: "italic" }}>{curiosityState(catalogReady,loading,catalogError,pendingCuriosityRows.length)==="loading"?<span role="status" className="inline-flex items-center gap-2 text-[#0055ff] not-italic"><Loader2 size={15} className="animate-spin"/> Carregando músicas sem curiosidades…</span>:curiosityState(catalogReady,loading,catalogError,0)==="error"?<span role="alert" className="not-italic">Não foi possível carregar. <button type="button" onClick={()=>void load()} className="text-[#0055ff] underline">Tentar novamente</button></span>:"Tudo em dia!"}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>


      {/* Seção inferior: MÚSICAS COM CURIOSIDADES CADASTRADAS */}
      <div className="space-y-3 flex flex-col mt-6 w-full col-span-full">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-1 h-4 bg-emerald-500 rounded-full" />
            <h4 className="text-xs font-black uppercase tracking-wider">CURIOSIDADES CADASTRADAS ({catalogReady||readingExcel?allCuriosities.length:"…"})</h4>
          </div>
          {loadingAllCuriosities && <Loader2 size={14} className="animate-spin text-emerald-500" />}
        </div>
        <div style={{ maxHeight: "400px", overflowY: "auto", borderRadius: 16, border: "1px solid rgba(226, 232, 240, 0.9)" }}>
          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: 12 }}>
            <thead className="sticky top-0 z-10">
              <tr style={{ background: "#0055ff", color: "#FFFFFF" }}>
                {["Data", "Hora", "Música / Artista", "Curiosidade", "Ação"].map((h) => (
                  <th
                    key={h}
                    style={{
                      padding: "12px 14px",
                      textAlign: h === "Ação" ? "center" : "left",
                      fontWeight: 800,
                      letterSpacing: 1.2,
                      textTransform: "uppercase",
                      fontSize: 10,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {allCuriosities.length > 0 ? allCuriosities.map((r, idx) => (
                <tr 
                  key={r.id} 
                  style={{ 
                    background: idx % 2 === 0 ? "#FFFFFF" : "#F8FAFC",
                    color: "#002132"
                  }}
                >
                  <td style={{ padding: "12px 14px", whiteSpace: "nowrap", opacity: 0.7, fontWeight: 500 }}>
                    {r.created_at ? new Date(r.created_at).toLocaleDateString("pt-BR") : "—"}
                  </td>
                  <td style={{ padding: "12px 14px", whiteSpace: "nowrap", opacity: 0.7, fontWeight: 500 }}>
                    {r.created_at ? new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "—"}
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{r.musica}</div>
                    <div style={{ opacity: 0.6, fontSize: 11 }}>{r.artista}</div>
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    <div className="line-clamp-2 italic" style={{ color: "#0055ff", fontSize: 11 }}>
                      {r.curiosidade}
                    </div>
                  </td>
                  <td style={{ padding: "12px 14px", textAlign: "center" }}>
                    <div className="flex items-center justify-center gap-1">
                      <Button 
                        size="sm" 
                        variant="ghost" 
                        className="h-7 px-2 text-[10px] font-bold text-[#0055ff] hover:bg-blue-50 border border-[#0055ff]/20"
                        onClick={async () => {
                          if (!user) return;
                          if (localStation()) {
                            try { await localMusicCall("show-curiosity", { curiosidade: r.curiosidade }); toast.success("Curiosidade enviada ao XML!"); }
                            catch (e) { toast.error(/no_song_on_air/.test(String(e)) ? "Não há música no ar agora. Tente de novo quando a próxima começar." : "Não foi possível enviar ao XML."); }
                            return;
                          }
                          try {
                            await mergeUserDashboardItems(effectiveUserId || user.id, {
                              music_curiosity_manual: r.curiosidade,
                              music_curiosity_manual_until: new Date(Date.now() + CURIOSITY_TTL_MS).toISOString(),
                              music_curiosity_manual_img: r.deezer_artist_img || "",
                            });
                            toast.success("Curiosidade enviada ao XML!");
                          } catch (e) {
                            toast.error("Erro ao enviar");
                          }
                        }}
                      >
                        <Send size={12} className="mr-1" />
                        ENVIAR AGORA
                      </Button>
                      <Button 
                        size="sm" 
                        variant="ghost" 
                        className="h-7 w-7 p-0 text-[#00BFF0] hover:bg-cyan-50"
                        onClick={() => {
                          setEditMusic(r);
                          setCuriosidadeText(r.curiosidade);
                        }}
                      >
                        <Plus size={14} />
                      </Button>
                    </div>
                  </td>
                </tr>
              )) : (
                <tr>
                  <td colSpan={5} style={{ padding: "40px 0", textAlign: "center", opacity: 0.4, fontStyle: "italic" }}>
                    {catalogReady?"Nenhuma curiosidade cadastrada":"Carregando catálogo completo…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      
      <Dialog open={importComplete!==null} onOpenChange={open=>{if(!open)setImportComplete(null);}}><DialogContent hideCloseButton className="max-w-sm text-center" style={{top:"50%",transform:"translate(-50%,-50%)"}}><DialogHeader><DialogTitle>Importação concluída!</DialogTitle></DialogHeader><p>{importComplete} curiosidades cadastradas com sucesso.</p><Button className="bg-[#0055ff] text-white" onClick={()=>setImportComplete(null)}>OK</Button></DialogContent></Dialog>
      {/* Modal de Edição */}
      <Dialog open={!!editMusic} onOpenChange={() => setEditMusic(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cadastrar Curiosidade</DialogTitle>
          </DialogHeader>
          {editMusic && (
            <div className="space-y-4 py-2">
              <div className="p-3 rounded-lg bg-black/5">
                <div className="text-sm font-bold">{editMusic.musica}</div>
                <div className="text-xs opacity-70">{editMusic.artista}</div>
              </div>
              <textarea
                className="w-full h-32 p-3 text-sm border rounded-lg resize-none"
                placeholder="Digite a curiosidade aqui..."
                value={curiosidadeText}
                onChange={e => setCuriosidadeText(e.target.value)}
              />
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditMusic(null)}>Cancelar</Button>
            <Button onClick={handleSaveCuriosity} disabled={!curiosidadeText.trim()}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
        </>
      )}
    </div>
  );
}
