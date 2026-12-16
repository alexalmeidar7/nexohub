import {stationChannels} from "@/components/player/tv/r30Channels";
import { gatewayEnabled } from "@/lib/houseMixGateway";
import { resolveHouseMixSchedule } from "@/lib/houseMixSchedule";
import { prepareVideoStatuses } from "@/components/player/tv/tvVideoStatus";
import { warmTvProfile } from "@/components/player/tv/tvProfileWarm";
// NEXO_V7_15_AUDIO_HISTORICO_FLUIDEZ
import { useState, useCallback, useEffect } from "react";
import { usePlayerAuth } from "@/hooks/usePlayerAuth";
import { playerSupabase } from "@/integrations/supabase/playerClient";
import { useNavigate, useParams, useSearchParams, useLocation } from "react-router-dom";
import { usePageTitle, usePublicHead } from "@/hooks/usePageTitle";
import { useLayoutColors } from "@/hooks/useLayoutColors";
import { usePlayerColors } from "@/hooks/usePlayerColors";
import { usePlayerHeartbeat } from "@/hooks/usePlayerHeartbeat";
import { useTvFocusAutoScroll } from "@/hooks/useTvFocusAutoScroll";
import { preloadImage } from "@/hooks/usePreloadImages";
import SplashScreen, { TvSplashVisual } from "./SplashScreen";
import AccessScreen from "./AccessScreen";
import WelcomeScreen from "./WelcomeScreen";
import PlayerHome, { primePublicHome } from "./PlayerHome";
import { R30Startup } from "@/components/player/tv/R30Startup";
import { resolveEffectiveOnAir } from "@/lib/onAirResolver";
import { getStationLogoFallback } from "@/lib/playerBranding";
import { clearPlayerSession, getPlayerSessionUserId } from "@/lib/playerSession";
import { ensureTvRadio, unlockTvRadio, setTvRadioStandby, getTvAudioMedia, stopTvAudio } from "@/components/player/tv/tvAudio";
import { isPlayerOtt, isPlayerTvApp } from "@/lib/playerTvApp";

// Injects <link rel="preload" as="image"> for the LCP background so the
// browser starts downloading the program cover in the highest-priority queue,
// in parallel with the React render tree, before <WelcomeScreen /> mounts.
function preloadAsLinkTag(url: string) {
  if (typeof document === "undefined" || !url) return;
  const existing = document.head.querySelector(
    `link[rel="preload"][data-nexo-welcome-bg="1"]`,
  ) as HTMLLinkElement | null;
  if (existing) {
    if (existing.href === url) return;
    existing.remove();
  }
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "image";
  link.href = url;
  (link as any).fetchPriority = "high";
  link.crossOrigin = "anonymous";
  link.setAttribute("data-nexo-welcome-bg", "1");
  document.head.appendChild(link);
}

type Step = "login" | "splash" | "welcome" | "home";

export default function PlayerHub() {
  usePageTitle("Player");
  useLayoutColors();
  const { user: authUser, loading } = usePlayerAuth();
  const { userSlug } = useParams();
  const navigate = useNavigate();
  usePublicHead(userSlug && userSlug !== ":userSlug" ? userSlug : null, "Player");
  const [searchParams, setSearchParams] = useSearchParams();
  const tvGuestMode = searchParams.get("tvGuest") === "1";
  const tvStartup = searchParams.get("tv") === "1";
  const location = useLocation();
  const webOtt = isPlayerOtt() && !isPlayerTvApp();
  const internalTv = (tvStartup || webOtt) && !!(location.state as {tvInternal?:boolean}|null)?.tvInternal;
  const [initialCache] = useState(()=>{try{return tvStartup ? JSON.parse(localStorage.getItem("player_home_cache_pub_"+userSlug)||"null") : null;}catch{return null;}});

  // NEXO_V5_WATCH_PREFETCH: carrega o modulo da pagina /watch sem abrir o stream.
  useEffect(() => { if (tvStartup) void import("../Player").catch(() => {}); }, [tvStartup]);
  // A sessão Supabase do House Mix Online não autentica automaticamente o Player.
  // O vínculo é criado somente pelo login Google iniciado dentro desta tela/aba.
  const playerSessionUserId = getPlayerSessionUserId();
  const user = !tvGuestMode && authUser?.id === playerSessionUserId ? authUser : null;
  const tvProfileKey = user && userSlug ? `nexohub_tv_profile:${user.id}:${userSlug}` : null;
  const [tvSelection, setTvSelection] = useState<{ key: string; name: string; avatar: string | null } | null>(null);
  let tvProfile: { name: string; avatar: string | null } | null = null;
  if (tvGuestMode && userSlug) {
    try {const guest=JSON.parse(sessionStorage.getItem(`nexohub_tv_guest_preview:${userSlug}`)||"null");if(typeof guest?.name==="string")tvProfile={name:guest.name,avatar:typeof guest.avatar==="string"?guest.avatar:null};}catch{}
  }
  if (tvProfileKey) {
    if (tvSelection?.key === tvProfileKey) tvProfile = tvSelection;
    else {
      try {
        const stored = JSON.parse(localStorage.getItem(tvProfileKey) || "null");
        if (typeof stored?.name === "string") tvProfile = { name: stored.name, avatar: typeof stored.avatar === "string" ? stored.avatar : null };
      } catch { /* Storage may be unavailable. */ }
    }
  }
  // Persistência: `?step=home` sobrevive a login/reload via localStorage por slug.
  const storageKey = `player-step-home:${userSlug || "root"}`;
  const skipToHome =
    tvGuestMode ||
    searchParams.get("step") === "home" ||
    (!webOtt && !tvStartup && typeof window !== "undefined" && window.localStorage.getItem(storageKey) === "1");
  const [step, setStep] = useState<Step>((internalTv || (webOtt && tvGuestMode)) && searchParams.get("step") === "profiles" ? "welcome" : webOtt && searchParams.get("step") === "profiles" ? "welcome" : webOtt && searchParams.get("step") !== "home" ? "splash" : tvStartup && searchParams.get("step") !== "home" ? "splash" : skipToHome ? "home" : "login");
  const [prepareError, setPrepareError] = useState(false);
  const [startupStage,setStartupStage] = useState(0);
  const [radioSource, setRadioSource] = useState<string>(initialCache?.channels?.find((c:any)=>c.type === "audio_live" && c.active !== false)?.url || "");
  useEffect(() => {
 if(!tvStartup||!radioSource||!['splash','welcome','home'].includes(step))return;
 // The profile and Home use the same element; no standby toggle after startup.
 setTvRadioStandby(step==='splash');
 void ensureTvRadio(radioSource,userSlug||"radio");
 }, [tvStartup, step, radioSource, userSlug]);

  // Se chegou com ?step=home, grava a preferência e reflete na URL de forma estável.
  useEffect(() => {
    if (searchParams.get("step") === "home") {
      try { window.localStorage.setItem(storageKey, "1"); } catch {}
    } else if (skipToHome && !searchParams.get("step")) {
      // Restaura o param na URL para que reloads/back voltem à home.
      const next = new URLSearchParams(searchParams);
      next.set("step", "home");
      setSearchParams(next, { replace: true });
    }
    // Limpa a flag ao voltar para welcome via botão "trocar de perfil".
    // Isso é feito em onBackToAccess abaixo.
  }, [searchParams, setSearchParams, skipToHome, storageKey]);

  // A preferência de voltar direto à home só vale enquanto houver uma sessão
  // web ativa. Se a sessão expirar ou o usuário sair, exige login novamente.
  // A TV mantém seu fluxo próprio de pareamento via tvGuest.
  useEffect(() => {
    if (loading || user || tvGuestMode || tvStartup || (isPlayerTvApp() && searchParams.get("step") === "profiles")) return;
    if(webOtt){
      if(step!=="home")return;
      if(searchParams.get("step")==="home"){const next=new URLSearchParams(searchParams);next.delete("step");setSearchParams(next,{replace:true});}
      setStep("welcome");return;
    }
    try { window.localStorage.removeItem(storageKey); } catch {}
    setStep((current) => current === "login" ? current : "login");
    if (searchParams.has("step")) {
      const next = new URLSearchParams(searchParams);
      next.delete("step");
      setSearchParams(next, { replace: true });
    }
  }, [loading, user, tvGuestMode, storageKey, searchParams, setSearchParams, webOtt, step, tvStartup]);

  useEffect(() => {
    const { data: { subscription } } = playerSupabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") clearPlayerSession();
    });
    return () => subscription.unsubscribe();
  }, []);
  const [logoUrl, setLogoUrl] = useState<string | null>(initialCache?.logoUrl || null);
  const [channelBg, setChannelBg] = useState<string | null>(initialCache?.artistBackground || null);
  const [loginBackground, setLoginBackground] = useState<string | null>(null);
  const [loginMusic, setLoginMusic] = useState<{ title: string; artist: string; cover: string | null } | null>(null);
  const [channelName, setChannelName] = useState(initialCache?.channelName || "");
  const [fadeOut, setFadeOut] = useState(false);
  const [pendingStep, setPendingStep] = useState<Step | null>(null);
  const [publicUserId, setPublicUserId] = useState<string | null>(initialCache?.ownerUserId || null);
  const [dataReady, setDataReady] = useState(!!(internalTv && initialCache?.channels?.length));
  const [loadProgress, setLoadProgress] = useState(0);
  const { colors: playerColors, bgConfigs: playerBgConfigs } = usePlayerColors(publicUserId, userSlug);

  // Real-time "connected on player" heartbeat (20s ping).
  usePlayerHeartbeat(publicUserId || user?.id || null);
  useTvFocusAutoScroll(true);


  useEffect(() => {
    let cancelled = false;
    const webStartup = webOtt && !tvStartup && step === "splash" && !!userSlug;
    let prepared: HTMLMediaElement | null = null;
    const pickChannelThumb = (channels: any[] | null | undefined): string | null => {
      if (!channels || channels.length === 0) return null;
      const live = channels.filter((c) => c?.active !== false && (c?.type === "audio_live" || c?.type === "video_live"));
      const pool = live.length > 0 ? live : channels;
      const found =
        pool.find((c) => c?.logo_url) ||
        pool.find((c) => c?.cover_url) ||
        pool.find((c) => c?.background_url) ||
        pool[0];
      return found?.logo_url || found?.cover_url || found?.background_url || null;
    };

    const normalizeWeekday = (v: string) =>
      v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const DAY_MAP: Record<string, string> = { "0": "dom", "1": "seg", "2": "ter", "3": "qua", "4": "qui", "5": "sex", "6": "sab" };
    const matchesDay = (dias: string[] | null | undefined, d: Date) => {
      if (!dias || dias.length === 0) return true;
      const today = DAY_MAP[String(d.getDay())];
      return dias.some((x) => normalizeWeekday(x).startsWith(today));
    };
    const pickCurrentProgramThumb = (programs: any[] | null | undefined, source: string, tz: string | null): string | null => {
      const tag = `[WelcomeBG:${source}]`;
      if (!programs || programs.length === 0) {
        console.warn(`${tag} nenhum programa retornado — possíveis causas: (1) tabela "programas" vazia; (2) filtro ativo=true excluiu todos; (3) filtro estudio ilike "%fm%" excluiu todos; (4) para slug público, o Edge Function não retornou "programas".`);
        return null;
      }
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const todayCode = DAY_MAP[String(now.getDay())];
      const debug = programs.map((p) => ({
        nome: p?.nome,
        ini: String(p?.horario_inicio || "").slice(0, 5),
        fim: String(p?.horario_fim || "").slice(0, 5),
        dias: p?.dias_semana,
        thumb: !!p?.thumb,
        capa: !!p?.capa,
      }));
      console.log(`${tag} agora=${hhmm} (${todayCode}) tz=${tz || "browser-local"} — ${programs.length} programa(s) considerados`, debug);

      // Usa resolver com pré-carga do próximo 60s antes do fim, no fuso da emissora
      const eligible = (programs as any[]).filter((p) => matchesDay(p?.dias_semana, now));
      const { current } = resolveEffectiveOnAir(eligible as any[], now, tz);
      if (!current) {
        console.warn(`${tag} nenhum programa NO AR agora — causa provável: horário ${hhmm} (${todayCode}) não bate com nenhuma janela horario_inicio/horario_fim + dias_semana. Verifique também janelas que atravessam meia-noite.`);
        return null;
      }
      const url = current.thumb || null;
      if (!url) {
        console.warn(`${tag} programa "${current.nome}" está no ar mas NÃO tem THUMB cadastrada (capa é ignorada aqui — a tela de boas-vindas usa apenas thumb + artista Deezer).`);
      } else {
        console.log(`${tag} programa no ar: "${current.nome}" → usando thumb: ${url}`);
      }
      return url;

    };

    const fetchLogo = async () => {
      setLoadProgress(10);
      const userId = user?.id;
      if (userId && !((webOtt || tvStartup) && userSlug)) {
        setLoadProgress(25);
        const [empRes, chRes, progRes] = await Promise.all([
          playerSupabase.from("empresa_config").select("logo, nome, timezone").eq("user_id", userId).single(),
          playerSupabase.from("streaming_channels").select("logo_url, cover_url, background_url, type, active, numero_canal").eq("user_id", userId).eq("active", true).order("numero_canal"),
          playerSupabase.from("programas").select("nome, horario_inicio, horario_fim, dias_semana, thumb, capa, ativo, estudio").eq("user_id", userId).eq("ativo", true).ilike("estudio", "%fm%"),
        ]);
        setLoadProgress(60);
        if (progRes.error) console.warn("[WelcomeBG:auth] erro ao buscar programas:", progRes.error);
        const tz: string | null = (empRes.data as any)?.timezone || null;
        if (empRes.data) {
          setLogoUrl(empRes.data.logo || chRes.data?.find((c: any) => c?.logo_url)?.logo_url || getStationLogoFallback(userSlug));
          setChannelName(empRes.data.nome || "");
        }
        const programThumb = pickCurrentProgramThumb(progRes.data as any[] | null, "auth", tz);
        const channelThumb = pickChannelThumb(chRes.data as any[] | null);
        const bg = tvStartup || (webOtt&&userSlug==="positivafm") ? null : (programThumb || channelThumb);
        console.log("[WelcomeBG:auth] resultado final →", { programThumb, channelThumb, escolhido: bg });
        setLoadProgress(85);
        if (bg) {
          preloadAsLinkTag(bg);
          preloadImage(bg).finally(() => {
            setChannelBg(bg);
            setLoadProgress(100);
          });
        } else {
          setChannelBg(null);
          setLoadProgress(100);
        }
        setDataReady(true);
        return;
      }
      if (userSlug && userSlug !== ":userSlug") {
        setLoadProgress(30);
        try {
          const { data, error } = await Promise.race([playerSupabase.functions.invoke("public-player-data", { body: { slug: userSlug } }), new Promise<never>((_, reject) => setTimeout(() => reject(new Error("station timeout")), 12000))]);
          if (cancelled) return;
          setLoadProgress(75);
          if (!error && data && !data.error) {
            const rows = webStartup ? stationChannels<any>(data.channels,data.userId) : [];
            if (webStartup) {
              if (!data.userId || !Array.isArray(data.channels)) throw new Error("Invalid station");
              setPublicUserId(data.userId);
              setStartupStage(1);
              const source = rows.find(c=>c.type==="audio_live")?.url;
              if (source && !getTvAudioMedia()) {
                setTvRadioStandby(true);
                void ensureTvRadio(source,userSlug);
                prepared=getTvAudioMedia();
              }
            }
            const programs = await resolveHouseMixSchedule(userSlug, data.userId, data.programas);
            if (cancelled) return;
            if (webStartup) {
              // Same muted element on splash, profile selection and Home. No second HLS loader.
              const media=prepared;
              if (media && media.readyState<3 && !media.error) {
                await new Promise<void>(done=>{
                  const finish=()=>{
                    clearTimeout(timer);
                    media.removeEventListener("canplay",finish);
                    media.removeEventListener("error",finish);
                    done();
                  };
                  const timer=setTimeout(finish,3000);
                  media.addEventListener("canplay",finish);
                  media.addEventListener("error",finish);
                });
              }
              if (cancelled) return;
              setStartupStage(2);
              const nowPlaying=!gatewayEnabled(userSlug)&&data.musicData?.titulo
                ? {musica:data.musicData.titulo,artista:data.musicData.artista||"",capa:data.musicData.capa||""} : null;
              primePublicHome(userSlug,{
                channels:rows,ownerUserId:data.userId,programas:programs,presenters:data.apresentadores||[],
                timezone:data.empresa?.timezone,logoUrl:data.empresa?.logo,channelName:data.empresa?.nome,nowPlaying,
                shopProducts:data.shopProducts,shopActive:data.shopActive,
              });
              await Promise.race([Promise.allSettled([import("../Player"),import("./AudioPlayerScreen")]),
                new Promise(resolve=>setTimeout(resolve,2500))]);
              if (cancelled) return;
              setStartupStage(3);
              const artwork=[data.empresa?.logo,nowPlaying?.capa,data.musicDeezerArtistImg].filter(Boolean);
              await Promise.race([Promise.allSettled([...new Set<string>(artwork)].map(src=>preloadImage(src))),
                new Promise(resolve=>setTimeout(resolve,2500))]);
              if (cancelled) return;
            }
            // NEXO_V5_AUDIO_PREPARE: preconexao da emissora sem iniciar som antes da escolha do perfil.
            if (tvStartup) {
              const channels = webOtt ? stationChannels<any>(data.channels,data.userId) : data.channels || [];
              setRadioSource(channels.find((c:any) => c.type === "audio_live" && c.active !== false)?.url || "");
              const cache = {channels, logoUrl:data.empresa?.logo || data.empresa?.logo_url || getStationLogoFallback(userSlug), channelName:data.empresa?.nome || "", timezone:data.empresa?.timezone || null, programas:programs, presenters:data.apresentadores || [], ownerUserId:data.userId, artistBackground:data.musicDeezerArtistImg || null, nowPlaying:!gatewayEnabled(userSlug)&&data.musicData?.titulo ? {musica:data.musicData.titulo, artista:data.musicData.artista || "", capa:data.musicData.capa || ""} : null, _ts:Date.now()};
              try { localStorage.setItem("player_home_cache_pub_"+userSlug, JSON.stringify(cache)); } catch {}
              const images = [cache.logoUrl, cache.artistBackground, cache.nowPlaying?.capa,
                webOtt&&userSlug==="positivafm"?null:pickCurrentProgramThumb(programs, "public", cache.timezone)].filter(Boolean) as string[];
              // Prepare critical chunks before leaving Splash, bounded to avoid blocking profiles.
              const portraits=(data.apresentadores||[]).map((person:any)=>person.foto).filter(Boolean).slice(0,8) as string[];
              const modulePrep=Promise.allSettled([
                Promise.resolve().then(() => prepareVideoStatuses(channels)),
                import("../Player"),
                import("./AudioPlayerScreen"),
                ...images.map(url => Promise.resolve().then(() => preloadImage(url))),
              ]);
              void Promise.allSettled(portraits.map(url=>preloadImage(url)));
              if(!internalTv){
                const warm=import("../Player").then(m=>m.warmTvHomeBuffer(channels)).catch(()=>{});
                await Promise.race([Promise.allSettled([modulePrep,warm]),new Promise<void>(resolve=>setTimeout(resolve,2500))]);
              }
            }
            if (data.userId) {
              setPublicUserId(data.userId);
              // Keep the confirmed Splash -> Profiles flow independent of ads.
              if (tvStartup || webOtt) void import("@/components/player/tv/OttCommercialHomeBanner").then(m=>m.preloadCampaignImages(data.userId)).catch(()=>{});
            }
            setLogoUrl(data.empresa?.logo || data.empresa?.logo_url || data.channels?.find((c: any) => c?.active && c?.logo_url)?.logo_url || getStationLogoFallback(userSlug));
            if (data.empresa?.nome) setChannelName(data.empresa.nome);
            setLoginBackground(data.musicDeezerArtistImg || null);
            setLoginMusic(gatewayEnabled(userSlug)?{title:"",artist:"",cover:null}:{ title: String(data.musicData?.titulo || ""), artist: String(data.musicData?.artista || ""), cover: data.musicData?.capa || data.musicDeezerArtistImg || null });
            if (!data.programas) {
              console.warn("[WelcomeBG:public] Edge Function public-player-data não retornou a lista de programas — verifique se a função está atualizada.");
            }
            const programThumb = pickCurrentProgramThumb(programs, "public", data.empresa?.timezone || null);
            const channelThumb = pickChannelThumb(data.channels);
            const bg = tvStartup || (webOtt&&userSlug==="positivafm") ? null : (programThumb || channelThumb);
            console.log("[WelcomeBG:public] resultado final →", { programThumb, channelThumb, escolhido: bg });
            if (bg) {
              preloadAsLinkTag(bg);
              preloadImage(bg).finally(() => {
                setChannelBg(bg);
                setLoadProgress(100);
              });
            } else {
              setLoadProgress(100);
            }
          } else {
            if (tvStartup || webStartup) setPrepareError(true);
            console.warn("public-player-data error:", error || data?.error);
            setLoadProgress(100);
          }
        } catch (e) {
          if (cancelled) return;
          if (tvStartup || webStartup) setPrepareError(true);
          console.warn("Failed to fetch player data:", e);
          setLoadProgress(100);
        }
      } else {
        setLoadProgress(100);
      }
      setDataReady(true);
    };
    fetchLogo();
    return () => {
      cancelled=true;
      if (prepared && prepared===getTvAudioMedia() && prepared.muted
        && window.location.pathname.split("/")[1]!==userSlug) {
        stopTvAudio();
        setTvRadioStandby(false);
      }
    };
  }, [tvStartup || webOtt ? null : user?.id, userSlug, tvStartup, webOtt]);


  const [welcomeAreaOnMount,setWelcomeAreaOnMount]=useState(searchParams.get("area")==="1");
  const [welcomeEditOnMount, setWelcomeEditOnMount] = useState(
    searchParams.get("edit") === "1"
  );

  // Se voltou do player com ?edit=1, limpa o param depois de armazenar a intenção.
  useEffect(() => {
    if (searchParams.get("edit") === "1") {
      setWelcomeEditOnMount(true);
      const next = new URLSearchParams(searchParams);
      next.delete("edit");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // onSplashFinish moved to use transitionTo below

  const transitionTo = useCallback((target: Step) => {
    // Troca direta na TV, sem 700 ms de tela preta entre Home e Perfis.
    if (isPlayerOtt() && (target === "welcome" || target === "home")) {
      setFadeOut(false); setPendingStep(null); setStep(target); return;
    }
    setFadeOut(true);
    setPendingStep(target);
    setTimeout(() => {
      setStep(target);
      setFadeOut(false);
      setPendingStep(null);
    }, 700);
  }, []);

  useEffect(() => {
    // Re-check auth state to skip steps if needed
    if (!loading && user && step === "login") {
      transitionTo(webOtt ? "welcome" : "splash");
    }
  }, [loading, user, step, transitionTo, webOtt]);


  const onLoginSuccess = useCallback(() => {
    if (webOtt) {
      if(step==='home')return;
      try { window.localStorage.removeItem(storageKey); } catch {}
      const next=new URLSearchParams(searchParams);next.delete("tvGuest");next.set("step","profiles");
      if(next.toString()!==searchParams.toString())setSearchParams(next,{replace:true});
      setFadeOut(false);setPendingStep(null);setStep(current=>current==='home'?'home':'welcome');return;
    }
    transitionTo("splash");
  }, [transitionTo, webOtt, storageKey, searchParams, setSearchParams, step]);

  const [tvSplashExit,setTvSplashExit]=useState<"hidden"|"cover"|"fade">("hidden");
  useEffect(()=>{if(tvSplashExit!=="cover")return; let second=0;const first=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>setTvSplashExit("fade"));});return()=>{cancelAnimationFrame(first);cancelAnimationFrame(second);};},[tvSplashExit]);
  useEffect(()=>{if(tvSplashExit!=="fade")return;const timer=setTimeout(()=>setTvSplashExit("hidden"),700);return()=>clearTimeout(timer);},[tvSplashExit]);
  const onSplashFinish = useCallback(() => {
    if(isPlayerTvApp()) setTvSplashExit("cover");
    // After Splash -> Profiles (Welcome)
    transitionTo("welcome");
  }, [transitionTo]);

  // Wait for the guest URL before entering Home. The auth guard runs on each render.
  useEffect(() => {
    if (webOtt && tvGuestMode && searchParams.get("step") === "home") setStep("home");
  }, [webOtt, tvGuestMode, searchParams]);

  const onWelcomeContinue = useCallback(() => {
    if (webOtt) setTvRadioStandby(false);
    if (!tvGuestMode) {
      try { window.localStorage.setItem(storageKey, "1"); } catch {}
    }
    const next = new URLSearchParams(searchParams);
    if ((tvStartup || webOtt) && !user) next.set("tvGuest", "1");
    next.delete("area");
    setWelcomeAreaOnMount(false);
    if (next.toString() !== searchParams.toString() || next.get("step") !== "home") {
      next.set("step", "home");
      setSearchParams(next, { replace: true });
    }
    if (!webOtt || user || tvGuestMode) transitionTo("home");
  }, [transitionTo, storageKey, searchParams, setSearchParams, tvGuestMode, tvStartup, webOtt, user]);

  // NEXO_V7_15_PRELOAD: pre-carregamento de modulos, sem solicitar audio/video.
  useEffect(() => {
    if (tvStartup || step !== "home" || !dataReady) return;
    const network = (navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection;
    if (network?.saveData || /2g/i.test(network?.effectiveType || "")) return;
    const timeout = window.setTimeout(() => {
      void import("../Player").catch(() => {});
      void import("./PlayerCatalog").catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timeout);
  }, [step, dataReady, tvStartup]);
  // NOTE: do NOT use `scale-*` on this wrapper. Any CSS transform here creates a
  // containing block for descendants with `position: fixed` (like SplashScreen),
  // which then collapse to the wrapper's 0px height and become invisible.
  // NEXO_V5_NO_FULL_SCREEN_FADE: nao apagar a tela inteira nas transicoes internas da TV.
  useEffect(() => {
    if ((!tvStartup && !webOtt) || loading || !user || !publicUserId) return;
    // WelcomeScreen shares this request and owns the profile loading/error state.
    void warmTvProfile(user, publicUserId, user.email?.split("@")[0] || "Visitante")
      .then(profile => Promise.allSettled(
        [profile.avatar_url, ...(profile.sub_profiles || []).map(item => item.avatar_url)]
          .filter(Boolean).slice(0, 8).map(preloadImage),
      )).catch(() => {});
  }, [tvStartup, webOtt, loading, user, publicUserId]);
  const wrapperClass = tvStartup || webOtt ? "player-scope" : `player-scope transition-opacity duration-700 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] ${fadeOut ? "opacity-0" : "opacity-100"}`;

  // A native TV must finish restoring its verified session before the login route can redirect.
  if (tvStartup && step === "splash" && prepareError && !publicUserId) return <div className="player-scope" data-nexo-startup-surface="retry"> <div className="fixed inset-0 bg-black text-white flex flex-col items-center justify-center gap-4"><p>Não foi possível preparar a rádio.</p><button autoFocus onClick={()=>window.location.reload()}>Tentar novamente</button></div></div>;
  if (step === "login" && tvStartup && user) return <TvSplashVisual logoUrl={logoUrl} />;
  if (webOtt && step==="splash" && prepareError) return <div className="fixed inset-0 grid place-content-center gap-4 bg-black text-white"><p>Não foi possível preparar a rádio.</p><button autoFocus onClick={()=>window.location.reload()}>Tentar novamente</button></div>;
  if (webOtt && loading && !tvGuestMode && step !== "welcome" && step!=="splash") return <R30Startup slug={userSlug||""} logo={logoUrl} />;
  if (!webOtt && ((step === "login") || (!loading && !user && !tvGuestMode && !tvStartup && !(isPlayerTvApp() && searchParams.get("step") === "profiles")))) {
    return (
      <div className={wrapperClass} data-nexo-startup-surface={tvStartup ? "login" : undefined}>
        <AccessScreen
          logoUrl={logoUrl}
          backgroundUrl={loginBackground}
          music={loginMusic}
          radioUserId={publicUserId || user?.id || null}
          onLoginSuccess={onLoginSuccess}
          onGuest={webOtt ? () => {
            unlockTvRadio();
            const next = new URLSearchParams(searchParams);
            next.set("tvGuest", "1");
            next.set("step", "home");
            setSearchParams(next, { replace: true });
            transitionTo("home");
          } : undefined}
        />
      </div>
    );
  }

  // NEXO_V5_TV_AUTH_GATE: nao renderizar Visitante antes de restaurar a sessao.
  if (tvStartup && loading && !internalTv && step !== "splash") {
    return <TvSplashVisual logoUrl={logoUrl} />;
  }

  // Não exiba uma home de visitante enquanto o Supabase ainda restaura a
  // sessão salva. Isso evita um flash de visitante durante a inicialização.
  if (loading && !tvGuestMode && step === "home" && !user) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black text-white" aria-busy="true">
        <span className="h-9 w-9 animate-spin rounded-full border-2 border-white/25 border-t-white" />
      </div>
    );
  }

  if (step === "splash") {
    return (
      <div className={wrapperClass}>
        <SplashScreen
          logoUrl={logoUrl}
          onFinish={onSplashFinish}
          startupStage={webOtt ? startupStage : undefined}
          ready={tvStartup || webOtt ? !loading && dataReady : tvGuestMode ? true : !loading && dataReady}
          maxDurationMs={webOtt ? 380 : tvStartup ? 100 : tvGuestMode ? 4200 : 5000}
          progress={loadProgress}
        />
      </div>
    );
  }

  // Se o usuário estiver deslogado, sempre renderiza a WelcomeScreen (que possui
  // os botões entrar/cadastre-se). Nunca redireciona para AccessScreen.
  if (step === "welcome" || (webOtt && step === "login") || (user && step !== "home")) {
    const userNameDisplay = user?.email?.split("@")[0] || "visitante";
    return (
      <div className={wrapperClass} data-nexo-startup-surface={tvStartup ? "profiles" : undefined}>
        <WelcomeScreen
          userName={userNameDisplay}
          avatarUrl={null}
          backgroundUrl={tvStartup ? null : channelBg}
          channelName={channelName}
          logoUrl={logoUrl}
          avatarAccent={playerColors.homeAccent}
          onContinue={onWelcomeContinue}
          onSelectTvProfile={(selection) => {
            if (!tvProfileKey) return;
            setTvSelection({ key: tvProfileKey, ...selection });
            try { localStorage.setItem(tvProfileKey, JSON.stringify(selection)); } catch { /* Storage may be unavailable. */ }
          }}
          onLoginSuccess={onLoginSuccess}
          onSignedOut={() => {
            if (tvProfileKey) {
              try { localStorage.removeItem(tvProfileKey); } catch { /* Storage may be unavailable. */ }
              setTvSelection(null);
            }
            clearPlayerSession();
            try { window.localStorage.removeItem(storageKey); } catch {}
            if (tvGuestMode && !webOtt) {
              navigate(userSlug ? `/${userSlug}/player/tv` : "/player/tv", { replace: true });
              return;
            }
            const next = new URLSearchParams(searchParams);
            next.delete("step");
            next.delete("tvGuest");
            setSearchParams(next, { replace: true });
            transitionTo(webOtt ? "welcome" : "login");
          }}
          initialEditOpen={welcomeEditOnMount} initialAreaOpen={welcomeAreaOnMount}
          userSlug={userSlug && userSlug !== ":userSlug" ? userSlug : null}
          publicUserId={publicUserId}
          guestMode={tvGuestMode || (webOtt && !user)}
        />
        {tvStartup && tvSplashExit!=="hidden" && <TvSplashVisual logoUrl={logoUrl} leaving={tvSplashExit==="fade"}/>}

      </div>
    );
  }

  return (
    <div className={wrapperClass} data-nexo-startup-surface={tvStartup ? "home" : undefined}>
      <PlayerHome
        tvGuestMode={tvGuestMode}
        tvProfile={tvProfile}
        onBackToAccess={(openEdit?: boolean,openArea?:boolean) => {
          setWelcomeAreaOnMount(!!openArea);
          setWelcomeEditOnMount(!!openEdit);
          // "Trocar de perfil": limpa a persistência de step=home.
          try { window.localStorage.removeItem(storageKey); } catch {}
          const next = new URLSearchParams(searchParams);
          if (next.has("step")) {
            next.delete("step");
            setSearchParams(next, { replace: true });
          }
          transitionTo("welcome");
        }}
      />
    </div>
  );
}


