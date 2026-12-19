import DOMPurify from "dompurify";
import Hls, { type LoaderCallbacks, type LoaderConfiguration, type LoaderContext } from "hls.js";
import { mobileLivePlaylist } from "./mobileLivePlaylist";
import coinArt from "@/components/player/tv/nexo_v22_coin.png";
import { MosaicSecondary, mosaicYoutubeId, type MosaicStatus } from "@/components/player/tv/OttNativeMosaic";
import { useTvNowPlaying } from "@/components/player/tv/tvNowPlaying";
import { fetchTrackCover, getTrackCoverSync } from "@/lib/musicCoverResolver";
import {recordSmartCartClick,flushSmartCartClicks} from '@/lib/smartCartClick';
import { readPairBrand, pairFallbackLogo, type PairBrand } from "@/lib/pairBrand";
/* NEXO_PAIR_CHAT_MESCLADO_V6: pareamento completo TV + chat separado */
/* NEXO_PAIRING_MOBILE_V7 */
import TvProfilePhone from "@/components/player/tv/TvProfilePhone";
import PairOfficialChat from "@/components/player/tv/PairOfficialChat";
import { playerSupabase } from "@/integrations/supabase/playerClient";

import { resolveEffectiveOnAir, getZonedNow } from "@/lib/onAirResolver";
import { resolvePresenterForProgram } from "@/lib/onAirPresenterResolver";
/* NEXO_PAIRING_MOBILE_V11 */
/* NEXO_PAIRING_MOBILE_V12 */
/* NEXO_PAIRING_MOBILE_V13 */
/* NEXO_PAIRING_MOBILE_V14 */
/* NEXO_PAIRING_MOBILE_V15 */
/* NEXO_PAIRING_MOBILE_V16 */
import PairRegistration, { emptyRegistration, registrationComplete, type RegistrationField } from "@/components/player/tv/PairRegistration";
import { pair19QrCode, pair19VolumeSupported, pair19DialValue } from "./pair19Mobile";
import { getGoogleProfileFallback } from "@/lib/playerListenerProfile";
import { isRadioId } from "@/lib/playerRadioChatScope";
import { Star, MessageCircle, Users, House, Headphones, Tv, Gift, CalendarDays, Newspaper, QrCode, Play, Pause, Heart, Music2, Volume2, VolumeX, Plus, Pencil, LogOut, ChevronLeft, ChevronRight, X } from "lucide-react";
import { PairFriends, PairMyRadio } from "@/components/player/tv/PairSocialVisual";
import type { CSSProperties, MutableRefObject, PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from "react";
import "./PairPage30.css";
import TvChatPhone from "@/components/player/tv/TvChatPhone";
import { useParams as useNexoChatSlug, useSearchParams as useNexoChatQuery } from "react-router-dom";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { usePlayerAuth } from "@/hooks/usePlayerAuth";
import { Loader2 } from "lucide-react";

/**
 * Página mobile de pareamento com a TV. O usuário lê o QR code, faz login com
 * Google, digita/valida o código de 4 dígitos e confirma o pareamento.
 */
function PairPage() {
  const { userSlug: rawSlug } = useParams();
  const userSlug = (rawSlug || "").toLowerCase();
  const [sp, setSp] = useSearchParams();
  // Local visual previews never authorize a real pairing or server write.
  const previewAllowed = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  const requestedPreview = sp.get("preview");
  const preview = previewAllowed && requestedPreview && ["splash", "login", "code", "success", "profile", "registration", "likes", "cart", "chat", "friends", "listen", "watch", "promotions", "schedule", "news", "pair"].includes(requestedPreview) ? requestedPreview : null;
  const previewPanel = preview === "chat" || preview === "friends" ? preview : preview && ["profile", "registration", "likes", "cart"].includes(preview) ? "profile" : null;
  const previewTab: "profile" | "data" | "likes" | "cart" = preview === "registration" ? "data" : preview === "likes" || preview === "cart" ? preview : "profile";
  const previewStep = (step: "login" | "code" | "success") => {
    const next = new URLSearchParams(sp);
    next.set("preview", step);
    // Keep the example/QR code while moving through the preview.
    setSp(next);
  };
  const rawPairCode = sp.get("pairCode") || sp.get("code") || "";
  const initialCode = /^\d{4}$/.test(rawPairCode) ? rawPairCode : preview ? "1234" : "";

  const { user, loading } = usePlayerAuth();
  const oauthPopupToken=sp.get("oauthPopup");
  useEffect(()=>{if(!oauthPopupToken||loading||!user||user.is_anonymous||sp.has("error")||sp.has("error_code"))return;
    // The PKCE client has completed its exchange; notify only the same-origin parent.
    try{localStorage.setItem("nexo-mobile-oauth:"+oauthPopupToken,"ok");}catch{}
    window.opener?.postMessage({type:"nexo-mobile-oauth",token:oauthPopupToken},window.location.origin);
    window.close();
  },[oauthPopupToken,user,loading,sp]);

  const [code, setCode] = useState<string>(initialCode);
  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);
  const putDigits = (index: number, value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 4);
    if (value && !digits) return;
    const start = digits.length === 4 ? 0 : index;
    setCode(previous => {
      const slots = previous.padEnd(4, " ").slice(0, 4).split("");
      if (!digits) slots[index] = " ";
      else digits.slice(0, 4-start).split("").forEach((digit, offset) => { slots[start+offset] = digit; });
      return slots.join("").trimEnd();
    });
    setStatus({kind:"idle"});
    if (digits) { const next = digitRefs.current[Math.min(3,start+digits.length)]; next?.focus(); next?.select(); }
  };
  useEffect(() => { if (/^\d{4}$/.test(rawPairCode)) setCode(rawPairCode); }, [rawPairCode]);
  const [signingIn, setSigningIn] = useState(false);
  const [signingOut,setSigningOut]=useState(false);
  const [confirming, setConfirming] = useState(false);
  const [guest,setGuest]=useState(()=>{try{return sessionStorage.getItem("nexo-mobile-guest:"+userSlug)==="1";}catch{return false;}});
  const completedAsGuest = guest && (!user || user.is_anonymous || !!preview);
  const enterGuest=()=>{if(preview){setGuest(true);previewStep("success");return;}try{sessionStorage.setItem("nexo-mobile-guest:"+userSlug,"1");}catch{}setGuest(true);};
  useEffect(()=>{if(!preview&&user&&!user.is_anonymous){setGuest(false);try{sessionStorage.removeItem("nexo-mobile-guest:"+userSlug);}catch{}}},[user,userSlug,preview]);
  const [status, setStatus] = useState<{ kind: "idle" | "ok" | "error" | "expired"; message?: string }>({ kind: "idle" });

  const [stationRecord,setStationRecord]=useState<{slug:string;data:any;brand:PairBrand}|null>(null);
  const [brandFailure,setBrandFailure]=useState(false);
  const [brandRetry,setBrandRetry]=useState(0);
  const station=stationRecord?.slug===userSlug?stationRecord.data:null;
  const brand=stationRecord?.slug===userSlug?stationRecord.brand:null;
  const onBrandImageError=()=>{setStationRecord(prev=>{if(!prev || prev.slug!==userSlug)return prev;const fallback=pairFallbackLogo(prev.slug,prev.data.userId);return {...prev,brand:{...prev.brand,logo:fallback!==prev.brand.logo?fallback:""}};});};
  const [clock, setClock] = useState(() => new Date());
  // Nenhuma fonte de pontuação real está disponível no schema atual.
  const [points,setPoints]=useState<number|null>(null);
  const rewardScope=useRef("");rewardScope.current=String(user?.id)+":"+String(station?.userId);
  const reward=async(from:DOMRect,before:number|null,scope:string)=>{if(before===null||!station?.userId||rewardScope.current!==scope)return;const {data,error}=await (playerSupabase as any).rpc("nexo_profile_points_total",{p_radio:station.userId,p_profile:""});if(error||data==null||!Number.isFinite(Number(data))||rewardScope.current!==scope)return;const total=Number(data);if(total<=before){setPoints(total);return;}flyPairCoin(from,total-before,()=>{if(rewardScope.current===scope)setPoints(v=>Math.max(v??0,total));});};
  const flyPairCoin=(from:DOMRect,delta:number,finish:()=>void)=>{const target=document.querySelector(".pair30-avatar");if(!target||window.matchMedia("(prefers-reduced-motion: reduce)").matches||!Element.prototype.animate){finish();return;}const to=target.getBoundingClientRect();const coin=document.createElement("div");coin.className="pair07-coin";const img=document.createElement("img");img.src=coinArt;img.alt="";const label=document.createElement("b");label.textContent="+"+delta.toLocaleString("pt-BR");coin.append(img,label);Object.assign(coin.style,{left:from.left+from.width/2+"px",top:from.top+from.height/2+"px"});document.body.append(coin);const dx=to.left+to.width/2-from.left-from.width/2,dy=to.top+to.height/2-from.top-from.height/2;const a=coin.animate([{transform:"translate(-50%,-50%) scale(.7)"},{transform:`translate(${dx*.5}px,${dy*.5-35}px) scale(1.1)`,offset:.45},{transform:`translate(${dx}px,${dy}px) scale(.3)`,opacity:0}],{duration:850,easing:"cubic-bezier(.22,.8,.24,1)",fill:"forwards"});a.finished.then(()=>{coin.remove();finish();},()=>{coin.remove();finish();});};
  useEffect(()=>{let active=true;setPoints(null);if(!user?.id||user.is_anonymous||!isRadioId(station?.userId))return;const refresh=async()=>{if(document.hidden)return;try{const {data,error}=await (playerSupabase as any).rpc("nexo_profile_points_total",{p_radio:station.userId,p_profile:""});if(active&&!error&&data!=null&&Number.isFinite(Number(data)))setPoints(Number(data));}catch{/* keep last confirmed total */}};void refresh();const timer=window.setInterval(refresh,60000);return()=>{active=false;window.clearInterval(timer);};},[user?.id,user?.is_anonymous,station?.userId]);
  const [panel, setPanel] = useState<"profile" | "chat" | "friends" | null>(previewPanel);
  useEffect(()=>{if(preview){setPanel(previewPanel);setPanelLeaving(false);}},[preview,previewPanel]);
  const [panelLeaving,setPanelLeaving]=useState(false);
  const openPanel=(next:"profile"|"chat"|"friends")=>{setPanelLeaving(false);setPanel(next);};
  const closePanel=()=>setPanelLeaving(true);
  useEffect(()=>{if(!panelLeaving)return;const timer=window.setTimeout(()=>{setPanel(null);setPanelLeaving(false);},window.matchMedia("(prefers-reduced-motion: reduce)").matches?0:230);return()=>window.clearTimeout(timer);},[panelLeaving]);
  useEffect(()=>{if(!panel)return;const handler=(event:KeyboardEvent)=>{if(event.key==="Escape")setPanelLeaving(true);};document.addEventListener("keydown",handler);return()=>document.removeEventListener("keydown",handler);},[panel]);
  const [friendsCount,setFriendsCount]=useState(0);
  useEffect(() => {
    let active=true, busy=false, confirmed=false;
    let confirmedOwner="";
    let retryTimer:number|undefined;
    setBrandFailure(false);
    const load=async()=>{
      if(!active||busy||!userSlug)return;
      busy=true;
      try {
        const {data,error}=await playerSupabase.functions.invoke("public-player-data",{body:{slug:userSlug}});
        if(!active)return;
        const nextBrand=readPairBrand(data,userSlug);
        if(error||!nextBrand)throw new Error("Identidade da emissora indisponível");
        if(confirmedOwner&&confirmedOwner!==data.userId)throw new Error("Identidade da emissora mudou");
        if(!active)return;
        confirmed=true;confirmedOwner=data.userId;
        setStationRecord(prev=>({slug:userSlug,data,brand:prev?.slug===userSlug && prev.data.userId===data.userId && prev.data.empresa?.logo===data.empresa?.logo && prev.data.empresa?.logo_url===data.empresa?.logo_url ? {...nextBrand,logo:prev.brand.logo}:nextBrand}));setBrandFailure(false);
      }catch{
        if(active&&!confirmed)setBrandFailure(true);
      }finally{busy=false;}
    };
    if(userSlug){void load();retryTimer=window.setTimeout(()=>{if(!confirmed)void load();},5000);}
    else setBrandFailure(true);
    const timer=window.setInterval(()=>{if(!document.hidden){setClock(new Date());void load();}},60000);
    return()=>{active=false;window.clearInterval(timer);if(retryTimer!==undefined)window.clearTimeout(retryTimer);};
  }, [userSlug,brandRetry]);
  // Evita chamadas periódicas a tv-profile-registration (serviço ausente).
  // O saldo real será conectado quando houver uma fonte oficial de pontuação.
  useEffect(() => {
    if (preview || !user?.id || user.is_anonymous || !userSlug) return;
    try { const key = `nexo-pair-ok:${userSlug}:${user.id}`; const stored = (userSlug === "positivafm" ? localStorage.getItem(key) : null) || sessionStorage.getItem(key); if (stored && userSlug === "positivafm") localStorage.setItem(key, stored); if (stored && (!initialCode || stored === initialCode)) setStatus(prev => prev.kind === "idle" ? {kind:"ok"} : prev); } catch { /* storage unavailable */ }
  }, [preview, user?.id, user?.is_anonymous, userSlug, initialCode]);

  const canConfirm = useMemo(() => /^\d{4}$/.test(code), [code]);

  const oauthCleanup=useRef<(()=>void)|null>(null);
  useEffect(()=>()=>oauthCleanup.current?.(),[]);
  const handleGoogleLogin = async () => {
    if(signingIn)return;
    setStatus({kind:"idle"});
    setSigningIn(true);
    let popup:Window|null=null;
    try {
      const returnUrl = new URL(`/${encodeURIComponent(userSlug)}/mobile`, window.location.origin);
      if(sp.get("news"))returnUrl.searchParams.set("news",sp.get("news")!);
      if (/^\d{4}$/.test(preview?rawPairCode:code)) returnUrl.searchParams.set("pairCode", preview?rawPairCode:code);
      if(sp.get("resume")==="1")returnUrl.searchParams.set("resume","1");
      if (window.houseMixDesktop?.openExternal) {
        const opened = await window.houseMixDesktop.openExternal(returnUrl.href);
        if (opened === false) throw new Error("Abra esta pagina no Chrome para entrar com Google.");
        setSigningIn(false);
        return;
      }
      if (/Electron|; wv\)|NexoPreview/i.test(navigator.userAgent) || window.self !== window.top) {
        throw new Error("Abra o endereco desta pagina no Chrome ou no navegador do celular para entrar com Google.");
      }
      popup = window.open("about:blank", "nexo-google-login", "popup,width=500,height=700");
      const token=crypto.randomUUID();
      const callback=new URL(returnUrl.href);
      if(popup)callback.searchParams.set("oauthPopup",token);
      const { data, error } = await playerSupabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callback.href, queryParams: { prompt: "select_account" }, skipBrowserRedirect: true },
      });
      if (error || !data?.url) popup?.close();
      if (!error && data?.url) {
        if (!popup) { window.location.assign(data.url); return; }
        if(popup.closed){setSigningIn(false);return;}
        popup.location.href=data.url;
        const loginPopup=popup;
        let finishing=false;
        const storageKey="nexo-mobile-oauth:"+token;
        const finish=async()=>{if(finishing)return;finishing=true;cleanup();try{
          const {data:auth,error:authError}=await playerSupabase.auth.getUser();
          if(authError||!auth.user||auth.user.is_anonymous)throw Error("Autenticação não confirmada.");
          loginPopup.close();window.location.replace(returnUrl.href);
        }catch{setSigningIn(false);setStatus({kind:"error",message:"Não foi possível confirmar o login. Tente novamente."});}};
        const receive=(event:MessageEvent)=>{if(event.origin===window.location.origin&&event.source===loginPopup&&event.data?.type==="nexo-mobile-oauth"&&event.data.token===token)void finish();};
        const storage=(event:StorageEvent)=>{if(event.key===storageKey&&event.newValue==="ok")void finish();};
        const timer=window.setInterval(()=>{let confirmed=false;try{confirmed=localStorage.getItem(storageKey)==="ok";}catch{}if(confirmed){void finish();return;}if(loginPopup.closed){cleanup();setSigningIn(false);}},500);
        const cleanup=()=>{window.clearInterval(timer);window.removeEventListener("message",receive);window.removeEventListener("storage",storage);try{localStorage.removeItem(storageKey);}catch{}oauthCleanup.current=null;};
        oauthCleanup.current=()=>{cleanup();loginPopup.close();};
        window.addEventListener("message",receive);window.addEventListener("storage",storage);
        return;
      }
      if (error) {
        setStatus({ kind: "error", message: error.message });
        setSigningIn(false);
        return;
      }
      if (data?.url) return;
      setSigningIn(false);
    } catch (e: any) {
      popup?.close();
      setStatus({ kind: "error", message: String(e?.message || e) });
      setSigningIn(false);
    }
  };

  const handleConfirm = async () => {
    if(completedAsGuest)return;
    if (preview) { if (canConfirm) { setTvNaming(code); setTvNamingAt(new Date().toISOString()); setCode(""); setPairNotice("Pareamento simulado com sucesso!"); } return; }
    if (!canConfirm || !user || user.is_anonymous || confirming) return;
    setConfirming(true);
    setStatus({ kind: "idle" });
    try {
      const { data, error } = await playerSupabase.functions.invoke("tv-pair-claim", { body: { code } });
      if (error || !(data as any)?.ok) {
        const reason = (data as any)?.reason;
        if (reason === "code_expired") {
          setStatus({ kind: "expired", message: "O código exibido na TV expirou. Toque em \"Gerar novo código\" na TV e digite os novos 4 dígitos aqui." });
          setConfirming(false);
          return;
        }
        const map: Record<string, string> = {
          invalid_code: "Código inválido. Confira os 4 dígitos exibidos na TV.",
          code_not_found: "Código não encontrado. Gere um novo na TV.",
          code_already_used: "Este código já foi usado em outro dispositivo.",
          not_authenticated: "Faça login com o Google para continuar.",
        };
        setStatus({ kind: "error", message: map[reason] || "Não foi possível parear. Verifique sua conexão e tente novamente." });
        setConfirming(false);
        return;
      }
      try { sessionStorage.setItem(`nexo-pair-ok:${userSlug}:${user.id}`, code); if (userSlug === "positivafm") localStorage.setItem(`nexo-pair-ok:${userSlug}:${user.id}`, code); } catch { /* optional */ }
      setStatus({ kind: "ok", message: "TV pareada com sucesso!" }); setTvNaming(code); setTvNamingAt(new Date().toISOString()); setCode(""); setSp(previous=>{const next=new URLSearchParams(previous);next.delete("code");next.delete("pairCode");return next;},{replace:true}); setTvRefresh(n=>n+1); setPairNotice("TV pareada com sucesso!");
    } catch (e: any) {
      setStatus({ kind: "error", message: String(e?.message || e) });
    } finally {
      setConfirming(false);
    }
  };

  // Registra evento "scanned" quando a página é aberta com um código (via QR code).
  useEffect(() => {
    if (preview || !initialCode || !userSlug) return;
    playerSupabase.functions.invoke("tv-pair-track", {
      body: { event: "scanned", code: initialCode, userSlug, meta: { referrer: document.referrer || null } },
    }).catch(() => { /* fire-and-forget */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  type AppTab = "home"|"listen"|"watch"|"profile"|"chat"|"friends"|"promotions"|"schedule"|"news"|"pair";
  const previewAppTab:AppTab = preview === "code" || preview === "pair" ? "pair" : previewPanel || (["listen","watch","promotions","schedule","news"].includes(preview||"") ? preview as AppTab : "home");
  const [tab,setTab]=useState<AppTab>(previewAppTab);
  const slideDirection=useRef("right");
  const privateTabs:AppTab[]=["profile","chat","friends","promotions","pair"];
  const tabOrder:AppTab[]=( ["home","listen","watch","profile","chat","friends","promotions","schedule","news","pair"] as AppTab[]).filter(t=>!completedAsGuest||!privateTabs.includes(t));
  const [tvNaming,setTvNaming]=useState<string|null>(null);
  const [tvNamingAt,setTvNamingAt]=useState<string|null>(null);
  const [tvRefresh,setTvRefresh]=useState(0);
  // Native touch scrolling; explicit drag support for desktop/Nexo Preview.
  const footerRef=useRef<HTMLElement|null>(null);
  const footerDrag=useRef<{id:number;x:number;left:number;moved:boolean}|null>(null);
  const footerSuppressClick=useRef(false);
  useEffect(()=>{
    const nav=footerRef.current;
    const selected=nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if(!nav||!selected)return;
    const a=nav.getBoundingClientRect(),b=selected.getBoundingClientRect();
    if(b.left<a.left)nav.scrollLeft+=b.left-a.left;
    else if(b.right>a.right)nav.scrollLeft+=b.right-a.right;
  },[tab]);

  const [pairNotice,setPairNotice]=useState("");
  const [audioChannel,setAudioChannel]=useState("");
  const audioRef=useRef<HTMLMediaElement|null>(null);
  const [audioPlaying,setAudioPlaying]=useState(false);
  const [audioLoading,setAudioLoading]=useState(false);
  const [volume,setVolume]=useState(()=>{try{const raw=localStorage.getItem("nexo-mobile-volume:"+userSlug);return raw!==null&&Number.isFinite(Number(raw))?Math.max(0,Math.min(1,Number(raw))):.5;}catch{return .5;}});
  useEffect(()=>{try{localStorage.setItem("nexo-mobile-volume:"+userSlug,String(volume));}catch{}},[volume,userSlug]);
  const [audioError,setAudioError]=useState("");
  const [audioRetry,setAudioRetry]=useState(0);
  const [mediaMode,setMediaMode]=useState<"audio"|"video"|null>(previewAppTab==="listen"?"audio":previewAppTab==="watch"?"video":null);
  useEffect(()=>{if(preview)setTab(previewAppTab);},[preview,previewAppTab]);
  const done = preview ? preview !== "login" && preview !== "splash" : (!!user && !user.is_anonymous)||completedAsGuest;
  const switchEpoch=useRef(0);
  const videoRefs=useRef(new Set<HTMLMediaElement>());
  const mediaIntent=useRef<"audio"|"video"|null>(mediaMode);
  const stopVideo=async()=>{await Promise.all(Array.from(videoRefs.current).map(el=>pair06Controllers.get(el)?.stop()));};
  const switchMedia=async(next:"audio"|"video"|null)=>{
    const previousIntent=mediaIntent.current;const epoch=++switchEpoch.current;mediaIntent.current=next;
    if(next===mediaMode){if(previousIntent!==next){if(next==="audio"&&audioRef.current)pair06Controllers.get(audioRef.current)?.start();if(next==="video")videoRefs.current.forEach(el=>pair06Controllers.get(el)?.start());}return;}
    if(next!=="audio"&&audioRef.current)await pair06Controllers.get(audioRef.current)?.stop();
    if(epoch!==switchEpoch.current)return;
    if(next!=="video")await stopVideo();
    if(epoch!==switchEpoch.current)return;
    if(next!=="audio")setAudioChannel("");
    setMediaMode(next);
  };
  const logout=async()=>{if(signingOut)return;setSigningOut(true);setStatus({kind:"idle"});try{await switchMedia(null);if(!preview&&user){const {error}=await playerSupabase.auth.signOut({scope:"local"});if(error)throw error;}try{sessionStorage.removeItem("nexo-mobile-guest:"+userSlug);}catch{}setGuest(false);setTab("home");setPanel(null);setPanelLeaving(false);setPairNotice("");setTvNaming(null);if(preview)previewStep("login");}catch{setStatus({kind:"error",message:"Não foi possível sair. Tente novamente."});}finally{setSigningOut(false);}};
  const selectTab=(next:AppTab)=>{if(completedAsGuest&&privateTabs.includes(next)){return;}setPairNotice("");setPanelLeaving(false);
    slideDirection.current=tabOrder.indexOf(next)<tabOrder.indexOf(tab)?"left":"right";setTab(next);setPanel(next==="profile"||next==="chat"||next==="friends"?next:null);
    if(next==="watch"&&mediaIntent.current!=="video")void switchMedia("video");
    else if(next==="listen"&&mediaIntent.current!=="audio")void switchMedia("audio");
  };
  useEffect(()=>{if(!panel&&["profile","chat","friends"].includes(tab))setTab("home");},[panel,tab]);
  useEffect(()=>{if(completedAsGuest&&privateTabs.includes(tab)){setTab("home");setPanel(null);}},[completedAsGuest,tab]);
  useEffect(()=>{if(sp.get("news"))setTab("news");},[sp]);
  const channels=Array.isArray(station?.channels)?station.channels.filter((c:any)=>c.active!==false && typeof c.url==="string" && /^https?:\/\//i.test(c.url)):[];
  const audios=channels.filter((c:any)=>["audio","audio_live"].includes(c.type));
  useEffect(()=>{++switchEpoch.current;setAudioChannel("");setAudioPlaying(false);setAudioLoading(false);setAudioError("");const next=previewAppTab==="listen"?"audio":previewAppTab==="watch"?"video":null;mediaIntent.current=next;setMediaMode(next);},[userSlug,user?.id,preview]);
  const firstAudio=audios[0]?.url||"";
  useEffect(()=>{if(mediaMode==="audio"&&firstAudio)setAudioChannel(firstAudio);},[mediaMode,firstAudio,userSlug,user?.id]);
  const liveTrack=useTvNowPlaying(userSlug,station?.userId,done&&!!station?.userId&&(tab==="listen"||mediaMode==="audio"));
  const videos=channels.filter((c:any)=>["video","video_live"].includes(c.type));
  const [previewRegistration,setPreviewRegistration]=useState({...emptyRegistration,nome:"Ouvinte de teste",email:"ouvinte@example.com"});
  const [previewEarned,setPreviewEarned]=useState<RegistrationField[]>([]);
  const [previewMusicPoints,setPreviewMusicPoints]=useState(0);const previewRewarded=useRef(new Set<string>());
  const visiblePoints: number | null = preview ? 150 + previewEarned.length*10 + previewMusicPoints : points;
  const showSplash = preview === "splash" || (loading && !preview);
  const showLogin = preview ? preview === "login" : (!user || user.is_anonymous) && !done;
  const displayName = completedAsGuest ? "Visitante" : String(user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email?.split("@")[0] || (preview ? "Ouvinte de teste" : "Ouvinte"));
  const googleAvatar = getGoogleProfileFallback(user).avatar_url;
  const avatarScope = preview ? "preview:"+userSlug : user?.id && isRadioId(station?.userId) ? user.id+":"+station.userId : "";
  const [chosenAvatar,setChosenAvatar]=useState<{scope:string;url:string}|null>(null);
  const avatar=completedAsGuest?undefined:chosenAvatar?.scope===avatarScope ? chosenAvatar.url : googleAvatar;
  useEffect(()=>{
    if(preview||!user?.id||user.is_anonymous||!isRadioId(station?.userId))return;
    let active=true;const scope=avatarScope;
    void (async()=>{try{const {data,error}=await playerSupabase.from("player_listener_profiles").select("avatar_url").eq("auth_user_id",user.id).eq("radio_user_id",station.userId).maybeSingle();if(active&&!error&&data?.avatar_url)setChosenAvatar(prev=>prev?.scope===scope?prev:{scope,url:data.avatar_url});}catch{/* preserve Google fallback */}})();
    return()=>{active=false;};
  },[preview,user?.id,user?.is_anonymous,station?.userId,avatarScope]);
  const changeAvatar=async(url:string)=>{
    if(url!==googleAvatar&&!/^\/avatars\/usr-(?:default|[1-8])\.png$/.test(url))throw new Error("Avatar inválido.");
    if(!preview){
      if(!user?.id||user.is_anonymous||!isRadioId(station?.userId))throw new Error("Identificação indisponível.");
      const {data:auth,error:authError}=await playerSupabase.auth.getUser();
      if(authError||auth.user?.id!==user.id)throw new Error("Sessão expirada.");
      const {error}=await playerSupabase.from("player_listener_profiles").upsert({auth_user_id:user.id,radio_user_id:station.userId,avatar_url:url,updated_at:new Date().toISOString()},{onConflict:"auth_user_id,radio_user_id"});
      if(error)throw error;
    }
    setChosenAvatar({scope:avatarScope,url});
  };

  const color=brand?.color||"";
  const logo=brand?.logo||"";
  const radioName=brand?.name||"";
  const { current } = resolveEffectiveOnAir((Array.isArray(station?.programas) ? station.programas : []).filter((p:any)=>p.ativo!==false && typeof p.horario_inicio==="string" && typeof p.horario_fim==="string"), clock, station?.empresa?.timezone || "America/Sao_Paulo");
  const presenter = current ? resolvePresenterForProgram(current, station?.apresentadores || [], userSlug) : null;
  const photos = useMemo(() => {
    if (!current) return [];
    const ids = [...new Set([current.apresentador_id, ...(Array.isArray(current.apresentadores_ids) ? current.apresentadores_ids : [])].filter(Boolean))];
    const resolved = ids.length ? ids.map(id => resolvePresenterForProgram({...current, apresentador_id:id}, station?.apresentadores || [], userSlug)) : [presenter];
    return Array.from(new Map(resolved.filter((p): p is NonNullable<typeof p>=>!!p?.foto).map(p=>[p.foto,p])).values());
  }, [current, station, userSlug, presenter]);
  const photoKey = JSON.stringify(photos);
  const [photoIndex,setPhotoIndex] = useState(0);
  useEffect(()=>{
    setPhotoIndex(0);
    if (!done) return;
    const urls: {foto:string}[] = JSON.parse(photoKey);
    urls.forEach(({foto})=>{const image=new Image();image.src=foto;});
    if(urls.length<2) return;
    const timer=window.setInterval(()=>setPhotoIndex(i=>(i+1)%urls.length),4000);
    return ()=>window.clearInterval(timer);
  },[photoKey,done]);
  // Todos os hooks acima permanecem montados; nenhuma tela do Pairing usa marca provisória.
  if(!brand)return <main className="pair16-brand-wait" aria-busy={!brandFailure}><div role={brandFailure?"alert":"status"}>{brandFailure?<><p>Não foi possível carregar a identidade da emissora.</p><button type="button" onClick={()=>{setBrandFailure(false);setBrandRetry(value=>value+1);}}>Tentar novamente</button></>:<><Loader2 className="pair16-brand-spinner" aria-hidden="true"/><p>Carregando emissora…</p></>}</div></main>;
  return <main className="pair30" data-pair-station={userSlug === "interativafm" ? "interativafm" : undefined} style={{"--pair-color":color} as CSSProperties}>
    <section className={"pair30-screen pair7-screen"+(done?" pair12-success pair02-app":showLogin&&!showSplash?" pair16-login":"")} style={{width:"100%", minWidth:0, boxSizing:"border-box", marginInline:"auto"}} key={done ? "done" : showLogin ? "login" : "code"}>
      <style>{`.pair30 #tv-pair-code, .pair30 #tv-pair-code:focus, .pair30 #tv-pair-code:focus-visible { border: 0 !important; outline: none !important; box-shadow: none !important; background: transparent !important; }
.pair30 .pair30-success-sequence {position:relative; width:100%; min-width:0; flex:1; display:flex; flex-direction:column; justify-content:flex-end;}
.pair30 .pair30-success-message {position:absolute; inset:0; display:flex; align-items:center; justify-content:center; text-align:center; margin:0; pointer-events:none; animation:pair4-message 2.7s both;}
@keyframes pair4-message {0%{opacity:0;transform:translateY(10px)} 13%{opacity:1;transform:translateY(0)} 87%{opacity:1;transform:translateY(0)} 100%{opacity:0;transform:translateY(-10px);visibility:hidden}}
.pair30 .pair30-success-live {width:100%; animation:pair4-live .45s 2.7s both;}
@keyframes pair4-live {from{opacity:0;visibility:hidden;transform:translateY(12px)}to{opacity:1;visibility:visible;transform:translateY(0)}}
.pair30 .pair30-success-live .pair30-presenter {left:50% !important;right:auto !important;transform:translateX(-50%) !important;object-position:center bottom;mask-image:linear-gradient(to bottom,#000 0%,#000 68%,transparent 100%);-webkit-mask-image:linear-gradient(to bottom,#000 0%,#000 68%,transparent 100%);}
.pair30 .pair30-success-live .pair30-onair {width:100%;left:0;right:0;text-align:center;align-items:center;display:flex;flex-direction:column;justify-content:center;position:relative;z-index:1;}
.pair30 .pair30-success-live .pair30-actions {position:relative;z-index:2;}
.pair30 .pair5-portraits{position:absolute;left:0;right:0;bottom:100px;height:clamp(220px,44vh,410px);pointer-events:none;z-index:0;}
.pair30 .pair5-portraits img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:center bottom;opacity:0;transition:opacity .4s ease;mask-image:linear-gradient(to bottom,#000 0%,#000 70%,transparent 100%);-webkit-mask-image:linear-gradient(to bottom,#000 0%,#000 70%,transparent 100%);}
.pair30 .pair5-portraits img.active{opacity:1;}
.pair30 .pair6-avatar-wrap{position:relative;display:inline-flex;flex-shrink:0;align-items:center;justify-content:center;align-self:center;}
.pair30 .pair6-points{position:absolute;top:-7px;left:calc(100% - 12px);z-index:3;display:flex;align-items:center;gap:5px;padding:5px 9px;background:var(--pair-color);color:#fff;border-radius:999px;font-size:11px;font-weight:800;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;}
.pair30 .pair6-points-value{display:inline-block;animation:pair6-score .25s ease-out both;}
@keyframes pair6-score{from{opacity:.55;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}
@media(max-width:340px){.pair30 .pair6-points{left:auto;right:-25px;top:-12px;}}
@media(prefers-reduced-motion:reduce){.pair30 .pair6-points-value{animation:none;}}
.pair30 .pair5-overlay{position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:15px;box-sizing:border-box;animation:pair5-in .2s ease both;}
.pair30 .pair5-modal{width:min(100%,460px);max-height:100%;overflow:auto;overscroll-behavior:contain;background:#fff;color:#202124;border-radius:22px;padding:20px;box-sizing:border-box;position:relative;text-align:left;animation:pair5-up .25s ease both;}
.pair30 .pair5-modal[data-kind="profile"]{max-height:100%;height:100%;}
.pair30 .pair5-modal h2{margin:0 34px 16px 0;font-size:22px;font-weight:800;line-height:1.2;color:#161616;}
.pair30 .pair5-modal button{cursor:pointer;}
.pair30 .pair5-close{position:sticky;top:0;float:right;z-index:3;background:#f0f1f3;color:#222;width:34px;height:34px;border:0;border-radius:50%;font-size:22px;display:grid;place-items:center;}
.pair30 .pair5-modal input,.pair30 .pair5-modal select,.pair30 .pair5-modal textarea{color:#222!important;background:#f0f1f3!important;border:0!important;box-shadow:none!important;min-width:0;}
.pair30 .pair5-modal input:focus-visible,.pair30 .pair5-modal textarea:focus-visible,.pair30 .pair5-modal select:focus-visible{outline:2px solid var(--pair-color);outline-offset:2px;}
.pair30 .pair5-modal main{min-height:0!important;background:white!important;color:#222!important;padding:0!important;}
.pair30 .pair5-modal main label,.pair30 .pair5-modal main p,.pair30 .pair5-modal main small{color:#444!important;}
@keyframes pair5-in{from{opacity:0}to{opacity:1}} @keyframes pair5-up{from{transform:translateY(12px)}to{transform:translateY(0)}}
@media(prefers-reduced-motion:reduce){.pair30 .pair30-success-message{animation-duration:2.7s;}.pair30 .pair30-success-live{animation-duration:0.01s;}}
`}</style>
      {(showLogin || showSplash) && <div className="pair7-login-brand">{logo ? <img src={logo} alt={radioName} onError={onBrandImageError}/> : <strong>{radioName}</strong>}</div>}
      {showSplash ? <div className="pair15-splash" role="status"><Loader2 className="animate-spin"/><span>Carregando sua experiência</span><small>produzido por Nexo Brasil</small></div> : showLogin ? <>
        <h1 className="pair7-login-title">faça login para acessar</h1>
        <div className="pair30-center"><button className="pair30-google" aria-label="Faça login com Google" disabled={signingIn} onClick={handleGoogleLogin}>{signingIn ? <Loader2 className="animate-spin"/> : <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.25 5.48-4.76 7.18l7.73 6C44.43 38.02 46.98 31.9 46.98 24.55z"/><path fill="#FBBC05" d="M10.53 28.59a14.4 14.4 0 010-9.18l-7.98-6.19A24 24 0 000 24c0 3.87.93 7.53 2.56 10.78z"/><path fill="#34A853" d="M24 48c6.48 0 11.94-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>}</button><button type="button" className="pair15-guest" onClick={enterGuest}><Users aria-hidden="true"/><span>Entrar como<br/>visitante</span></button></div>
      </> : <>
        <div className="pair7-header"><div className="pair30-avatar">{avatar ? <img src={String(avatar)} alt=""/> : <span>{displayName.charAt(0).toUpperCase()}</span>}</div><div className="pair7-person"><strong>olá,</strong><h1>{displayName}</h1>{completedAsGuest?<button type="button" className="pair16-logout" onClick={()=>void logout()}>Faça login</button>:<div className="pair16-score-row"><div className="pair6-points" role="status" title={preview ? "Pontuação fictícia para prévia" : visiblePoints === null ? "Pontuação ainda indisponível" : "Pontuação do ouvinte"}><span aria-hidden="true">★</span><span className="pair6-points-value">{visiblePoints === null ? "—" : visiblePoints.toLocaleString("pt-BR")} pts</span></div><button type="button" className="pair16-logout" disabled={signingOut} onClick={()=>void logout()}>{signingOut?"Saindo…":"Sair"}</button></div>}</div>{logo ? <img className="pair7-brand" src={logo} alt={radioName} onError={onBrandImageError}/> : <strong>{radioName}</strong>}</div>
        {done && <><div className="pair02-content" data-tab={tab} data-direction={slideDirection.current} hidden={tab==="watch"&&mediaMode==="video"}>
          {tab==="home" && <div className="pair02-home"><div className="pair5-portraits" aria-hidden="true">{photos.map((person,i)=><img key={person.foto} className={i===photoIndex%photos.length?"active":""} src={person.foto} alt=""/>)}</div>{current && <div className="pair30-onair"><b>no ar</b><strong>{current.nome}</strong><small>{current.horario_inicio.slice(0,5)} - {current.horario_fim.slice(0,5)}</small>{(photos[photoIndex%photos.length]?.nome || presenter?.nome || current.apresentador_nome) && <small className="pair04-presenter-name">{photos[photoIndex%photos.length]?.nome || presenter?.nome || current.apresentador_nome}</small>}</div>}{pairNotice&&<p role="status">{pairNotice}</p>}</div>}
          {!completedAsGuest&&tab==="pair" && <div className="pair30-code-area" style={{width:"100%", minWidth:0, maxWidth:"100%", boxSizing:"border-box"}}><Pair13Scanner slug={userSlug} onCode={value=>{setCode(value);setStatus({kind:"idle"});}}/><p>confirme o código da sua tv<br/>e aguarde o pareamento</p><div className="pair01-code-group" role="group" aria-label="Código da sua TV"><span className="pair01-code-label">código da sua tv</span><div className="pair01-code-digits">{[0,1,2,3].map(index=><input key={index} ref={element=>{digitRefs.current[index]=element;}} aria-label={`Dígito ${index+1} de 4`} type="text" inputMode="numeric" pattern="[0-9]*" autoComplete={index===0?"one-time-code":"off"} value={code[index]?.trim()||""} placeholder="" onFocus={event=>event.currentTarget.select()} onChange={event=>putDigits(index,event.target.value)} onPaste={event=>{event.preventDefault();putDigits(index,event.clipboardData.getData("text"));}} onKeyDown={event=>{if(event.key==="Backspace"&&!code[index]?.trim()&&index>0){event.preventDefault();putDigits(index-1,"");digitRefs.current[index-1]?.focus();}else if(event.key==="ArrowLeft"&&index>0){event.preventDefault();digitRefs.current[index-1]?.focus();}else if(event.key==="ArrowRight"&&index<3){event.preventDefault();digitRefs.current[index+1]?.focus();}}}/>)}</div></div><button className="pair30-confirm" disabled={!canConfirm || confirming || !!tvNaming} onClick={handleConfirm}>{confirming ? "Pareando…" : "Confirmar pareamento"}</button><Pair10Devices radioId={station?.userId} preview={!!preview} pendingCode={tvNaming} pendingAt={tvNamingAt} refresh={tvRefresh} onNamed={()=>setTvNaming(null)}/></div>}
          {tab==="listen" && <Pair04Listen owner={station?.userId} userId={completedAsGuest?undefined:user?.id} preview={!!preview&&!completedAsGuest} track={liveTrack} playing={audioPlaying} loading={audioLoading} volume={volume} onVolume={setVolume} error={audioError} available={!!firstAudio} onPreviewReward={(from,key)=>{if(previewRewarded.current.has(key))return;previewRewarded.current.add(key);flyPairCoin(from,1,()=>setPreviewMusicPoints(v=>v+1));}} onReward={(from,before,scope)=>void reward(from,before,scope).catch(()=>{})} onToggle={()=>{const el=audioRef.current;if(!el){if(firstAudio)void switchMedia("audio");return;}if(el.error||audioError.startsWith("Conexão indisponível")){setAudioRetry(n=>n+1);}else pair06Controllers.get(el)?.toggle();}}/>}
          {tab==="watch" && mediaMode!=="video" && <div className="pair15-video-wait" role="status"><Loader2 className="animate-spin"/> Carregando vídeo…</div>}
          {tab==="schedule" && <Pair12Schedule programs={Array.isArray(station?.programas)?station.programas:[]} presenters={station?.apresentadores||[]} clock={clock} timezone={station?.empresa?.timezone||"America/Sao_Paulo"} slug={userSlug}/>}
          {!completedAsGuest&&tab==="promotions" && <Pair16Promotions slug={userSlug} owner={station?.userId} userId={user&&!user.is_anonymous?user.id:undefined} preview={!!preview} onTotal={total=>setPoints(total)}/>}
          {tab==="news" && <Pair15Feed kind="news" slug={userSlug} owner={station?.userId} preview={!!preview}/>}
          <div className="pair12-panel" data-kind={panel||"closed"} data-leaving={panelLeaving?"true":"false"} hidden={!panel} role="region" aria-label={panel==="profile"?"Minha "+radioName:panel==="chat"?"Chat oficial da rádio":"Friends"}><div className="pair12-panel-body">
 {!completedAsGuest&&panel==="profile"&&<PairMyRadio key={previewTab} initialTab={previewTab} likes={<PairLiveLikes radioId={station?.userId} userId={preview?undefined:user?.id}/>} cart={<PairCart radioId={station?.userId} userId={user?.id} preview={!!preview}/>} radioName={radioName.replace(/\s+FM(?:\s+\d+(?:[.,]\d+)?)?\s*$/i, "").trim()||radioName} displayName={displayName} avatar={avatar?String(avatar):undefined} googleAvatar={googleAvatar} onAvatarChange={changeAvatar} points={visiblePoints} preview={!!preview} registrationComplete={!!preview&&registrationComplete(previewRegistration)}><PairRegistration preview={!!preview} radioId={station?.userId} displayName={displayName} draft={previewRegistration} onDraft={setPreviewRegistration} earned={previewEarned} onEarn={key=>setPreviewEarned(prev=>prev.includes(key)?prev:[...prev,key])}/></PairMyRadio>}
 {!completedAsGuest&&panel==="chat"&&<PairOfficialChat radioId={station?.userId || ""} preview={!!preview} displayName={displayName} mobile programId={current?.id}/>}
 {!completedAsGuest&&<div className="pair12-friends-slot" hidden={panel!=="friends"}><PairFriends open={!completedAsGuest&&panel==="friends"} preview={!!preview} onClose={closePanel} onCount={setFriendsCount} slug={userSlug} radioId={station?.userId} presenters={Array.isArray(station?.apresentadores)?station.apresentadores:[]} onAirIds={current?Array.from(new Set([current.apresentador_id,...(Array.isArray(current.apresentadores_ids)?current.apresentadores_ids:[]),presenter?.id].filter(Boolean).map(String))):[]} realFriends={!preview&&panel==="friends"?requestsOnly=><PairOfficialChat key={station?.userId+":"+user?.id} requestsOnly={requestsOnly} onAttentionCount={setFriendsCount} radioId={station?.userId||""} displayName={displayName} mobile friendsOnly/>:undefined}/></div>}
 </div></div>
        </div>
        {mediaMode==="video"&&<Pair07Watch key={userSlug+":"+String(user?.id)} floating={tab!=="watch"} onRestore={()=>selectTab("watch")} videos={videos} current={current} programs={Array.isArray(station?.programas)?station.programas:[]} clock={clock} timezone={station?.empresa?.timezone||"America/Sao_Paulo"} radioName={radioName} slug={userSlug} refs={videoRefs}/>}
        {mediaMode==="audio"&&audioChannel&&<Pair04Audio key={audioChannel+":"+audioRetry} url={audioChannel} mediaRef={audioRef} volume={volume} onPlaying={setAudioPlaying} onLoading={setAudioLoading} onError={setAudioError}/>}
        <nav ref={footerRef} className="pair02-footer" aria-label="Menu principal"
          onPointerDown={event=>{
            footerSuppressClick.current=false;
            if(event.pointerType!=="mouse"||event.button!==0)return;
            footerDrag.current={id:event.pointerId,x:event.clientX,left:event.currentTarget.scrollLeft,moved:false};
          }}
          onPointerMove={event=>{
            const drag=footerDrag.current;
            if(!drag||drag.id!==event.pointerId)return;
            const nav=event.currentTarget;
            if(!(event.buttons&1)){footerDrag.current=null;nav.removeAttribute("data-dragging");return;}
            const dx=event.clientX-drag.x;
            if(!drag.moved&&Math.abs(dx)<6)return;
            if(!drag.moved){drag.moved=true;footerSuppressClick.current=true;nav.setPointerCapture(event.pointerId);nav.setAttribute("data-dragging","true");}
            nav.scrollLeft=drag.left-dx;
          }}
          onPointerUp={event=>{footerDrag.current=null;event.currentTarget.removeAttribute("data-dragging");}}
          onPointerCancel={event=>{footerDrag.current=null;event.currentTarget.removeAttribute("data-dragging");}}
          onLostPointerCapture={event=>{footerDrag.current=null;event.currentTarget.removeAttribute("data-dragging");}}
          onPointerLeave={event=>{if(!footerDrag.current?.moved){footerDrag.current=null;event.currentTarget.removeAttribute("data-dragging");}}}
          onClickCapture={event=>{if(footerSuppressClick.current&&event.detail!==0){footerSuppressClick.current=false;event.preventDefault();event.stopPropagation();}}}
          onDragStart={event=>event.preventDefault()}><svg className="pair04-wave" style={{left:`${Math.max(0,tabOrder.indexOf(tab))*25+12.5}%`}} viewBox="0 0 200 24" preserveAspectRatio="none" aria-hidden="true"><path className="pair14-wave-light" d="M40 17 C65 15 73 3 100 3 C127 3 135 15 160 17" fill="none" stroke="currentColor" strokeWidth="5"/><path d="M0 20 C48 20 65 3 100 3 C135 3 152 20 200 20 L200 24 L0 24 Z" fill="#080808"/></svg>{([{id:"home",label:"Início",Icon:House},{id:"listen",label:"Ouvir",Icon:Headphones},{id:"watch",label:"Assistir",Icon:Tv},{id:"profile",label:"Minha rádio",Icon:Star},{id:"chat",label:"Chat",Icon:MessageCircle},{id:"friends",label:"Friends",Icon:Users},{id:"promotions",label:"Promoções",Icon:Gift},{id:"schedule",label:"Programação",Icon:CalendarDays},{id:"news",label:"Notícias",Icon:Newspaper},{id:"pair",label:"Parear TV",Icon:QrCode}] as const).filter(({id})=>tabOrder.includes(id)).map(({id,label,Icon})=><button key={id} type="button" aria-current={tab===id?"page":undefined} onClick={()=>selectTab(id)}><Icon/><span>{label}</span>{id==="friends"&&friendsCount>0&&<small>{friendsCount}</small>}</button>)}</nav></>}

      </>}
      {!preview && (tab==="pair" || showLogin || status.message==="Não foi possível sair. Tente novamente.") && (status.kind === "error" || status.kind === "expired") && <p className="pair30-error" role="alert">{status.message}</p>}


    </section>
  </main>;

}

export default function NexoPairPageRoute() {
  const { userSlug: rawSlug } = useNexoChatSlug();
  const [chatQuery] = useNexoChatQuery();
  if (chatQuery.get("mode") === "profile") return <TvProfilePhone userSlug={(rawSlug || "").toLowerCase()}/>;
  if (chatQuery.get("mode") === "chat") {
    return <TvChatPhone userSlug={(rawSlug || "").toLowerCase()} />;
  }
  return <PairPage key={(rawSlug||"").toLowerCase()} />;
}



function PairCart({radioId,userId,preview}:{radioId?:string;userId?:string;preview:boolean}){
  useEffect(()=>{if(preview||!userId)return;void flushSmartCartClicks(userId);const t=window.setInterval(()=>void flushSmartCartClicks(userId),60000);return()=>window.clearInterval(t);},[userId,preview]);
  const [items,setItems]=useState<any[]>([]);const [status,setStatus]=useState("Carregando…");
  useEffect(()=>{let active=true;setItems([]);if(preview||!radioId||!userId){setStatus("Nenhum produto salvo.");return;}const load=async()=>{try{const {data,error}=await (playerSupabase as any).from("nexo_tv_saved_products").select("link,title,price,image").eq("radio_user_id",radioId).eq("user_id",userId).order("created_at",{ascending:false});if(!active)return;if(error)throw error;setItems(data||[]);setStatus(data?.length?"":"Nenhum produto salvo.");}catch{if(active)setStatus("Não foi possível carregar o carrinho.");}};void load();const t=window.setInterval(()=>{if(!document.hidden)void load();},30000);return()=>{active=false;window.clearInterval(t);};},[radioId,userId,preview]);
  return <div className="pair11-likes" data-empty={items.length===0}>{status&&<p role="status">{status}</p>}{items.map(item=><article key={item.link}>{/^https?:\/\//i.test(item.image||"")&&<img src={item.image} alt="" style={{width:64,height:64,objectFit:"cover",borderRadius:10}}/>}<div><strong>{item.title}</strong><small>{item.price}</small></div>{/^https:\/\//i.test(item.link)&&<a href={item.link} target="_blank" rel="noopener noreferrer" onClick={()=>{if(!preview&&radioId&&userId)recordSmartCartClick(radioId,userId,item.link);}}>Comprar</a>}</article>)}</div>;
}

function PairLiveLikes({radioId,userId}:{radioId?:string;userId?:string}){
 const [items,setItems]=useState<any[]>([]);const [status,setStatus]=useState("Carregando…");
 useEffect(()=>{let active=true;let serial=0;setItems([]);setStatus("Carregando…");if(!radioId||!userId){setStatus("Entre com Google para consultar suas curtidas.");return;}const db=playerSupabase as any;
 const load=async()=>{const request=++serial;try{const {data,error}=await db.from("music_likes").select("id,titulo,musica,artista,capa").eq("user_id",userId).eq("radio_user_id",radioId).order("created_at",{ascending:false}).limit(100);if(error)throw error;if(active&&request===serial){setItems(data||[]);setStatus(data?.length?"":"Nenhuma música curtida.");}}catch{if(active&&request===serial)setStatus("Não foi possível atualizar as curtidas.");}};
 const channel=db.channel("pair-likes-"+userId+"-"+radioId).on("postgres_changes",{event:"INSERT",schema:"public",table:"music_likes",filter:"user_id=eq."+userId},()=>void load()).on("postgres_changes",{event:"DELETE",schema:"public",table:"music_likes"},()=>void load()).subscribe((state:string)=>{if(state==="SUBSCRIBED")void load();});void load();const timer=window.setInterval(()=>{if(!document.hidden)void load();},15000);const visible=()=>{if(!document.hidden)void load();};document.addEventListener("visibilitychange",visible);return()=>{active=false;clearInterval(timer);document.removeEventListener("visibilitychange",visible);void db.removeChannel(channel);};},[radioId,userId]);
 return <>{status&&<p className={items.length===0?"pair10-empty":""} role="status">{status}</p>}{items.map(item=><article key={item.id}>{(String(item.capa||"").startsWith("https://")||String(item.capa||"").startsWith("http://"))?<img src={item.capa} alt="" style={{width:56,height:56,objectFit:"cover",borderRadius:10}}/>:<span className="pair11-song-art">♫</span>}<div><strong>{item.titulo||item.musica}</strong><small>{item.artista}</small></div><button type="button" aria-label="Descurtir música" onClick={async()=>{const {error}=await (playerSupabase as any).from("music_likes").delete().eq("id",item.id).eq("user_id",userId).eq("radio_user_id",radioId);if(error){setStatus("Não foi possível remover a curtida.");return;}setItems(prev=>prev.filter(x=>x.id!==item.id));}}>♥</button></article>)}</>;
}

// NEXO_POSITIVA_RODADA_10B

// R05: shared HLS/native playback lifecycle, bounded reconnect and user pause.
// R06: one cancellable playback/volume controller per media element.
type Pair06Control={stop:()=>Promise<void>;start:()=>void;toggle:()=>void;setVolume:(v:number)=>void};
const pair06Controllers=new WeakMap<HTMLMediaElement,Pair06Control>();
function usePair05Media(ref:MutableRefObject<HTMLMediaElement|null>,url:string,onPlaying:(v:boolean)=>void,onError:(v:string)=>void,onLoading:(v:boolean)=>void,volume:number,mediaRef?:MutableRefObject<HTMLMediaElement|null>){
 const target=useRef(volume);target.current=volume;
 useEffect(()=>{
  const el=ref.current;if(!el)return;if(mediaRef)mediaRef.current=el;
  let active=true,wanted=true,rebuilding=false,attempt=0,softAttempts=0,frame=0,fadeMode:"in"|"out"|null=null,factor=0;
  let hls:Hls|undefined,retry:ReturnType<typeof setTimeout>|undefined,spinner:ReturnType<typeof setTimeout>|undefined;
  let generation=0,playPending=false,terminal=false,lastTime=el.currentTime,lastProgress=Date.now(),stableSince=0,lastRecovery=0;
  const apply=()=>{try{const next=Math.max(0,Math.min(1,target.current*factor));if(el.tagName==="AUDIO")el.muted=target.current===0;el.volume=next;}catch{/* OS volume */}};
  const cancelFade=()=>{cancelAnimationFrame(frame);frame=0;fadeMode=null;};
  const fade=(to:number,done?:()=>void)=>{cancelFade();fadeMode=to===0?"out":"in";const from=factor,began=performance.now();const tick=(now:number)=>{if(!active)return;const t=Math.min(1,(now-began)/500);factor=from+(to-from)*t;apply();if(t<1)frame=requestAnimationFrame(tick);else{frame=0;fadeMode=null;done?.();}};frame=requestAnimationFrame(tick);};
  const clearSpinner=()=>{if(spinner!==undefined){clearTimeout(spinner);spinner=undefined;}};
  const clear=()=>{if(retry!==undefined){clearTimeout(retry);retry=undefined;}clearSpinner();};
  const resetProgress=()=>{lastTime=el.currentTime;lastProgress=Date.now();stableSince=0;};
  const showWait=()=>{if(spinner===undefined)spinner=setTimeout(()=>{spinner=undefined;if(active&&wanted&&el.readyState<3)onLoading(true);},1200);};
  const play=()=>{
   if(!active||!wanted||playPending)return;
   const token=generation;playPending=true;
   void el.play().catch(e=>{if(!active||token!==generation||!wanted)return;if(e?.name==="NotAllowedError"){wanted=false;clear();hls?.stopLoad();onLoading(false);onPlaying(false);onError("Toque no Play para iniciar a reprodução.");}else if(e?.name!=="AbortError"){schedule();}}).finally(()=>{if(token===generation)playPending=false;});
  };
  const start=()=>{if(!active)return;const wasWanted=wanted;wanted=true;if(terminal||el.error){attempt=0;softAttempts=0;load();return;}if(!wasWanted){resetProgress();hls?.startLoad();}onError("");if(!el.paused&&el.readyState>=3){if(fadeMode==="out"||factor<1)fade(1);return;}onLoading(true);play();};
  const schedule=()=>{
   if(!active||!wanted||rebuilding||retry!==undefined)return;
   clearSpinner();stableSince=0;onPlaying(false);onLoading(true);
   if(attempt>=5){terminal=true;wanted=false;hls?.stopLoad();el.pause();onLoading(false);onError("Conexão indisponível. Toque no Play para tentar novamente.");return;}
   onError("Reconectando…");retry=setTimeout(()=>{retry=undefined;if(active&&wanted){attempt++;load();}},Math.min(15000,1000*2**attempt));
  };
  const recover=(kind:"network"|"media"|"stall")=>{
   if(!active||!wanted||rebuilding||retry!==undefined)return;
   const now=Date.now();if(softAttempts>0&&now-lastRecovery<5000)return;
   lastRecovery=now;stableSince=0;
   if(hls&&softAttempts<2){softAttempts++;lastProgress=now;try{if(kind==="media")hls.recoverMediaError();else hls.startLoad();play();return;}catch{/* fall through to bounded rebuild */}}
   schedule();
  };
  const nativeHls=!!el.canPlayType("application/vnd.apple.mpegurl");
  let preferNative=nativeHls&&!/Chrome\/|Chromium\//.test(navigator.userAgent);
  const load=()=>{
   rebuilding=true;terminal=false;generation++;playPending=false;clear();cancelFade();factor=0;apply();onLoading(true);resetProgress();
   const old=hls;hls=undefined;old?.destroy();
   if(/\.m3u8(?:[?#]|$)/i.test(url)&&!preferNative&&Hls.isSupported()){
    // ABR follows bandwidth, not the changing PiP viewport. Prefer resilience over ultra-low latency.
    class MobileLoader extends Hls.DefaultConfig.loader {
      load(context:LoaderContext, config:LoaderConfiguration, callbacks:LoaderCallbacks<LoaderContext>){
        if(context.responseType!=="text")return super.load(context,config,callbacks);
        super.load(context,config,{...callbacks,onSuccess(response,...rest){
          if(typeof response.data==="string")response.data=mobileLivePlaylist(response.data);
          callbacks.onSuccess(response,...rest);
        }});
      }
    }
    const instance=new Hls({loader:MobileLoader,capLevelToPlayerSize:false,startLevel:-1,abrEwmaDefaultEstimate:750000,lowLatencyMode:false,liveSyncDurationCount:4,liveMaxLatencyDurationCount:10,maxBufferLength:30,maxMaxBufferLength:45,backBufferLength:15});
    hls=instance;
    instance.on(Hls.Events.MEDIA_ATTACHED,()=>{if(active&&hls===instance)instance.loadSource(url);});
    instance.on(Hls.Events.MANIFEST_PARSED,()=>{if(active&&wanted&&hls===instance)play();});
    instance.on(Hls.Events.ERROR,(_,data)=>{
      if(!data.fatal||!active||hls!==instance||!wanted)return;
      if(nativeHls&&data.details===Hls.ErrorDetails.MANIFEST_LOAD_ERROR){
        preferNative=true;
        schedule();
      }else if(data.type===Hls.ErrorTypes.NETWORK_ERROR)recover("network");
      else if(data.type===Hls.ErrorTypes.MEDIA_ERROR)recover("media");
      else schedule();
    });
    instance.attachMedia(el);
   }else{el.src=url;}
   rebuilding=false;if(!hls&&wanted)play();
  };
  const playing=()=>{if(!active||rebuilding)return;if(!wanted){el.pause();return;}clear();onPlaying(true);onLoading(false);onError("");if(fadeMode!=="in"&&factor<1)fade(1);};
  const paused=()=>{if(!active||rebuilding)return;onPlaying(false);if(!wanted){clear();onLoading(false);}else showWait();};
  const waiting=()=>{if(!active||!wanted||rebuilding||el.paused)return;stableSince=0;showWait();};
  const stalled=()=>{if(el.readyState<3)waiting();};
  const error=()=>{if(!hls)recover("media");};
  const ended=()=>schedule();
  const halt=()=>{wanted=false;generation++;playPending=false;clear();hls?.stopLoad();onLoading(false);};
  const toggle=()=>{if(wanted){halt();if(el.paused||factor===0){cancelFade();el.pause();onPlaying(false);}else fade(0,()=>{if(!wanted)el.pause();});}else start();};
  const stop=()=>new Promise<void>(resolve=>{halt();if(el.paused||factor===0){cancelFade();el.pause();resolve();return;}fade(0,()=>{if(!wanted)el.pause();resolve();});window.setTimeout(()=>{if(active&&!wanted){cancelFade();el.pause();}resolve();},600);});
  const health=window.setInterval(()=>{
   if(!active||!wanted||rebuilding||retry!==undefined||document.hidden)return;
   const now=Date.now(),time=el.currentTime;
   if(!el.paused&&Math.abs(time-lastTime)>.05){lastTime=time;lastProgress=now;if(!stableSince)stableSince=now;clearSpinner();onLoading(false);onPlaying(true);onError("");if(now-stableSince>=30000){attempt=0;softAttempts=0;}return;}
   stableSince=0;if(now-lastProgress>=20000)recover("stall");
  },2000);
  const visible=()=>{if(!document.hidden)resetProgress();};
  pair06Controllers.set(el,{stop,start,toggle,setVolume:v=>{target.current=v;apply();}});
  el.addEventListener("playing",playing);el.addEventListener("pause",paused);el.addEventListener("error",error);el.addEventListener("ended",ended);el.addEventListener("waiting",waiting);el.addEventListener("stalled",stalled);document.addEventListener("visibilitychange",visible);load();
  return()=>{active=false;generation++;clear();clearInterval(health);cancelFade();pair06Controllers.delete(el);document.removeEventListener("visibilitychange",visible);el.removeEventListener("playing",playing);el.removeEventListener("pause",paused);el.removeEventListener("error",error);el.removeEventListener("ended",ended);el.removeEventListener("waiting",waiting);el.removeEventListener("stalled",stalled);hls?.destroy();el.pause();el.removeAttribute("src");el.load();if(mediaRef?.current===el)mediaRef.current=null;onPlaying(false);onLoading(false);};
 },[url,ref,mediaRef,onPlaying,onError,onLoading]);
 useEffect(()=>{if(ref.current)pair06Controllers.get(ref.current)?.setVolume(volume);},[volume,ref]);
}
function Pair02Media({url,video}:{url:string;video:boolean}){
 const [retry,setRetry]=useState(0);return <Pair05Video key={retry} url={url} video={video} onRetry={()=>setRetry(n=>n+1)}/>;
}
function Pair05Video({url,video,onRetry}:{url:string;video:boolean;onRetry:()=>void}){
 const ref=useRef<HTMLMediaElement|null>(null);const [error,setError]=useState("");const [playing,setPlaying]=useState(false);const [loading,setLoading]=useState(false);const [volume,setVolume]=useState(.75);usePair05Media(ref,url,setPlaying,setError,setLoading,volume);
 return <div className="pair02-media">{video?<video ref={node=>{ref.current=node;}} playsInline/>:<audio ref={node=>{ref.current=node;}}/>}<div className="pair06-video-controls"><button type="button" aria-label={loading?"Cancelar carregamento":playing?"Pausar":"Reproduzir"} onClick={()=>ref.current&&pair06Controllers.get(ref.current)?.toggle()}>{loading?<Loader2 className="pair06-spinner"/>:playing?<Pause/>:<Play/>}</button><input type="range" min="0" max="1" step=".01" aria-label="Volume do vídeo" value={volume} onChange={e=>setVolume(Number(e.target.value))}/></div>{error&&<><small role="status">{error}</small><button type="button" onClick={onRetry}>Tentar novamente</button></>}</div>;
}
function Pair04Audio({url,mediaRef,volume,onPlaying,onLoading,onError}:{url:string;mediaRef:MutableRefObject<HTMLMediaElement|null>;volume:number;onPlaying:(v:boolean)=>void;onLoading:(v:boolean)=>void;onError:(v:string)=>void}){
 const ref=useRef<HTMLAudioElement>(null);usePair05Media(ref,url,onPlaying,onError,onLoading,volume,mediaRef);return <audio ref={ref} preload="none" hidden/>;
}
type Pair04Track={titulo:string;artista:string;capa?:string;horario?:string};
const pair04Key=(t:Pair04Track)=>JSON.stringify([t.titulo,t.artista]);
function Pair04Cover({track,logo=false}:{track:Pair04Track;logo?:boolean}){
 const [cover,setCover]=useState("");const [failed,setFailed]=useState(false);
 useEffect(()=>{let active=true;setFailed(false);const initial=track.capa||getTrackCoverSync(track.titulo,track.artista)||"";setCover(initial);if(!initial&&track.titulo&&track.artista)void fetchTrackCover(track.titulo,track.artista).then(url=>{if(active)setCover(url);}).catch(()=>{});return()=>{active=false;};},[track.titulo,track.artista,track.capa]);
 return cover&&!failed?<img src={cover} alt="" loading={logo?"eager":"lazy"} decoding="async" onError={()=>setFailed(true)}/>:<Music2 aria-hidden="true"/>;
}
function Pair04Listen({owner,userId,preview,track,playing,loading,volume,onVolume,error,available,onToggle,onReward,onPreviewReward}:{owner?:string;userId?:string;preview:boolean;track:Pair04Track|null;playing:boolean;loading:boolean;volume:number;onVolume:(v:number)=>void;error:string;available:boolean;onToggle:()=>void;onReward:(from:DOMRect,before:number|null,scope:string)=>void;onPreviewReward:(from:DOMRect,key:string)=>void}){
 const [history,setHistory]=useState<Pair04Track[]>([]);const [historyError,setHistoryError]=useState("");const [selected,setSelected]=useState<Pair04Track|null>(null);const [liked,setLiked]=useState(false);const [saving,setSaving]=useState(false);const [likeError,setLikeError]=useState("");const likeEpoch=useRef(0);const busy=useRef(false);const rail=useRef<HTMLDivElement>(null);const drag=useRef<{x:number;left:number;id:number;moved:boolean}|null>(null);const suppress=useRef(false);const [visible,setVisible]=useState(8);const volumeDrag=useRef<{x:number;v:number;id:number}|null>(null);
 const key=track?pair04Key(track):"";
 const priorTrack=useRef<Pair04Track|null>(track);const [outgoing,setOutgoing]=useState<Pair04Track|null>(null);const [animateTrack,setAnimateTrack]=useState(false);
 useEffect(()=>{const previous=priorTrack.current;priorTrack.current=track;if(!previous||!track||pair04Key(previous)===key)return;setOutgoing(previous);setAnimateTrack(true);const timer=setTimeout(()=>setOutgoing(null),500);return()=>clearTimeout(timer);},[key]);
 useEffect(()=>{let alive=true;let pending=false;setHistory([]);setSelected(null);setVisible(8);setHistoryError("");if(!owner)return;const load=async()=>{if(pending||document.hidden)return;pending=true;try{const q=new URLSearchParams({user_id:owner,limit:"50"});const {data,error}=await playerSupabase.functions.invoke(`public-music-history?${q}`,{method:"GET"});if(error||!data?.ok||!Array.isArray(data.items))throw Error();if(alive){setHistory(data.items.filter((t:any)=>typeof t.musica==="string"&&typeof t.artista==="string"&&t.musica.trim()&&t.artista.trim()).slice(0,50).map((t:any)=>({titulo:t.musica,artista:t.artista,capa:t.capa_url||t.capa||t.cover_url||"",horario:t.horario})));setHistoryError("");}}catch{if(alive)setHistoryError("Histórico indisponível no momento.");}finally{pending=false;}};void load();const t=window.setInterval(load,30000);return()=>{alive=false;clearInterval(t);};},[owner]);
 const canLike=!!track?.titulo&&!!track?.artista&&!/^(intervalo|break|ao vivo|sem título)$/i.test(track.titulo.trim())&&!/^!SB/i.test(track.titulo);
 useEffect(()=>{const epoch=++likeEpoch.current;setLiked(false);setLikeError("");setSaving(false);if(preview||!owner||!userId||!track||!canLike)return;void (async()=>{try{const {data,error}=await playerSupabase.from("music_likes").select("id").eq("user_id",userId).eq("radio_user_id",owner).eq("titulo",track.titulo).eq("artista",track.artista).limit(1);if(!error&&epoch===likeEpoch.current)setLiked(!!data?.length);}catch{}})();return()=>{likeEpoch.current++;};},[owner,userId,key,preview,canLike]);
 const toggle=async(from:DOMRect)=>{if(!track||!canLike||busy.current)return;if(preview){if(!liked)onPreviewReward(from,key);setLiked(v=>!v);return;}if(!owner||!userId)return;const epoch=likeEpoch.current;busy.current=true;setSaving(true);setLikeError("");try{const {data:auth,error:authError}=await playerSupabase.auth.getUser();if(authError||auth.user?.id!==userId||auth.user?.is_anonymous)throw Error();const q=()=>playerSupabase.from("music_likes").select("id").eq("user_id",userId).eq("radio_user_id",owner).eq("titulo",track.titulo).eq("artista",track.artista);const {data,error}=await q();if(error)throw error;let before:number|null=null;if(!data?.length){const result=await (playerSupabase as any).rpc("nexo_profile_points_total",{p_radio:owner,p_profile:""});if(!result.error&&result.data!=null&&Number.isFinite(Number(result.data)))before=Number(result.data);}
 const result=data?.length?await playerSupabase.from("music_likes").delete().eq("user_id",userId).eq("radio_user_id",owner).eq("titulo",track.titulo).eq("artista",track.artista):await playerSupabase.from("music_likes").insert({user_id:userId,radio_user_id:owner,titulo:track.titulo,musica:track.titulo,artista:track.artista,capa:track.capa||getTrackCoverSync(track.titulo,track.artista)||null});if(result.error)throw result.error;if(epoch===likeEpoch.current)setLiked(!data?.length);if(!data?.length)onReward(from,before,userId+":"+owner);}catch{if(epoch===likeEpoch.current)setLikeError("Não foi possível salvar a curtida.");}finally{busy.current=false;setSaving(false);}};
 const [volumeSupported]=useState(pair19VolumeSupported);
 return <div className="pair04-listen">
 <div className="pair04-dial"><div className="pair04-volume" role="slider" tabIndex={volumeSupported?0:-1} aria-disabled={!volumeSupported} aria-label="Volume" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(volume*100)} onKeyDown={e=>{if(volumeSupported&&["ArrowRight","ArrowUp","ArrowLeft","ArrowDown","Home","End"].includes(e.key)){e.preventDefault();onVolume(e.key==="Home"?0:e.key==="End"?1:Math.max(0,Math.min(1,volume+(["ArrowRight","ArrowUp"].includes(e.key)?.05:-.05))));}}} onPointerDown={e=>{if(!volumeSupported||e.button!==0)return;volumeDrag.current={x:e.clientX,v:volume,id:e.pointerId};e.currentTarget.setPointerCapture(e.pointerId);onVolume(pair19DialValue(e.clientX,e.clientY,e.currentTarget.getBoundingClientRect()));}} onPointerMove={e=>{if(volumeSupported&&volumeDrag.current?.id===e.pointerId)onVolume(pair19DialValue(e.clientX,e.clientY,e.currentTarget.getBoundingClientRect()));}} onPointerUp={()=>{volumeDrag.current=null;}} onPointerCancel={()=>{volumeDrag.current=null;}} onLostPointerCapture={()=>{volumeDrag.current=null;}}><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="45" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" pathLength="100" strokeDasharray={`${Math.max(0,Math.min(1,volume))*75} 100`} opacity={volume>0?1:0} transform="rotate(135 50 50)"/></svg><span className="pair06-volume-icon" aria-hidden="true">{volume===0?<VolumeX/>:<Volume2/>}</span></div><button className="pair04-play" type="button" disabled={!available} aria-label={loading?"Cancelar carregamento":playing?"Pausar":"Reproduzir"} aria-busy={loading} onClick={onToggle}>{loading?<Loader2 className="pair06-spinner"/>:playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}</button></div>
 {!volumeSupported&&<div className="pair19-system-volume"><small>Use os botões de volume do celular.</small><button type="button" onClick={()=>onVolume(volume===0?.5:0)} aria-label={volume===0?"Ativar áudio":"Silenciar áudio"}>{volume===0?<VolumeX/>:<Volume2/>}</button></div>}{error&&<small role="status" className="pair04-feedback">{error}</small>}{!available&&<small role="status">Canal de áudio indisponível.</small>}
 <div className="pair07-now"><div className="pair04-cover pair06-cover-stage">{outgoing&&<div className="pair06-art pair06-art-out" aria-hidden="true"><Pair04Cover track={outgoing} logo/></div>}<div key={key} className={`pair06-art ${animateTrack?"pair06-art-in":""}`}>{track?<Pair04Cover track={track} logo/>:<Music2/>}</div><button type="button" className="pair04-heart" aria-label={liked?"Descurtir música":"Curtir música"} aria-pressed={liked} disabled={!canLike||saving} onClick={e=>void toggle(e.currentTarget.getBoundingClientRect())}><Heart fill="currentColor"/></button></div>
 <div key={key} className={`pair04-track ${animateTrack?"pair06-track-animate":""}`}><strong>{track?.titulo||"Ao vivo"}</strong><span>{track?.artista||"Aguardando informações da música"}</span>{likeError&&<small role="alert">{likeError}</small>}</div></div>
 <div className="pair04-history"><div className="pair04-history-head"><strong>Últimas tocadas</strong><small>Deslize para ver mais</small></div>
 <div ref={rail} dir="rtl" className="pair04-history-rail" onScroll={e=>{const el=e.currentTarget;if(Math.abs(el.scrollLeft)+el.clientWidth>=el.scrollWidth-2*el.clientWidth)setVisible(v=>Math.min(50,v+8));}} onPointerDown={e=>{suppress.current=false;if(e.pointerType==="mouse"&&e.button===0)drag.current={x:e.clientX,left:e.currentTarget.scrollLeft,id:e.pointerId,moved:false};}} onPointerMove={e=>{const d=drag.current;if(!d||d.id!==e.pointerId)return;if(!(e.buttons&1)){drag.current=null;return;}const dx=e.clientX-d.x;if(!d.moved&&Math.abs(dx)<6)return;if(!d.moved){d.moved=true;suppress.current=true;e.currentTarget.setPointerCapture(e.pointerId);}e.currentTarget.scrollLeft=d.left-dx;}} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}} onClickCapture={e=>{if(suppress.current&&e.detail!==0){suppress.current=false;e.preventDefault();e.stopPropagation();}}} onDragStart={e=>e.preventDefault()}>{history.slice(0,visible).map((t,i)=>{const expanded=!!selected&&pair04Key(selected)===pair04Key(t)&&selected.horario===t.horario;return <div key={pair04Key(t)+i} className="pair05-history-item" data-expanded={expanded}><button dir="ltr" type="button" aria-label={`${t.titulo} — ${t.artista}`} aria-pressed={expanded} onClick={()=>setSelected(prev=>prev&&pair04Key(prev)===pair04Key(t)&&prev.horario===t.horario?null:t)}><Pair04Cover track={t}/></button><div className="pair05-history-details" aria-hidden={!expanded} dir="ltr"><div className="pair06-history-copy"><strong>{t.titulo}</strong><span>{t.artista}</span></div></div></div>})}</div>{historyError&&<small role="status">{historyError}</small>}</div>

 </div>;
}

// R08: station artwork uses the same persisted fields as the TV player.
const pair09CoverCandidates=(c:any,slug:string)=>{
 const name=String(c.name||c.label||"").toLowerCase();
 const official=slug==="positivafm"?(/cast|podcast/.test(name)?"/player/positiva-canais/positiva-cast.png":/positiva/.test(name)?"/player/positiva-canais/positiva-video.png":""):"";
 return Array.from(new Set([official,c.cover_url,c.channel_cover_url,c.cover,c.image,c.background_url,c.logo_url,c.logo].filter((v):v is string=>typeof v==="string"&&(/^(https?:\/\/|\/(?!\/))/i.test(v)))));
};
const pair08ChannelCover=(c:any,slug="")=>pair09CoverCandidates(c,slug)[0]||"";
function Pair09ChannelArt({channel,slug}:{channel:any;slug:string}){
 const candidates=pair09CoverCandidates(channel,slug);const signature=JSON.stringify(candidates);const [index,setIndex]=useState(0);
 useEffect(()=>setIndex(0),[signature]);const source=candidates[index];
 return source?<img src={source} alt="" draggable={false} onError={()=>setIndex(i=>i+1)}/>:<Tv aria-hidden="true"/>;
}
// R07: station-driven video and independent mosaic tiles.
function Pair07Watch({videos,current,programs,clock,timezone,radioName,slug,refs,floating,onRestore}:{videos:any[];current:any;programs:any[];clock:Date;timezone:string;radioName:string;slug:string;refs:MutableRefObject<Set<HTMLMediaElement>>;floating:boolean;onRestore:()=>void}){
 const [pipOffset,setPipOffset]=useState({x:0,y:0});const pipDrag=useRef<{id:number;x:number;y:number;ox:number;oy:number;moved:boolean}|null>(null);const pipMoved=useRef(false);const pipRoot=useRef<HTMLElement>(null);
 const [videoVolume,setVideoVolume]=useState(.75);const previousVolume=useRef(.75);
 const [choice,setChoice]=useState(0);const [audible,setAudible]=useState(0);const [expanded,setExpanded]=useState(false);const [full,setFull]=useState<number|null>(null);const rail=useRef<HTMLDivElement>(null);const grid=useRef<HTMLDivElement>(null);const priorRects=useRef<Map<string,DOMRect>>(new Map());
 useEffect(()=>{if(floating)setFull(null);},[floating]);
 useLayoutEffect(()=>{if(!floating)return;const root=pipRoot.current,host=root?.parentElement;if(!root||!host)return;const clamp=()=>{const r=root.getBoundingClientRect(),h=host.getBoundingClientRect();setPipOffset(old=>({x:old.x+Math.max(h.left+4-r.left,Math.min(0,h.right-4-r.right)),y:old.y+Math.max(h.top+4-r.top,Math.min(0,h.bottom-4-r.bottom))}));};clamp();window.addEventListener("resize",clamp);return()=>window.removeEventListener("resize",clamp);},[floating]);
 const captureTiles=()=>{priorRects.current=new Map(Array.from(grid.current?.querySelectorAll<HTMLElement>("[data-tile-key]")||[]).filter(el=>el.getClientRects().length>0).map(el=>[el.dataset.tileKey||"",el.getBoundingClientRect()]));};
 useLayoutEffect(()=>{const previous=priorRects.current;priorRects.current=new Map();if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;const animations:Animation[]=[];grid.current?.querySelectorAll<HTMLElement>("[data-tile-key]").forEach(el=>{if(!el.getClientRects().length||!el.animate)return;const now=el.getBoundingClientRect();const old=previous.get(el.dataset.tileKey||"");if(old&&now.width&&now.height){animations.push(el.animate([{transformOrigin:"top left",transform:`translate(${old.left-now.left}px,${old.top-now.top}px) scale(${old.width/now.width},${old.height/now.height})`},{transformOrigin:"top left",transform:"none"}],{duration:420,easing:"cubic-bezier(.22,.65,.3,1)"}));}else if(previous.size){animations.push(el.animate([{opacity:0,transform:"translateY(12px) scale(.97)"},{opacity:1,transform:"none"}],{duration:420,easing:"ease-out"}));}});return()=>animations.forEach(a=>a.cancel());},[choice,full]);
 const upcoming=useMemo(()=>{const valid=programs.filter(p=>p.ativo!==false&&typeof p.horario_inicio==="string"&&typeof p.horario_fim==="string");const found:any[]=[];let cursor=new Date(clock);for(let i=0;i<96&&found.length<12;i++){const p=resolveEffectiveOnAir(valid,cursor,timezone).next;if(p&&p.id!==current?.id&&!found.some(x=>x.id===p.id))found.push(p);cursor=new Date(cursor.getTime()+15*60000);}return found;},[programs,clock,timezone,current?.id]);
 const mosaic=choice===-1&&videos.length>1;const picked=mosaic?videos:videos.slice(Math.min(Math.max(0,choice),Math.max(0,videos.length-1)),Math.min(Math.max(0,choice),Math.max(0,videos.length-1))+1);
 useEffect(()=>{if(audible>=videos.length)setAudible(0);if(choice>=videos.length)setChoice(0);},[videos.length,audible,choice]);
 const drag=useRef<{el:HTMLDivElement;x:number;left:number;id:number;moved:boolean}|null>(null);const suppress=useRef(false);
 const finishDrag=(e:ReactPointerEvent<HTMLDivElement>)=>{if(drag.current?.id===e.pointerId)drag.current=null;e.currentTarget.removeAttribute("data-dragging");};
 const handlers={onPointerDown:(e:ReactPointerEvent<HTMLDivElement>)=>{suppress.current=false;if(e.pointerType==="mouse"&&e.button===0)drag.current={el:e.currentTarget,x:e.clientX,left:e.currentTarget.scrollLeft,id:e.pointerId,moved:false};},onPointerMove:(e:ReactPointerEvent<HTMLDivElement>)=>{const d=drag.current;if(!d||d.el!==e.currentTarget||d.id!==e.pointerId)return;if(!(e.buttons&1)){finishDrag(e);return;}const dx=e.clientX-d.x;if(!d.moved&&Math.abs(dx)<5)return;if(!d.moved){d.moved=true;suppress.current=true;e.currentTarget.setAttribute("data-dragging","true");e.currentTarget.setPointerCapture(e.pointerId);}e.currentTarget.scrollLeft=d.left-dx;},onPointerUp:finishDrag,onPointerCancel:finishDrag,onLostPointerCapture:finishDrag,onPointerLeave:(e:ReactPointerEvent<HTMLDivElement>)=>{if(!drag.current?.moved)finishDrag(e);},onDragStart:(e:ReactMouseEvent)=>e.preventDefault(),onClickCapture:(e:ReactMouseEvent)=>{if(suppress.current&&e.detail!==0){e.preventDefault();e.stopPropagation();suppress.current=false;}}};
 const change=(i:number)=>{if(i===choice)return;captureTiles();setFull(null);setAudible(i===-1?Math.max(0,choice):0);setChoice(i);};
 return <section ref={pipRoot} className="pair07-watch" data-floating={floating} data-mosaic={mosaic} data-full={full!==null} style={floating?{transform:`translate(${pipOffset.x}px,${pipOffset.y}px)`}:undefined}><div ref={grid} className="pair07-video-grid" data-mosaic={mosaic} data-full={full!==null}>{picked.map((c,i)=><div key={c.id||c.url} className="pair07-tile" data-tile-key={String(c.id||c.url)} data-hidden={floating?(mosaic&&audible!==i):full!==null&&full!==i} data-audible={!mosaic||audible===i} onClick={()=>{if(mosaic)setAudible(i);}} onDoubleClick={e=>{if(floating)return;captureTiles();setFull(v=>v===i?null:i);if(!document.fullscreenElement)void e.currentTarget.requestFullscreen?.().catch(()=>{});else void document.exitFullscreen?.().catch(()=>{});}}>{(!floating||!mosaic||audible===i)&&<Pair07Video channel={c} muted={mosaic&&audible!==i} refs={refs} volume={videoVolume} slug={slug}/>}{mosaic&&<span className="pair07-video-label">{c.name||radioName}{audible===i&&<Volume2/>}</span>}</div>)}{!picked.length&&<p>Canal de vídeo indisponível.</p>}</div>{floating&&<><button className="pair12-pip-restore" type="button" aria-label="Voltar ao vídeo" onPointerDown={e=>{pipMoved.current=false;pipDrag.current={id:e.pointerId,x:e.clientX,y:e.clientY,ox:pipOffset.x,oy:pipOffset.y,moved:false};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{const d=pipDrag.current;if(!d||d.id!==e.pointerId)return;const dx=e.clientX-d.x,dy=e.clientY-d.y;if(Math.hypot(dx,dy)>5){d.moved=true;pipMoved.current=true;}if(!d.moved)return;const root=pipRoot.current,host=root?.parentElement;if(!root||!host)return;const r=root.getBoundingClientRect(),h=host.getBoundingClientRect();setPipOffset({x:Math.max(pipOffset.x+h.left+8-r.left,Math.min(pipOffset.x+h.right-8-r.right,d.ox+dx)),y:Math.max(pipOffset.y+h.top+4-r.top,Math.min(pipOffset.y+h.bottom-4-r.bottom,d.oy+dy))});}} onPointerUp={()=>{pipDrag.current=null;}} onPointerCancel={()=>{pipDrag.current=null;pipMoved.current=true;}} onLostPointerCapture={()=>{pipDrag.current=null;}} onClick={()=>{if(!pipMoved.current)onRestore();pipMoved.current=false;}}/></>}
 <div className="pair07-programs" ref={rail} {...handlers} onScroll={e=>{if(e.currentTarget.scrollLeft<3)setExpanded(false);}}><article className="pair07-current"><div><b>Agora</b><strong>{current?.nome||"Programação ao vivo"}</strong><small>{current?`${String(current.horario_inicio).slice(0,5)} – ${String(current.horario_fim).slice(0,5)}`:""}</small><small>{current?.apresentador_nome||""}</small><div className="pair09-video-volume pair11-volume" onPointerDown={e=>e.stopPropagation()}><Volume2 aria-hidden="true"/><input type="range" min="0" max="1" step=".01" value={videoVolume} style={{"--pair10-volume":`${videoVolume*100}%`} as CSSProperties} aria-label="Ajustar volume do vídeo" onChange={e=>{const v=Number(e.target.value);if(v>0)previousVolume.current=v;setVideoVolume(v);}}/><button type="button" aria-label={videoVolume===0?"Restaurar volume":"Silenciar vídeo"} aria-pressed={videoVolume===0} onClick={()=>{if(videoVolume>0){previousVolume.current=videoVolume;setVideoVolume(0);}else setVideoVolume(previousVolume.current||.75);}}><VolumeX/></button></div></div>{!expanded&&upcoming.length>0&&<button aria-label="Próximos programas" onClick={()=>{setExpanded(true);const el=rail.current;if(el)requestAnimationFrame(()=>el.scrollTo({left:el.clientWidth,behavior:"smooth"}));}}><Plus/></button>}</article>{upcoming.map((p,i)=><article key={p.id||i} className="pair07-next"><small>{String(p.horario_inicio).slice(0,5)}</small><strong>{p.nome}</strong><small>{p.apresentador_nome||""}</small></article>)}</div>
 <div className="pair07-channels" {...handlers}>{videos.map((c,i)=><button key={c.id||c.url} aria-label={c.name||radioName} aria-pressed={choice===i} onClick={()=>void change(i)}><Pair09ChannelArt channel={c} slug={slug}/>{choice===i&&<small>no ar</small>}</button>)}{videos.length>1&&<button aria-label="Mosaico" aria-pressed={mosaic} onClick={()=>void change(-1)}><Tv/></button>}</div></section>;
}
function Pair07Video({channel,muted,refs,volume,slug}:{channel:any;muted:boolean;refs:MutableRefObject<Set<HTMLMediaElement>>;volume:number;slug:string}){
 const yt=mosaicYoutubeId(channel.url);return yt?<Pair07External channel={channel} muted={muted} volume={volume} slug={slug}/>:<Pair07Direct channel={channel} muted={muted} refs={refs} volume={volume} slug={slug}/>;
}
function Pair07External({channel,muted,volume,slug}:{channel:any;muted:boolean;volume:number;slug:string}){const toggle=useRef<()=>void>(()=>{});const [status,setStatus]=useState<MosaicStatus>("loading");return <><MosaicSecondary channel={{id:String(channel.id||channel.url),label:channel.name||"Vídeo",url:channel.url,cover:pair08ChannelCover(channel,slug),available:true}} muted={muted||volume===0} volume={volume} active onStatus={setStatus} toggleRef={toggle}/>{status==="offline"&&<Pair11Offline channel={channel} slug={slug}/>}{(status==="blocked"||status==="paused")&&<button className="pair07-video-play" onClick={e=>{e.stopPropagation();toggle.current();}} aria-label="Reproduzir"><Play/></button>}</>;}
function Pair07Direct({channel,muted,refs,volume,slug}:{channel:any;muted:boolean;refs:MutableRefObject<Set<HTMLMediaElement>>;volume:number;slug:string}){const ref=useRef<HTMLVideoElement>(null);const [playing,setPlaying]=useState(false);const [loading,setLoading]=useState(true);const [error,setError]=useState("");usePair05Media(ref,channel.url,setPlaying,setError,setLoading,volume);useEffect(()=>{const el=ref.current;if(!el)return;refs.current.add(el);return()=>{refs.current.delete(el);};},[refs]);return <><video ref={ref} muted={muted} playsInline preload="auto"/>{loading?<span className="pair07-video-loading" role="status" aria-label="Carregando"><Loader2 className="pair06-spinner"/></span>:error.startsWith("Conexão indisponível")?<Pair11Offline channel={channel} slug={slug} onRetry={()=>ref.current&&pair06Controllers.get(ref.current)?.toggle()}/>:<button className="pair07-video-play" aria-label={playing?"Pausar":"Reproduzir"} onClick={e=>{e.stopPropagation();ref.current&&pair06Controllers.get(ref.current)?.toggle();}}>{playing?<Pause/>:<Play/>}</button>}</>;}

function Pair11Offline({channel,slug,onRetry}:{channel:any;slug:string;onRetry?:()=>void}){return <div className="pair11-offline"><Pair09ChannelArt channel={channel} slug={slug}/><div className="pair11-offline-copy"><span>Opa!</span><span>Esse canal está offline agora.</span><span>Volte depois.</span>{onRetry&&<button type="button" onClick={e=>{e.stopPropagation();onRetry();}}>Tentar novamente</button>}</div></div>;}

// Device names are server-owned; preview never writes to production.
type Pair10Device={id:string;code:string;name:string;linked:boolean;paired_at?:string|null};
function Pair10Devices({radioId,preview,pendingCode,pendingAt,refresh,onNamed}:{radioId?:string;preview:boolean;pendingCode:string|null;pendingAt:string|null;refresh:number;onNamed:()=>void}){
 const [devices,setDevices]=useState<Pair10Device[]>([]);const [confirmDevice,setConfirmDevice]=useState<Pair10Device|null>(null);const confirmRef=useRef<HTMLDialogElement>(null);const [name,setName]=useState("");const [edit,setEdit]=useState<string|null>(null);const [error,setError]=useState("");const [busy,setBusy]=useState(false);
 const call=async(action:string,extra:Record<string,unknown>={})=>{const {data,error}=await (playerSupabase as any).rpc("nexo_mobile_tv_manage",{p_radio:radioId,p_action:action,p_device:extra.id||null,p_code:extra.code||null,p_name:extra.name||null});if(error)throw error;return data;};
 useEffect(()=>{let alive=true;if(preview||!radioId)return;call("list").then(data=>{if(alive){setDevices(data||[]);setError("");}}).catch(()=>{if(alive)setError("Gerenciamento de TVs indisponível. Verifique a atualização do servidor.");});return()=>{alive=false;};},[radioId,preview,refresh]);
 useEffect(()=>{if(pendingCode){setName("");setEdit(null);}},[pendingCode]);
 const save=async()=>{if(!name.trim()||busy)return;setBusy(true);setError("");try{if(preview){setDevices(prev=>edit?prev.map(d=>d.id===edit?{...d,name:name.trim()}:d):[...prev,{id:crypto.randomUUID(),code:pendingCode||"",name:name.trim(),linked:true,paired_at:pendingAt}]);}else{await call("rename",{id:edit,code:pendingCode,name:name.trim()});setDevices(await call("list")||[]);}setEdit(null);setName("");onNamed();}catch{setError("Não foi possível salvar o nome da TV. Tente novamente.");}finally{setBusy(false);}};
 useEffect(()=>{const dialog=confirmRef.current;if(!confirmDevice||!dialog)return;if(!dialog.open)dialog.showModal();return()=>{if(dialog.open)dialog.close();};},[confirmDevice]);
 const remove=async(id:string)=>{if(busy)return;setBusy(true);setError("");try{if(!preview)await call("revoke",{id});setDevices(prev=>prev.filter(d=>d.id!==id));setConfirmDevice(null);}catch{setError("Não foi possível desvincular esta TV.");setConfirmDevice(null);}finally{setBusy(false);}};
 return <section className="pair10-devices"><h2>Minhas TVs</h2>{(pendingCode||edit)&&<div><label htmlFor="pair10-tv-name">Nome da TV</label><input id="pair10-tv-name" maxLength={60} placeholder="TV da sala" value={name} onChange={e=>setName(e.target.value)}/><button type="button" disabled={busy||!name.trim()} onClick={()=>void save()}>Salvar nome</button></div>}{devices.length===0&&!pendingCode&&!error&&<div className="pair11-tv-empty"><p>Nenhuma TV vinculada.</p><Tv aria-hidden="true"/></div>}{devices.map(d=><article key={d.id} className="pair11-tv-card"><Tv aria-hidden="true"/><div><strong>{d.name||"TV"}</strong><small>{d.linked?"Vinculada":"Aguardando conexão"}</small>{/^\d{4}$/.test(d.code)&&<small>Código: {d.code}</small>}{d.paired_at&&<small>{new Date(d.paired_at).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"})}</small>}<div className="pair11-tv-actions"><button type="button" disabled={busy} aria-label={`Editar nome de ${d.name||"TV"}`} onClick={()=>{setEdit(d.id);setName(d.name);}}><Pencil/></button><button type="button" disabled={busy} aria-label={`Sair de ${d.name||"TV"}`} onClick={()=>setConfirmDevice(d)}><LogOut/></button></div></div></article>)}{error&&<p role="alert">{error}</p>}{confirmDevice&&<dialog ref={confirmRef} className="pair11-tv-confirm" aria-labelledby="pair11-tv-confirm-title" onCancel={e=>{e.preventDefault();if(!busy)setConfirmDevice(null);}}><LogOut aria-hidden="true"/><h3 id="pair11-tv-confirm-title">Deseja sair da {confirmDevice.name||"TV"}?</h3><div><button type="button" autoFocus disabled={busy} onClick={()=>setConfirmDevice(null)}>Cancelar</button><button type="button" disabled={busy} onClick={()=>void remove(confirmDevice.id)}>{busy?"Saindo…":"Confirmar"}</button></div></dialog>}</section>;
}

// R12: actual station timetable, filtered by weekday in the station timezone.
function Pair12Schedule({programs,presenters,clock,timezone,slug}:{programs:any[];presenters:any[];clock:Date;timezone:string;slug:string}){
 const [day,setDay]=useState<number|null>(null);const rail=useRef<HTMLDivElement>(null);const activeRow=useRef<HTMLElement|null>(null);const drag=useRef<{id:number;y:number;top:number}|null>(null);
 const now=getZonedNow(timezone,clock);const selected=day??now.weekday;const days=["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
 const norm=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().slice(0,3);
 const rows=programs.filter(p=>p.ativo!==false&&typeof p.horario_inicio==="string"&&typeof p.horario_fim==="string"&&(!Array.isArray(p.dias_semana)||!p.dias_semana.length||p.dias_semana.some((d:unknown)=>norm(String(d))===norm(days[selected])))).sort((a,b)=>a.horario_inicio.localeCompare(b.horario_inicio));
 const live=day===null?rows.find(p=>{const a=p.horario_inicio.slice(0,5),b=p.horario_fim.slice(0,5);return a<=b?now.hhmm>=a&&now.hhmm<=b:now.hhmm>=a||now.hhmm<=b;}):null;
 useLayoutEffect(()=>{const el=rail.current,active=activeRow.current;if(el)el.scrollTop=active?Math.max(0,active.offsetTop-12):0;},[day,live?.id,rows.length]);
 const shift=(delta:number)=>{setDay(v=>((v??now.weekday)+delta+7)%7);};
 return <section className="pair12-schedule"><header><CalendarDays/><h2>Programação</h2></header><nav aria-label="Dia da programação"><button aria-label="Dia anterior" onClick={()=>shift(-1)}><ChevronLeft/></button><button aria-pressed={day===null} onClick={()=>setDay(null)}>Hoje</button>{[1,2,3,4,5,6,0].map(d=><button key={d} aria-pressed={day===d} onClick={()=>setDay(d)}>{days[d]}</button>)}<button aria-label="Próximo dia" onClick={()=>shift(1)}><ChevronRight/></button></nav><div className="pair12-timeline" ref={rail} onPointerDown={e=>{if(e.pointerType==="mouse"&&e.button===0)drag.current={id:e.pointerId,y:e.clientY,top:e.currentTarget.scrollTop};}} onPointerMove={e=>{const d=drag.current;if(!d||d.id!==e.pointerId||!(e.buttons&1))return;if(Math.abs(e.clientY-d.y)>4){e.currentTarget.setPointerCapture(e.pointerId);e.currentTarget.scrollTop=d.top+d.y-e.clientY;}}} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}}>{!rows.length&&<p>Nenhum programa cadastrado para este dia.</p>}{rows.map((p,i)=>{const active=live===p;const person=resolvePresenterForProgram(p,presenters,slug);return <article key={p.id||i} ref={active?activeRow:undefined} data-live={active}><time>{active&&<span>Agora</span>}{p.horario_inicio.slice(0,5)}</time><span className="pair12-timeline-dot"/><div className="pair12-program"><Music2 aria-hidden="true"/><div><strong>{p.nome}</strong><small>{person?.nome||p.apresentador_nome||""}</small><small>{p.horario_inicio.slice(0,5)} – {p.horario_fim.slice(0,5)}</small></div>{active&&<b>NO AR</b>}</div></article>;})}</div></section>;
}

// Camera is opened only after an explicit tap; no automatic pairing.
function Pair13Scanner({slug,onCode}:{slug:string;onCode:(code:string)=>void}){
 const [open,setOpen]=useState(false),[error,setError]=useState("");const video=useRef<HTMLVideoElement>(null);const cb=useRef(onCode);cb.current=onCode;
 useEffect(()=>{if(!open)return;let active=true;let stream:MediaStream|undefined;let timer:number|undefined;
 const stop=()=>{active=false;if(timer!==undefined)window.clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());if(video.current)video.current.srcObject=null;};
 const run=async()=>{try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error("Câmera indisponível. Abra por HTTPS ou digite o código.");
  stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}},audio:false});
  if(!active||!video.current){stream.getTracks().forEach(t=>t.stop());return;}
  const el=video.current;el.srcObject=stream;await el.play();if(!active)return;
  const Detector=(window as any).BarcodeDetector;let detector:any;try{if(Detector)detector=new Detector({formats:["qr_code"]});}catch{}
  let decode:typeof import("jsqr").default|undefined;const canvas=document.createElement("canvas");const ctx=canvas.getContext("2d",{willReadFrequently:true});
  const scan=async()=>{if(!active)return;try{if(el.readyState>=2&&el.videoWidth){let raw:string[]=[];
   if(detector){try{raw=(await detector.detect(el)).map((item:any)=>String(item.rawValue||""));}catch{detector=undefined;}}
   if(!raw.some(v=>pair19QrCode(v,slug))&&ctx){decode??=(await import("jsqr")).default;if(!active)return;const scale=Math.min(1,720/Math.max(el.videoWidth,el.videoHeight));canvas.width=Math.round(el.videoWidth*scale);canvas.height=Math.round(el.videoHeight*scale);ctx.drawImage(el,0,0,canvas.width,canvas.height);const frame=ctx.getImageData(0,0,canvas.width,canvas.height);const found=decode(frame.data,frame.width,frame.height,{inversionAttempts:"attemptBoth"});if(found)raw.push(found.data);}
   if(!active)return;for(const value of raw){const code=pair19QrCode(value,slug);if(code){stop();cb.current(code);setOpen(false);return;}}
  }}catch(e){if(active)setError("Não foi possível ler o QR. Tente novamente ou digite o código.");}
  if(active)timer=window.setTimeout(scan,250);};void scan();
 }catch(e){if(active){setError(e instanceof Error&&e.name==="NotAllowedError"?"Permita o acesso à câmera nas configurações do navegador.":e instanceof Error?e.message:"Não foi possível abrir a câmera.");stop();}}};void run();return stop;},[open,slug]);
 return <><button type="button" className="pair13-scan-button" aria-label="Ler QR Code da TV" onClick={()=>{setError("");setOpen(true);}}><QrCode/><span>Ler QR Code</span></button>{open&&<div className="pair13-scan-overlay" role="dialog" aria-modal="true" aria-label="Ler QR Code"><div className="pair13-scan-box"><video ref={video} muted playsInline autoPlay/><span className="pair13-scan-guide"/><p role="status">{error||"Enquadre o QR Code da TV"}</p><button type="button" onClick={()=>setOpen(false)}>Cancelar</button></div></div>}</>;
}

// R15: public station feed, with preview fixtures kept separate from production.
type Pair15Item={id:string;title:string;description:string;image:string;label:string;url:string;content?:string;date?:string};
function Pair15Feed({kind,slug,owner,preview}:{kind:"promotions"|"news";slug:string;owner?:string;preview:boolean}){
 const promo=kind==="promotions";const [items,setItems]=useState<Pair15Item[]>([]);const [loading,setLoading]=useState(true);const [error,setError]=useState(false);const [retry,setRetry]=useState(0);const [selected,setSelected]=useState<string|null>(null);const [detail,setDetail]=useState<string|null>(()=>new URLSearchParams(window.location.search).get("news"));
 const drag=useRef<{x:number;left:number;moved:boolean}|null>(null);const suppress=useRef(false);
 useEffect(()=>{let live=true;setLoading(true);setError(false);setItems([]);setSelected(null);
 const run=async()=>{try{let rows:Pair15Item[]=[];
 if(promo){const {data,error}=await playerSupabase.functions.invoke("public-promo-data",{body:{slug}});if(error||!data||!Array.isArray(data.promocoes))throw Error("Promoções indisponíveis");const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());rows=data.promocoes.filter((r:any)=>r.ativo!==false&&(!r.data_inicio||r.data_inicio.slice(0,10)<=today)&&(!r.data_fim||r.data_fim.slice(0,10)>=today)).map((r:any)=>({id:String(r.id),title:String(r.nome||"Promoção"),description:String(r.texto||""),image:String(r.imagem_url||""),label:r.data_fim?"Até "+String(r.data_fim).slice(0,10).split("-").reverse().join("/"):"Em andamento",url:String(r.botao_url||"")}));}
 else if(preview){rows=[{id:"n1",title:"O melhor da música está aqui",description:"Confira as novidades da programação e do mundo da música.",image:"",label:"Música",url:""},{id:"n2",title:"Novidades da rádio",description:"Acompanhe os destaques da semana.",image:"",label:"Rádio",url:""},{id:"n3",title:"Agenda de shows",description:"Veja o que vem por aí.",image:"",label:"Cultura",url:""}];}
 else if(owner){const {data,error}=await (playerSupabase as any).from("site_noticias").select("id,titulo,resumo,conteudo,created_at,imagem_url,categoria_id").eq("user_id",owner).eq("publicado",true).order("created_at",{ascending:false});if(error)throw error;const cats=await (playerSupabase as any).from("site_categorias").select("id,nome").eq("user_id",owner);rows=(data||[]).map((r:any)=>({id:String(r.id),title:String(r.titulo||"Notícia"),description:String(r.resumo||""),content:String(r.conteudo||""),date:String(r.created_at||""),image:String(r.imagem_url||""),label:String(cats.data?.find((c:any)=>c.id===r.categoria_id)?.nome||"Notícias"),url:""}));}
 if(live)setItems(rows);}catch{if(live)setError(true);}finally{if(live)setLoading(false);}};void run();return()=>{live=false;};},[kind,slug,owner,preview,retry]);
 const active=items.find(i=>i.id===selected)||items[0];const safe=(url:string)=>/^https?:\/\//i.test(url)||/^\/(?!\/)/.test(url)?url:"";
 const art=(item:Pair15Item)=><div className="pair15-art">{safe(item.image)?<img src={safe(item.image)} alt="" onError={e=>{e.currentTarget.style.visibility="hidden";}}/>:promo?<Gift/>:<Newspaper/>}</div>;
 const article=items.find(i=>i.id===detail);
 const shareLink=(item:Pair15Item)=>{const u=new URL(`/${encodeURIComponent(slug)}/mobile`,window.location.origin);u.searchParams.set("news",item.id);return u.href;};
 const [shareNotice,setShareNotice]=useState("");
 const detailRoot=useRef<HTMLElement>(null);useLayoutEffect(()=>{if(article)detailRoot.current?.parentElement?.scrollTo({top:0});},[article?.id]);
 const share=async(item:Pair15Item)=>{try{if(navigator.share){await navigator.share({title:item.title,url:shareLink(item)});}else{await navigator.clipboard.writeText(shareLink(item));setShareNotice("Link copiado.");}}catch(e){if((e as Error).name!=="AbortError")setShareNotice("Não foi possível compartilhar.");}};
 if(article&&!promo)return <section ref={detailRoot} className="pair18-news-detail"><button type="button" className="pair18-news-back" onClick={()=>{setDetail(null);setShareNotice("");}}><ChevronLeft/> Voltar às notícias</button>{art(article)}<div className="pair18-news-paper"><time dateTime={article.date}>{article.date&&!Number.isNaN(Date.parse(article.date))?new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"}).format(new Date(article.date)):preview?"Prévia visual":"Data não informada"}</time><h2>{article.title}</h2><div className="pair18-news-body" dangerouslySetInnerHTML={{__html:DOMPurify.sanitize(article.content||article.description,{ALLOWED_TAGS:["p","br","b","strong","em","i","ul","ol","li","blockquote","h2","h3"],ALLOWED_ATTR:[]})}}/><div className="pair18-news-share"><a href={"https://wa.me/?text="+encodeURIComponent(article.title+" "+shareLink(article))} target="_blank" rel="noopener noreferrer">WhatsApp</a><a href={"https://www.facebook.com/sharer/sharer.php?u="+encodeURIComponent(shareLink(article))} target="_blank" rel="noopener noreferrer">Facebook</a><button type="button" onClick={()=>void share(article)}>Compartilhar</button></div>{shareNotice&&<p role="status">{shareNotice}</p>}</div></section>;
 if(!promo){const summary=(value:string)=>{const doc=new DOMParser().parseFromString(DOMPurify.sanitize(value,{ALLOWED_TAGS:[],ALLOWED_ATTR:[]}),"text/html");return (doc.body.textContent||"").replace(/\s+/g," ").trim();};return <section className="pair15-feed pair19-news"><h2>Notícias</h2>{loading?<p role="status">Carregando…</p>:error?<div role="alert"><p>Não foi possível carregar as notícias.</p><button onClick={()=>setRetry(v=>v+1)}>Tentar novamente</button></div>:!active?<p>Nenhuma notícia disponível.</p>:<><article className="pair19-news-feature">{art(active)}<div className="pair19-news-copy"><small>{active.label}</small><h3>{active.title}</h3><p>{summary(active.description||active.content||"")}</p><button type="button" className="pair18-read-more" aria-label={"Ler notícia: "+active.title} onClick={()=>setDetail(active.id)}><Plus/></button></div></article>{items.length>1&&<><h3 className="pair19-news-heading">Mais notícias</h3><div className="pair19-news-grid">{items.slice(1).map(item=><article key={item.id}>{art(item)}<div className="pair19-news-copy"><small>{item.label}</small><h3>{item.title}</h3><button type="button" className="pair18-read-more" aria-label={"Ler notícia: "+item.title} onClick={()=>setDetail(item.id)}><Plus/></button></div></article>)}</div></>}</>}</section>;}
 return <section className="pair15-feed"><h2>{promo?"Promoções":"Notícias"}</h2>{loading?<p role="status">Carregando…</p>:error?<div role="alert"><p>Não foi possível carregar o conteúdo.</p><button onClick={()=>setRetry(v=>v+1)}>Tentar novamente</button></div>:!active?<p>Nenhum conteúdo disponível no momento.</p>:<><article className="pair15-feature">{art(active)}<div><small>{active.label}</small><h3>{active.title}</h3><p>{active.description}</p>{!promo&&<button type="button" className="pair18-read-more" aria-label={"Ler notícia: "+active.title} onClick={()=>setDetail(active.id)}><Plus/></button>}{promo&&safe(active.url)&&<a href={safe(active.url)} target="_blank" rel="noopener noreferrer">Participar</a>}</div></article><h3>{promo?"Mais promoções":"Mais notícias"}</h3><div className="pair15-rail" onPointerDown={e=>{suppress.current=false;if(e.pointerType==="mouse"&&e.button===0)drag.current={x:e.clientX,left:e.currentTarget.scrollLeft,moved:false};}} onPointerMove={e=>{const d=drag.current;if(!d||!e.buttons)return;if(Math.abs(e.clientX-d.x)>5){d.moved=true;suppress.current=true;e.currentTarget.setPointerCapture(e.pointerId);}if(d.moved)e.currentTarget.scrollLeft=d.left+d.x-e.clientX;}} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onClickCapture={e=>{if(suppress.current){e.preventDefault();e.stopPropagation();suppress.current=false;}}}>{items.filter(i=>i.id!==active.id).map(i=><button key={i.id} onClick={()=>promo?setSelected(i.id):setDetail(i.id)}>{art(i)}<small>{i.label}</small><strong>{i.title}</strong>{promo?<ChevronRight/>:<span className="pair18-read-more" aria-label="Ler mais"><Plus/></span>}</button>)}</div></>}</section>;
}


// R16: render the original editorial HTML safely, including legacy escaped markup.
function pair16Mechanic(value:string):string {
  let html=value;
  for(let i=0;i<2;i++){
    if(!/&(?:amp;)?(?:lt;|gt;|nbsp;|#160;)/i.test(html))break;
    html=html.replace(/&amp;(?=(?:lt|gt|nbsp|#160|quot|amp|#39);)/gi,"&");
    if(!/<[a-z][\s\S]*>/i.test(html)&&/&lt;[a-z]/i.test(html)){
      const decoder=document.createElement("textarea");decoder.innerHTML=html;html=decoder.value;
    }else break;
  }
  return DOMPurify.sanitize(html.replace(/&amp;nbsp;/gi,"&nbsp;"),{ALLOWED_TAGS:["p","br","b","strong","i","em","u","ul","ol","li","h2","h3","h4","blockquote","div","span"],ALLOWED_ATTR:[]});
}
function pair16ImageUrl(value:unknown):string {
  if(typeof value!=="string")return "";
  const url=value.trim();
  return /^https?:\/\//i.test(url)||/^\/(?!\/)/.test(url)?url:"";
}
type Pair16Promo=Pair15Item & {fallback:string};
function Pair16PromoArt({item}:{item:Pair16Promo}){
  const [failed,setFailed]=useState(0);const urls=[...new Set([item.image,item.fallback].map(pair16ImageUrl).filter(Boolean))];
  useEffect(()=>setFailed(0),[item.id,item.image,item.fallback]);
  return <div className="pair15-art pair16-promo-art">{urls[failed]?<img key={urls[failed]} src={urls[failed]} alt={item.title} onError={()=>setFailed(n=>n+1)}/>:<span><Gift aria-hidden="true"/>Imagem indisponível</span>}</div>;
}
function Pair16Promotions({slug,owner,userId,preview,onTotal}:{slug:string;owner?:string;userId?:string;preview:boolean;onTotal:(total:number)=>void}){
  const [items,setItems]=useState<Pair16Promo[]>([]);const [selected,setSelected]=useState<Pair16Promo|null>(null);const [loading,setLoading]=useState(true);const [error,setError]=useState(false);const [retry,setRetry]=useState(0);const [registered,setRegistered]=useState<Set<string>>(new Set());const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");const dialog=useRef<HTMLDialogElement>(null);const scope=useRef("");scope.current=String(owner)+":"+String(userId)+":"+preview;
  useEffect(()=>{let live=true;setLoading(true);setError(false);setSelected(null);setItems([]);setRegistered(new Set());const load=async()=>{try{
    const today=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});let rows:any[]=[];let loaded=false;
    if(owner){const pageSize=100;let offset=0;for(;;){const {data,error}=await (playerSupabase as any).rpc("nexo_mobile_promotions_page",{p_radio:owner,p_offset:offset});if(error||!Array.isArray(data)){rows=[];break;}rows.push(...data);if(data.length<pageSize){loaded=true;break;}offset+=pageSize;}}
    if(!loaded){const {data,error}=await playerSupabase.functions.invoke("public-promo-data",{body:{slug}});if(error||!Array.isArray(data?.promocoes))throw Error("Promoções indisponíveis");rows=data.promocoes;}
    const visible=rows.filter(r=>r.id&&r.ativo!==false&&(!r.data_inicio||String(r.data_inicio).slice(0,10)<=today)&&(!r.data_fim||String(r.data_fim).slice(0,10)>=today)).map(r=>({id:String(r.id),title:String(r.nome||"Promoção"),description:String(r.texto||""),image:String(r.imagem_url||""),fallback:String(r.banner_l_url||""),label:r.data_fim?"Até "+String(r.data_fim).slice(0,10).split("-").reverse().join("/"):"Em andamento",url:""}));
    if(!live)return;setItems(Array.from(new Map<string,Pair16Promo>(visible.map(r=>[r.id,r])).values()));
    if(userId&&!preview&&owner){const {data,error}=await (playerSupabase as any).rpc("nexo_mobile_promotion_status",{p_radio:owner});if(live&&!error&&Array.isArray(data))setRegistered(new Set(data.map(String)));}
  }catch{if(live)setError(true);}finally{if(live)setLoading(false);}};void load();return()=>{live=false;};},[slug,owner,userId,preview,retry]);
  useEffect(()=>{const el=dialog.current;if(selected&&el&&!el.open)el.showModal();else if(!selected&&el?.open)el.close();},[selected]);
  const open=(item:Pair16Promo)=>{setMessage("");setSelected(item);};
  const close=()=>{if(!busy)setSelected(null);};
  const enroll=async()=>{if(!selected||busy||registered.has(selected.id))return;if(preview){setMessage("Prévia visual: nenhuma inscrição ou moeda real será registrada.");return;}if(!userId||!owner){setMessage("Entre com sua conta para participar.");return;}const id=selected.id;const start=scope.current;setBusy(true);setMessage("");try{const {data,error}=await (playerSupabase as any).rpc("nexo_mobile_promotion_enroll",{p_radio:owner,p_promotion:id});if(error||!data||typeof data.total!=="number")throw Error("Inscrição não confirmada");if(scope.current!==start)return;setRegistered(old=>new Set([...old,id]));onTotal(data.total);setMessage(data.awarded?"Inscrição confirmada! Você ganhou 2,5 moedas.":"Você já está inscrito nesta promoção.");}catch{if(scope.current===start)setMessage("Não foi possível confirmar a inscrição. Tente novamente mais tarde.");}finally{if(scope.current===start)setBusy(false);}};
  return <section className="pair15-feed pair16-promotions"><h2>Promoções</h2>{loading?<p role="status">Carregando…</p>:error?<div role="alert"><p>Não foi possível carregar as promoções.</p><button type="button" onClick={()=>setRetry(v=>v+1)}>Tentar novamente</button></div>:items.length===0?<p>Nenhuma promoção vigente no momento.</p>:<div className="pair16-promo-grid">{items.map((item,i)=><button type="button" className={i===0?"pair16-promo-card featured":"pair16-promo-card"} key={item.id} onClick={()=>open(item)}><Pair16PromoArt item={item}/><span className="pair16-card-body"><small>{item.label}</small><strong>{item.title}</strong><span>{registered.has(item.id)?"Inscrito":"Ver promoção"}<ChevronRight aria-hidden="true"/></span></span></button>)}</div>}
  <dialog ref={dialog} className="pair16-promo-dialog" aria-labelledby="pair16-promo-title" onCancel={e=>{e.preventDefault();close();}} onClose={()=>{if(!busy)setSelected(null);}} onClick={e=>{if(e.target===e.currentTarget)close();}}>{selected&&<div className="pair16-dialog-body"><Pair16PromoArt item={selected}/><h2 id="pair16-promo-title">{selected.title}</h2><small>{selected.label}</small><div className="pair16-mechanic" dangerouslySetInnerHTML={{__html:pair16Mechanic(selected.description)}}/>{message&&<p role="status">{message}</p>}<div className="pair16-dialog-actions"><button type="button" disabled={busy||registered.has(selected.id)} onClick={()=>void enroll()}>{busy?"Inscrevendo…":registered.has(selected.id)?"Inscrito":"Inscrever-se"}</button><button type="button" disabled={busy} onClick={close}>Fechar</button></div></div>}</dialog></section>;
}
