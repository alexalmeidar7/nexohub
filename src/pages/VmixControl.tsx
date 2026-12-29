import React, { useState, useEffect, useRef, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { LogOut, Loader2, Layout, Cpu, ChevronLeft, Clock, Wifi, WifiOff, Maximize2, Minimize2 } from "lucide-react";
const VmixPage = React.lazy(() => import("@/components/VmixPage"));
import { useAuth, clearSignOutFlag } from "@/hooks/useAuth";
import vmixControlLogo from "@/assets/logo-mixcontrol.png";
import cleanVmixControlLogo from "@/assets/logo-vmixcontrol-clean.png";
import nexoLogo from "@/assets/logo-nxo.png";
import VmixControlSkeleton from "@/components/skeletons/VmixControlSkeleton";
import { stationNow } from "@/lib/stationZone";
import "@/styles/vmix-flat-palette.css";

const LINK_TEXT = { ok: "vMix conectado", problem: "Problema na conexão com o vMix, tentando de novo", off: "vMix não conectado" } as const;

type VmixControlProps = {
  forcedConnected?: boolean;
  cleanLayout?: boolean;
  automationMode?: boolean;
  /** Local House Mix only: the station's single local login; no cloud session or query. */
  localAccount?: { email: string };
};

export default function VmixControl({ forcedConnected = false, cleanLayout = false, automationMode = false, localAccount }: VmixControlProps) {
  const auth = useAuth();
  const user = localAccount ? ({ id: "local", email: localAccount.email, user_metadata: {} } as unknown as typeof auth.user) : auth.user;
  const loading = localAccount ? false : auth.loading;
  const signOut = auth.signOut;
  const navigate = useNavigate();
  const buttonPreviewMode = new URLSearchParams(window.location.search).get("buttonPreview");
  const isButtonDevicePreview = ["mobile", "tablet", "desktop"].includes(buttonPreviewMode || "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [signing, setSigning] = useState(false);
  const [headerTime, setHeaderTime] = useState(() => new Date());
  const [vmixOnline, setVmixOnline] = useState(false);
  const [vmixConnecting, setVmixConnecting] = useState(false), lostAt = useRef(Date.now());
  const [fullscreen, setFullscreen] = useState(false);
  const [operation, setOperation] = useState<{label:string; remote:boolean; message?:string}>({label:"",remote:false});
  useEffect(() => {
    const refresh = () => { if (window.houseMixDesktop) void window.houseMixDesktop.getWindowState().then(s => setFullscreen(s.fullscreen)).catch(() => {}); else setFullscreen(Boolean(document.fullscreenElement)); };
    const status = (e: Event) => setOperation((e as CustomEvent).detail);
    window.addEventListener("vmix-operation-status", status);
    document.addEventListener("fullscreenchange", refresh);
    refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => { window.clearInterval(timer); window.removeEventListener("vmix-operation-status", status); document.removeEventListener("fullscreenchange", refresh); };
  }, []);
  const toggleFullscreen = async () => {
    try { if (window.houseMixDesktop) setFullscreen(await window.houseMixDesktop.toggleFullscreen()); else if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { /* native/browser may deny fullscreen */ }
  };
  // The separate vMix Control outside the station says so in the same place.
  const [away, setAway] = useState(false);
  useEffect(() => {
    const program = (window as unknown as { houseMixModule?: { station(operation: string): Promise<{ route?: string }>; onAccess(listen: (news: { route?: string }) => void): () => void } }).houseMixModule;
    if (!program) return;
    void program.station("status").then(value => setAway(value.route === "internet")).catch(() => {});
    return program.onAccess(news => { if (news.route) setAway(news.route === "internet"); });
  }, []);
  const [headerStudioName, setHeaderStudioName] = useState("");
  const [showBridgePairing, setShowBridgePairing] = useState(false);
  const [bridgePairingCode, setBridgePairingCode] = useState("");
  const [bridgePairingError, setBridgePairingError] = useState("");
  const [bridgePairingLoading, setBridgePairingLoading] = useState(false);
  const [bridgeDeviceStatus, setBridgeDeviceStatus] = useState<{ connected: boolean; deviceName?: string | null }>({ connected: false });

  const createBridgePairing = async () => {
    setBridgePairingLoading(true);
    setBridgePairingError("");
    setBridgePairingCode("");
    setShowBridgePairing(true);
    const { data, error } = await supabase.functions.invoke("vmix-bridge-pairing");
    setBridgePairingLoading(false);
    if (error || !data?.pairingCode) {
      setBridgePairingError(error?.message || "Não foi possível gerar o código. Verifique se as funções do Bridge foram publicadas.");
      return;
    }
    setBridgePairingCode(data.pairingCode);
  };


  useEffect(() => {
    if (!user || !automationMode || isButtonDevicePreview || localAccount) { setBridgeDeviceStatus({ connected: false }); return; }
    let cancelled = false;
    const refreshBridgeStatus = async () => {
      const { data, error } = await supabase.functions.invoke("vmix-bridge-status");
      if (!cancelled && !error && data) setBridgeDeviceStatus({ connected: Boolean(data.connected), deviceName: data.deviceName || null });
      else if (!cancelled && error) setBridgeDeviceStatus({ connected: false });
    };
    void refreshBridgeStatus();
    const interval = window.setInterval(() => void refreshBridgeStatus(), 15000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [user?.id, automationMode, isButtonDevicePreview, localAccount]);

  useEffect(() => {
    const timer = window.setInterval(() => setHeaderTime(new Date()), 1000);
    const updateStatus = (event: Event) => {
      const { connected, connecting } = (event as CustomEvent).detail ?? {};
      setVmixConnecting(Boolean(connecting));
      setVmixOnline(old => { if (old && !connected) lostAt.current = Date.now(); return Boolean(connected); });
    };
    const updateStudio = (event: Event) => setHeaderStudioName(String((event as CustomEvent).detail?.studioName || "").trim());
    window.addEventListener("vmix-connection-status", updateStatus);
    window.addEventListener("vmix-studio-name", updateStudio);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("vmix-connection-status", updateStatus);
      window.removeEventListener("vmix-studio-name", updateStudio);
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSigning(true);
    clearSignOutFlag();
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) setError(cleanLayout ? "Usuário/e-mail ou senha incorretos." : "E-mail ou senha incorretos.");
    setSigning(false);
  };

  const handleLogout = async () => {
    await signOut();
  };

  // Green: the vMix answers. Yellow: connecting, just opened, or it stopped answering less than a minute ago. Red: no connection.
  const link = vmixOnline ? "ok" : vmixConnecting || Date.now() - lostAt.current < 60_000 ? "problem" : "off";
  const clock = [stationNow(headerTime).getHours(), stationNow(headerTime).getMinutes(), stationNow(headerTime).getSeconds()].map(part => String(part).padStart(2, "0")).join(":");

  if (loading) return <VmixControlSkeleton cleanLayout={cleanLayout} />;

  // The clean House Mix-inspired layout is opt-in and is enabled only on /vmix-control.
  if (cleanLayout) {
    return (
      <div className="vmix-flat-palette relative min-h-screen w-full overflow-hidden flex flex-col" style={{ backgroundColor: "#111111", color: "#fff" }}>
        {!isButtonDevicePreview && (
        <header className="w-full px-4 sm:px-8 pt-6 sm:pt-8 shrink-0 relative z-20">
          <div className="relative mx-auto w-full max-w-[1656px] min-h-[54px] sm:min-h-[56px] rounded-full flex items-center px-5 sm:px-8 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]" style={{ backgroundColor: "rgba(13, 31, 62, 0.78)", backdropFilter: "blur(8px) saturate(115%)", WebkitBackdropFilter: "blur(8px) saturate(115%)" }}>
            <img src={cleanVmixControlLogo} alt="Nexo vMix Control" className="block h-auto max-h-[17px] w-auto max-w-full object-contain object-left" />

            {user && automationMode && !isButtonDevicePreview && (
              bridgeDeviceStatus.connected ? (
                <div role="status" title="Nexo Bridge ativo neste computador" className="ml-auto mr-3 inline-flex max-w-[48%] shrink items-center gap-2 rounded-lg border border-emerald-300/30 bg-emerald-600 px-3 py-2 text-[10px] font-extrabold uppercase tracking-wide text-white shadow-[0_0_18px_rgba(16,185,129,0.18)]">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-white animate-pulse" />
                  <span className="truncate">Ponte remota conectado ao {bridgeDeviceStatus.deviceName || "computador do estúdio"}</span>
                </div>
              ) : null
            )}
            {user && (
              <div className="ml-auto flex items-center gap-3 pl-4">
                <div className="relative group/account">
                  <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full bg-[#0055ff] text-white text-sm font-bold uppercase transition-colors hover:bg-[#0042A3] focus:outline-none focus:ring-2 focus:ring-[#0065F9]/50" title="Conta do usuário" aria-label="Abrir menu da conta">
                    {(String(user.user_metadata?.full_name || user.user_metadata?.name || user.email || "U").trim()[0] || "U").toUpperCase()}
                  </button>
                  <div className="invisible opacity-0 group-hover/account:visible group-hover/account:opacity-100 group-focus-within/account:visible group-focus-within/account:opacity-100 absolute right-0 top-full z-50 mt-2 w-64 rounded-xl bg-[#242424] p-4 text-white transition-opacity duration-150">
                    <p className="truncate text-sm font-semibold">{String(user.user_metadata?.full_name || user.user_metadata?.name || "Usuário")}</p>
                    <p className="mt-1 truncate text-xs text-white/60">{user.email}</p>
                    <button onClick={handleLogout} className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#333333] px-3 py-2 text-sm font-semibold transition-colors hover:bg-[#444444]">
                      <LogOut size={15} /> Sair
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </header>
        )}

        <main className="relative flex-1 flex items-center justify-center px-4 py-8 sm:py-10">
          {!user ? (
            <form onSubmit={handleLogin} className="w-full max-w-[380px] min-h-[438px] rounded-[28px] px-8 py-9 sm:px-8 flex flex-col" style={{ backgroundColor: "#aaa", color: "#222" }}>
              <h1 className="mb-7 text-[18px] font-medium tracking-tight">login de acesso</h1>
              {error && <div className="mb-3 rounded-lg bg-red-100/80 px-3 py-2 text-xs font-medium text-red-800" role="alert">{error}</div>}
              <div className="flex flex-col gap-3">
                <input type="text" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="usuário" aria-label="Usuário ou e-mail" className="h-[51px] w-full rounded-full border-0 bg-white px-5 text-[15px] text-[#222] outline-none placeholder:text-[#b8b8b8] focus:ring-2 focus:ring-[#0055ff]/25" />
                <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="********" aria-label="Senha" className="h-[51px] w-full rounded-full border-0 bg-white px-5 text-[15px] text-[#222] outline-none placeholder:text-[#b8b8b8] focus:ring-2 focus:ring-[#0055ff]/25" />
              </div>
              <button type="submit" disabled={signing} className="mt-3 inline-flex h-[51px] w-fit min-w-[101px] items-center justify-center gap-2 rounded-full bg-[#292929] px-7 text-sm font-medium text-white hover:bg-[#202020] disabled:cursor-wait disabled:opacity-60">
                {signing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {signing ? "entrando" : "entrar"}
              </button>
              <div className="mt-auto pt-10 text-[15px] leading-[1.4] text-[#292929]">
                <p className="font-semibold">esqueceu login ou senha?</p>
                <p>fale com o suporte</p>
              </div>
            </form>
          ) : (
            <div className="w-full h-full min-h-[480px]" style={{ color: "#fff" }}>
              <Suspense fallback={<div className="w-full min-h-[480px]" />}><VmixPage forcedConnected={forcedConnected || (Boolean(window.houseMixDesktop?.isDesktop) && new URLSearchParams(window.location.search).get("resumeVmix") === "1")} cleanLayout /></Suspense>
            </div>
          )}
        </main>

        <footer className="pointer-events-none absolute bottom-5 sm:bottom-7 left-5 sm:left-8 lg:left-[max(32px,calc((100vw-1656px)/2))] z-10">
          <img src={nexoLogo} alt="Nexo soluções visuais" className="block h-auto w-[104px] sm:w-[119px] object-contain" />
        </footer>
      </div>
    );
  }

  // Original layout retained for /vmix-control/switcher and any other callers.
  if (!user) {
    return (
      <div className="vmix-flat-palette relative min-h-screen w-full flex items-center justify-center overflow-hidden px-4 py-10" style={{ backgroundColor: "#080d18", color: "#fff", backgroundImage: "radial-gradient(ellipse at 15% 0%, rgba(0,101,249,0.22), transparent 42%), radial-gradient(ellipse at 100% 100%, rgba(0,66,163,0.18), transparent 45%)" }}>
        <form onSubmit={handleLogin} className="relative w-full max-w-[360px] rounded-[22px] px-7 py-8 sm:px-8 flex flex-col gap-5" style={{ backgroundColor: "rgba(9,16,29,0.92)", border: "1px solid rgba(59,130,246,0.28)", boxShadow: "0 24px 80px rgba(0,0,0,0.38)", backdropFilter: "blur(16px)" }}>
          <div className="flex flex-col items-center gap-3 mb-1">
            <img src={cleanVmixControlLogo} alt="NEXO VMIX CONTROL" className="h-[18px] w-auto max-w-[220px] object-contain opacity-95" />
            <p className="text-[9px] font-semibold uppercase tracking-[0.22em] text-center" style={{ color: "#aab7ca" }}>Faça login para acessar o controle</p>
          </div>
          {error && <div className="text-xs text-center font-medium px-3 py-2 rounded-lg" style={{ backgroundColor: "rgba(220,38,38,0.12)", color: "#fca5a5", border: "1px solid rgba(248,113,113,0.25)" }} role="alert">{error}</div>}
          <div className="flex flex-col gap-2">
            <label className="text-[9px] font-bold uppercase tracking-[0.18em]" style={{ color: "#b9c7dc" }}>E-mail</label>
            <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="seu@email.com" className="w-full px-4 py-3 rounded-xl text-sm outline-none transition-all focus:ring-2 focus:ring-blue-500/30" style={{ backgroundColor: "rgba(255,255,255,0.035)", color: "#fff", border: "1px solid rgba(148,163,184,0.3)" }} />
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-[9px] font-bold uppercase tracking-[0.18em]" style={{ color: "#b9c7dc" }}>Senha</label>
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className="w-full px-4 py-3 rounded-xl text-sm outline-none transition-all focus:ring-2 focus:ring-blue-500/30" style={{ backgroundColor: "rgba(255,255,255,0.035)", color: "#fff", border: "1px solid rgba(148,163,184,0.3)" }} />
          </div>
          <button type="submit" disabled={signing} className="mt-1 w-full py-3 rounded-xl text-[11px] font-extrabold uppercase tracking-[0.16em] flex items-center justify-center gap-2 transition-all hover:brightness-110 disabled:opacity-50" style={{ background: "linear-gradient(105deg, #0065F9, #0052d4)", color: "#fff", boxShadow: "0 8px 24px rgba(0,101,249,0.22)" }}>
            {signing ? <Loader2 className="animate-spin" size={16} /> : null}
            {signing ? "Entrando..." : "Entrar"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className={`vmix-flat-palette min-h-screen flex flex-col ${automationMode && !isButtonDevicePreview ? "vmix-b-page" : ""}`} style={{ backgroundColor: "#111111" }}>
      <header className="w-full shrink-0 px-0 pt-1 sm:pt-2 relative z-20">
        <div className={`vb-head relative mx-auto flex w-full max-w-[1440px] min-h-[44px] items-center justify-between px-4 sm:px-6 ${automationMode && !isButtonDevicePreview ? "rounded-full border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]" : isButtonDevicePreview ? "rounded-none" : "rounded-xl"}`} style={automationMode ? { backgroundColor: "rgba(13, 31, 62, 0.78)", backdropFilter: "blur(8px) saturate(115%)", WebkitBackdropFilter: "blur(8px) saturate(115%)" } : { backgroundColor: "#242424" }}>
          <div className="flex min-w-0 max-w-[34%] shrink-0 items-center gap-3">
            
            <img src={cleanVmixControlLogo} alt="Nexo vMix Control" className="pointer-events-none block h-auto max-h-[14px] w-auto min-w-0 object-contain object-left" />
          </div>
          {user && automationMode && !isButtonDevicePreview && (
            bridgeDeviceStatus.connected ? (
              <div role="status" title="Nexo Bridge ativo neste computador" className="ml-auto mr-3 inline-flex max-w-[48%] shrink items-center gap-2 rounded-lg border border-emerald-300/30 bg-emerald-600 px-3 py-2 text-[10px] font-extrabold uppercase tracking-wide text-white shadow-[0_0_18px_rgba(16,185,129,0.18)]">
                <span className="h-2 w-2 shrink-0 rounded-full bg-white animate-pulse" />
                <span className="truncate">Ponte remota conectado ao {bridgeDeviceStatus.deviceName || "computador do estúdio"}</span>
              </div>
) : null
          )}
          {automationMode && !isButtonDevicePreview && <>
            <div role="status" className="vb-link ml-4 mr-auto" data-state={link} title={operation.message || LINK_TEXT[link]}>{link === "off" ? <WifiOff size={15}/> : <Wifi size={15}/>}<span>{away ? "Fora da rádio" : operation.label || "Operação local"}</span><span className="sr-only">{LINK_TEXT[link]}</span></div>
            <time className="vb-clock" aria-label={clock}><s aria-hidden>88:88:88</s><span aria-hidden>{clock}</span></time>
            <button type="button" onClick={() => void toggleFullscreen()} aria-label={fullscreen ? "Sair da tela cheia" : "Tela cheia"} title={fullscreen ? "Sair da tela cheia" : "Tela cheia"} className="inline-flex shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-white hover:bg-white/20">{fullscreen ? <Minimize2 size={13}/> : <Maximize2 size={13}/>}</button>
          </>}
          {user && !automationMode && (
            <div className="ml-auto flex shrink-0 items-center gap-1.5" title={vmixOnline ? "vMix conectado" : "vMix desconectado"}>
              {vmixOnline ? <Wifi size={13} className="text-emerald-400" /> : <WifiOff size={13} className="text-red-400" />}
              <span className={`text-[9px] font-bold uppercase tracking-wide ${vmixOnline ? "text-emerald-400" : "text-red-400"}`}>{vmixOnline ? "Conectado" : "Desconectado"}</span>
            </div>
          )}
        </div>
      </header>
      {showBridgePairing && automationMode && !isButtonDevicePreview && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#020817]/80 p-4 backdrop-blur-md" role="dialog" aria-modal="true" aria-labelledby="bridge-pairing-title">
          <div className="w-full relative w-full max-w-[440px] overflow-hidden rounded-[24px] border border-[#29456f] bg-gradient-to-br from-[#14294b] via-[#0c1b34] to-[#071326] p-6 text-white shadow-[0_24px_80px_rgba(0,0,0,.55)]">
            <div className="flex items-start justify-between gap-4">
              <div><h2 id="bridge-pairing-title" className="text-lg font-bold">Ponte remota NexoHub</h2><p className="mt-2 text-sm text-white/65">Vincule o computador do estúdio para controlar o vMix pela rede.</p></div>
              <button type="button" onClick={() => setShowBridgePairing(false)} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-white/70 transition hover:bg-white/10" aria-label="Fechar">✕</button>
            </div>
            {bridgePairingLoading ? <p className="mt-6 text-sm text-white/70">Preparando conexão segura…</p> : null}
            {bridgePairingError ? <p className="mt-5 rounded-xl border border-rose-400/25 bg-rose-500/10 p-3 text-sm text-rose-200">{bridgePairingError}</p> : null}
            {bridgePairingCode ? <div className="mt-5 rounded-2xl border border-blue-300/20 bg-[#071326]/75 p-5">
              <p className="text-xs uppercase tracking-widest text-white/50">CÓDIGO DE PAREAMENTO</p>
              <p className="my-4 break-all text-center font-mono text-3xl font-extrabold tracking-[.24em]">{bridgePairingCode}</p>
              <button type="button" onClick={() => navigator.clipboard.writeText(bridgePairingCode)} className="w-full rounded-xl bg-gradient-to-r from-[#1768ff] to-[#0751cf] px-4 py-3 text-sm font-bold shadow-lg shadow-blue-950/40 transition hover:brightness-110">Copiar código</button>
            </div> : null}
            <p className="mt-4 rounded-xl border border-white/[.07] bg-white/[.035] p-3 text-xs leading-relaxed text-slate-400">Use o código no NexoHub Bridge do computador do estúdio. Não compartilhe o token gerado após o pareamento.</p>
            <div className="mt-5 flex justify-between gap-3 border-t border-white/10 pt-4"><button type="button" onClick={createBridgePairing} disabled={bridgePairingLoading} className="rounded-xl border border-white/10 bg-white/[.06] px-4 py-2.5 text-xs font-bold text-slate-200 transition hover:bg-white/10 disabled:opacity-50">Gerar novo código</button><button type="button" onClick={() => setShowBridgePairing(false)} className="rounded-xl bg-white px-5 py-2.5 text-xs font-extrabold text-[#0b1b32] transition hover:bg-blue-50">Concluir</button></div>
          </div>
        </div>
      )}
      <main className={`vb-main mx-auto w-full max-w-[1440px] flex-1 ${isButtonDevicePreview ? "p-0" : "p-6"}`} style={{ backgroundColor: "transparent" }}>
        <Suspense fallback={<div className="w-full min-h-[480px]" />}><VmixPage forcedConnected={forcedConnected} automationMode={automationMode} /></Suspense>
      </main>
    </div>
  );
}
