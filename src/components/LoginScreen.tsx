import { BACKUP_SESSION_KEY, KEEP_CONNECTED_KEY, dashboardAuthStorage } from "@/integrations/supabase/sessionStorage";
import { useEffect, useState } from "react";
import OfflineEntry from "./OfflineEntry";
import { ArrowRight, Loader2, CheckCircle, X, Eye, EyeOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import HouseMixBrandLogo from "@/components/HouseMixBrandLogo";
import PairWorkstation from "@/components/PairWorkstation";
import { formatTeamKey, isTeamEmail, teamJoinMessage } from "@/lib/teamAccess";

const AUTH_TIMEOUT_MS = 12000;
const MAX_RETRIES = 3;
const REMEMBERED_USER_KEY = "nexohub_remembered_user";
const SIGNED_OUT_FLAG = "nexohub_signed_out";

const withTimeout = async <T,>(promise: Promise<T>, timeoutMs: number, timeoutMessage: string): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
};

/** Exponential backoff with jitter */
const backoffDelay = (attempt: number) =>
  Math.min(2000 * Math.pow(2, attempt), 20000) + Math.random() * 1000;

const isCredentialError = (msg: string) => {
  const n = msg.toLowerCase();
  return n.includes("invalid login credentials") || n.includes("email not confirmed");
};

const getErrorMessage = (value: unknown) => {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.message;
  if (value && typeof value === "object" && "message" in value) {
    return String((value as { message?: unknown }).message ?? "");
  }
  return "";
};

const isConnectionLikeError = (value: unknown) => {
  const message = getErrorMessage(value).toLowerCase();
  const status = value && typeof value === "object" && "status" in value
    ? Number((value as { status?: unknown }).status)
    : 0;
  return (
    [500, 502, 503, 504].includes(status) ||
    /\\b(500|502|503|504)\\b/.test(message) ||
    message.includes("timeout") ||
    message.includes("tempo de conexão excedido") ||
    message.includes("connection") ||
    message.includes("networkerror") ||
    message.includes("failed to fetch") ||
    message.includes("fetch failed") ||
    message.includes("network") ||
    message.includes("load failed") ||
    message.includes("não foi possível conectar")
  );
};

const getFriendlyAuthMessage = (message: string) => {
  const normalized = message.toLowerCase();
  if (isCredentialError(normalized)) {
    return "E-mail ou senha incorretos.";
  }
  if (normalized.includes("email not confirmed")) {
    return "E-mail ainda não confirmado. Verifique sua caixa de entrada.";
  }
  if (normalized.includes("rate limit") || normalized.includes("too many requests")) {
    return "Muitas tentativas em pouco tempo. Aguarde alguns instantes.";
  }
  if (isConnectionLikeError(normalized)) {
    return "Não foi possível conectar ao servidor. Tente novamente em alguns segundos.";
  }
  return "Não foi possível autenticar. Verifique seus dados e tente novamente.";
};

// The single local login: only these words reach the screen, never the technical reason.
const localLoginMessage = (value: unknown) => {
  const message = getErrorMessage(value);
  if (message.includes("secondary-unreachable")) return "Não encontrei o computador principal. Confira se ele está ligado, com o House Mix aberto e na mesma rede.";
  if (message.includes("secondary-other-access")) return "Este computador foi ligado com o acesso de outra função. Entre com o e-mail dela.";
  if (message.includes("secondary-reset")) return "Neste computador a senha é a mesma do principal. Troque a senha no computador principal.";
  if (message.includes("secondary-revoked")) return "Este computador foi removido no principal. Gere um código novo lá para ligar de novo.";
  if (message.includes("local-login-locked")) return "Muitas tentativas com a senha errada. Aguarde 5 minutos e tente de novo.";
  if (message.includes("local-login")) return "E-mail ou senha local incorretos.";
  if (message.includes("package-key")) return "A chave do pacote não confere.";
  if (message.includes("package")) return "Escolha o pacote desta rádio.";
  if (message.includes("password")) return "A nova senha precisa ter de 10 a 128 caracteres.";
  if (message.includes("runtime")) return "O banco local ainda está iniciando. Aguarde alguns segundos e tente de novo.";
  return "Não foi possível entrar. Tente de novo.";
};

const FONT_FAMILY = "'Montserrat', sans-serif";

const labelStyle: React.CSSProperties = {
  fontFamily: FONT_FAMILY,
  fontSize: 10,
  fontWeight: 800,
  letterSpacing: 1.2,
  textTransform: "uppercase",
  color: "#A9B9D2",
  marginBottom: 7,
  display: "block",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  height: 44,
  borderRadius: 10,
  background: "#E7EEFF",
  border: "1px solid #344664",
  padding: "0 14px",
  fontFamily: FONT_FAMILY,
  fontSize: 13,
  color: "#101827",
  outline: "none",
  transition: "all 0.2s ease",
};

// Dark field with white text: the card is dark, so the typed and autofilled text must be light.
const darkInputStyle: React.CSSProperties = { ...inputStyle, background: "#0E1A33", color: "#FFFFFF", caretColor: "#FFFFFF" };

export default function LoginScreen({ onLocutorLogin, onLocalSignIn }: { onLocutorLogin?: (authId: string) => Promise<void>; onLocalSignIn?: () => void } = {}) {
  const desktop = onLocutorLogin ? undefined : window.houseMixDesktop;
  // This computer already has the station's local database: "Entrar" uses the local password, not the cloud.
  const [localAccount, setLocalAccount] = useState<{ keyCheck: boolean; secondary: boolean; team?: boolean } | null>(null);
  const [localChecked, setLocalChecked] = useState(!desktop?.localAccount);
  useEffect(() => {
    if (!desktop?.localAccount) return;
    let active = true, timer: ReturnType<typeof setTimeout> | undefined;
    // The station e-mail comes from the local database, which may still be starting: asked again a few times.
    const check = (left: number) => void desktop.localAccount!("status").then(info => {
      if (!active) return;
      if (info?.available) {
        setLocalAccount({ keyCheck: info.keyCheck === true, secondary: info.secondary === true, team: Boolean(info.team) });
        if (info.email) setEmail(info.email);
        else if (left > 0 && !info.secondary) timer = setTimeout(() => check(left - 1), 3000);
      }
    }).catch(() => {}).finally(() => { if (active) setLocalChecked(true); });
    check(20);
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [desktop]);
  const local = Boolean(localAccount);
  const fieldStyle = onLocutorLogin ? inputStyle : darkInputStyle;
  const fieldClass = onLocutorLogin ? "login-input" : "login-input login-input-dark";
  // Only when the login fails for lack of a reachable server on a computer that can still be paired.
  const [pairable, setPairable] = useState(false);
  // A team e-mail in a computer not linked yet: the station's short key is asked, only this time.
  const [teamKey, setTeamKey] = useState("");
  const [pairingOpen, setPairingOpen] = useState(false);
  useEffect(() => {
    let active = true;
    desktop?.canPairWorkstation?.().then(value => { if (active) setPairable(value === true); }).catch(() => {});
    return () => { active = false; };
  }, [desktop]);
  const [serverMissing, setServerMissing] = useState(false);
  // Desktop only: one light check of the login server when this screen opens. If it does not answer
  // (paused, offline, 5xx), "Entrar sem internet" is offered right away, before any password is typed.
  const offlineEntry = Boolean(desktop?.stationActivation) && localChecked && !onLocalSignIn;
  useEffect(() => {
    if (!offlineEntry || local) return;
    const base = String(import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/$/, "");
    const key = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "");
    if (!base) { setServerMissing(true); return; }
    let active = true;
    fetch(base + "/auth/v1/health", { headers: { apikey: key }, signal: AbortSignal.timeout(8000) })
      .then(r => { if (active && !r.ok) setServerMissing(true); })
      .catch(() => { if (active) setServerMissing(true); });
    return () => { active = false; };
  }, [offlineEntry, local]);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem(REMEMBERED_USER_KEY) || "";
    } catch {
      return "";
    }
  });
  const [pass, setPass] = useState("");
  const teamKeyNeeded = Boolean(desktop?.teamJoin) && pairable && !localAccount?.secondary && isTeamEmail(email);
  const credentialStore = !onLocutorLogin ? (window.houseMixDesktop as unknown as { rememberLogin?: (operation: string, credentials?: { email: string; password: string }) => Promise<{ email: string; password: string } | null> } | undefined)?.rememberLogin : undefined;
  const [rememberLogin, setRememberLogin] = useState(() => !onLocutorLogin && localStorage.getItem("nexohub_remember_login") === "true");
  useEffect(() => {
    if (!credentialStore || !rememberLogin) return;
    let active = true;
    void credentialStore("read").then(saved => {
      if (active && saved) { setEmail(old => old || saved.email); setPass(old => old || saved.password); }
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [keepConnected, setKeepConnected] = useState(() => {
    try {
      return !localStorage.getItem("nexohub_explicit_logout") && localStorage.getItem(KEEP_CONNECTED_KEY) !== "false";
    } catch {
      return true;
    }
  });

  const [showForgot, setShowForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotError, setForgotError] = useState("");

  const handleForgotSubmit = async () => {
    if (!forgotEmail.trim()) {
      setForgotError("Informe seu email.");
      return;
    }
    setForgotLoading(true);
    setForgotError("");

    const request = () =>
      supabase.auth.resetPasswordForEmail(forgotEmail.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        const { error } = await withTimeout(request(), AUTH_TIMEOUT_MS, "Tempo de conexão excedido.");
        if (error) {
          if (attempt === MAX_RETRIES - 1) {
            setForgotError(getFriendlyAuthMessage(error.message));
          } else {
            await new Promise((r) => setTimeout(r, backoffDelay(attempt)));
            continue;
          }
        }
        setForgotSent(true);
        break;
      } catch (err) {
        if (!isConnectionLikeError(err)) {
          setForgotError("Não foi possível enviar o link. Tente novamente.");
          break;
        }
        if (attempt === MAX_RETRIES - 1) {
          setForgotError("Não foi possível conectar ao servidor. Tente novamente em alguns segundos.");
        } else {
          await new Promise((r) => setTimeout(r, backoffDelay(attempt)));
        }
      }
    }
    setForgotLoading(false);
  };

  const handleForgot = handleForgotSubmit;

  const handleLocalSubmit = async () => {
    setLoading(true);
    setError("");
    try {
      // The password goes as typed (no trim), the same string the package load saved.
      const result = await desktop!.localAccount!("sign-in", { email: email.trim(), password: pass, remember: keepConnected });
      setPass("");
      if (result?.relaunching) { setError(""); return; }
      onLocalSignIn?.();
    } catch (err) {
      setError(localLoginMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // "Esqueci a senha local": the package key, then a new local password; the data stays as it is.
  const [localForgot, setLocalForgot] = useState(false);
  const [resetKey, setResetKey] = useState("");
  const [resetPass, setResetPass] = useState("");
  const [resetPass2, setResetPass2] = useState("");
  const [resetFile, setResetFile] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetDone, setResetDone] = useState(false);
  const chooseResetPackage = async () => {
    setResetError("");
    try {
      const chosen = await desktop!.localAccount!("package-choose") as { file?: string } | null;
      if (chosen?.file) setResetFile(chosen.file);
    } catch (err) { setResetError(localLoginMessage(err)); }
  };
  const handleLocalReset = async () => {
    if (resetBusy) return;
    if (!resetKey.trim()) { setResetError("Digite a chave do pacote."); return; }
    if (resetPass.length < 10 || resetPass.length > 128) { setResetError("A nova senha precisa ter de 10 a 128 caracteres."); return; }
    if (resetPass !== resetPass2) { setResetError("As duas senhas não são iguais."); return; }
    if (!localAccount?.keyCheck && !resetFile) { setResetError("Escolha o pacote desta rádio."); return; }
    setResetBusy(true);
    setResetError("");
    try {
      await desktop!.localAccount!("reset-password", { key: resetKey, password: resetPass });
      setResetDone(true);
      setLocalAccount({ keyCheck: true, secondary: false });
      setResetKey(""); setResetPass(""); setResetPass2("");
    } catch (err) {
      setResetError(localLoginMessage(err));
    } finally {
      setResetBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (!email.trim() || !pass.trim()) {
      setError("Preencha email e senha.");
      return;
    }
    if (loading) return;
    if (teamKeyNeeded) {
      setLoading(true); setError("");
      try { if (!await desktop!.teamJoin!({ email: email.trim(), password: pass, key: teamKey })) setLoading(false); }
      catch (reason) { setError(teamJoinMessage(reason)); setLoading(false); }
      return;
    }
    if (local) { await handleLocalSubmit(); return; }
    setLoading(true);
    setError("");
    setServerMissing(false);
    // O bloqueio pós-logout só é removido após confirmação do Supabase.
    localStorage.setItem(KEEP_CONNECTED_KEY, onLocutorLogin || keepConnected ? "true" : "false");
    if (rememberLogin) {
      localStorage.setItem(REMEMBERED_USER_KEY, email.trim());
    } else {
      localStorage.removeItem(REMEMBERED_USER_KEY);
    }

    // Login is deliberately single-flight: retrying password grants after a
    // timeout can create concurrent sessions and rotate refresh tokens twice.
    try {
      const { data, error } = await withTimeout(
        supabase.auth.signInWithPassword({ email: email.trim(), password: pass }),
        AUTH_TIMEOUT_MS,
        "Tempo de conexão excedido. O servidor não respondeu a tempo; tente novamente."
      );

      if (error) {
        console.error("[AuthLogin] signInWithPassword failed", {
          status: (error as any).status,
          code: (error as any).code,
          message: error.message,
        });
        const status = Number((error as { status?: number }).status ?? 0);
        if (!status || status >= 500 || (error as { name?: string }).name === "AuthRetryableFetchError") setServerMissing(true);
        setError(getFriendlyAuthMessage(error.message));
        return;
      }

      if (!data?.session || !data?.user) {
        console.error("[AuthLogin] Auth returned no session or user", {
          hasSession: Boolean(data?.session),
          hasUser: Boolean(data?.user),
        });
        setError("O servidor aceitou a solicitação, mas não retornou uma sessão válida. Tente novamente.");
        return;
      }

      if (rememberLogin && credentialStore) {
        try { await credentialStore("save", { email: email.trim(), password: pass }); }
        catch { localStorage.removeItem("nexohub_remember_login"); }
      }
      localStorage.removeItem("nexohub_explicit_logout");
      localStorage.removeItem(SIGNED_OUT_FLAG);
      sessionStorage.removeItem(SIGNED_OUT_FLAG);
      if (new URLSearchParams(window.location.search).get("signed_out") === "1") {
        window.history.replaceState({}, "", "/");
      }
      dashboardAuthStorage.setItem(BACKUP_SESSION_KEY, JSON.stringify(data.session));
      if (onLocutorLogin) { await onLocutorLogin(data.user.id); return; }
      window.location.replace(new URLSearchParams(window.location.search).get("app") === "locutor" ? "/locutor" : "/home");
    } catch (err) {
      const rawMessage = getErrorMessage(err);
      console.error("[AuthLogin] login request threw", err);
      setServerMissing(isConnectionLikeError(err));
      setError(
        isConnectionLikeError(err)
          ? "Não foi possível concluir a conexão com o servidor. Sua senha não foi alterada; tente novamente."
          : rawMessage
            ? getFriendlyAuthMessage(rawMessage)
            : "Não foi possível autenticar. Tente novamente."
      );
    } finally {
      setLoading(false);
    }
  };

  const closeForgot = () => {
    setShowForgot(false);
    setForgotSent(false);
    setForgotError("");
    setForgotEmail("");
  };

  return (
    <div
      className="nexo-shared-login min-h-screen flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden"
      style={{ backgroundColor: "#080d18", backgroundImage: "radial-gradient(ellipse at 15% 0%, rgba(0,101,249,0.22), transparent 42%), radial-gradient(ellipse at 100% 100%, rgba(0,66,163,0.18), transparent 45%)" }}
    >
      <div className="relative w-full max-w-[360px] z-10">
        {/* Main Login Card - Super Admin / Cadastro de Cliente Visual Style */}
        <div
          className="relative z-10 w-full rounded-2xl p-6 sm:p-6 shadow-[0_24px_70px_rgba(0,0,0,0.48)] animate-fade-in"
          style={{ fontFamily: FONT_FAMILY, background: "#080F20", border: "1px solid #172B4B" }}
        >
          {/* Cabeçalho alinhado ao login do vMix Control */}
          <div className="flex flex-col items-center gap-3 mb-1 text-center">
            <HouseMixBrandLogo desktop={onLocutorLogin ? true : undefined} className="h-[42px] w-auto max-w-full object-contain" />
            <p className="mt-3 text-[8px] font-extrabold uppercase tracking-[1.6px]" style={{ color: "#9AAAC4" }}>{onLocutorLogin ? "Faça login para acessar o Módulo Locutor" : "Faça login para acessar o controle"}</p>
          </div>

          <div className="space-y-4">
            <div>
              <label style={labelStyle}>E-mail de Acesso</label>
              <input
                type="email"
                name="username"
                autoComplete={rememberLogin ? "username" : "off"}
                placeholder="seu.email@empresa.com.br"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !loading) handleSubmit(); }}
                disabled={loading}
                className={fieldClass}
                style={fieldStyle}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = "#0055ff";
                  e.currentTarget.style.backgroundColor = "#ffffff";
                  e.currentTarget.style.boxShadow = "0 0 0 3px rgba(0,85,255,0.15)";
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = "#344664";
                  e.currentTarget.style.backgroundColor = "#E7EEFF";
                  e.currentTarget.style.boxShadow = "none";
                }}
              />
            </div>

            <div>
              <label style={labelStyle}>{local && !teamKeyNeeded ? "Senha local" : "Senha"}</label>
              <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete={rememberLogin ? "current-password" : "off"}
                placeholder="Digite sua senha"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !loading) handleSubmit(); }}
                disabled={loading}
                className={fieldClass}
                style={fieldStyle}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = "#0055ff";
                  e.currentTarget.style.backgroundColor = "#ffffff";
                  e.currentTarget.style.boxShadow = "0 0 0 3px rgba(0,85,255,0.15)";
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = "rgba(226, 232, 240, 0.9)";
                  e.currentTarget.style.backgroundColor = "#ededed";
                  e.currentTarget.style.boxShadow = "none";
                }}
              />
              <button type="button" aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-600" onClick={() => setShowPassword(v => !v)}>{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button>
              </div>
            </div>

            {teamKeyNeeded && <div>
              <label style={labelStyle} htmlFor="team-key">Chave da rádio</label>
              <input id="team-key" autoComplete="off" spellCheck={false} placeholder="K7M4-P2X9" value={teamKey} disabled={loading} onChange={e => setTeamKey(formatTeamKey(e.target.value))}
                onKeyDown={e => { if (e.key === "Enter" && !loading) void handleSubmit(); }} className={fieldClass} style={{ ...fieldStyle, fontSize: 17, fontWeight: 800, letterSpacing: 3 }} />
              <p className="mt-1.5 text-xs text-[#A9B9D2]">Só na primeira vez. Está no computador principal, em Configurações, Acesso de equipe.</p>
            </div>}

            {error && (
              <p
                className="text-center font-bold text-xs py-1 px-3 rounded-full bg-rose-50 border border-rose-200 text-rose-600"
                style={{ fontFamily: FONT_FAMILY }}
              >
                {error}
              </p>
            )}

            {!onLocutorLogin && !local && <label className="flex items-center gap-2 cursor-pointer select-none py-0.5">
              <input type="checkbox" checked={rememberLogin} disabled={loading} className="w-3.5 h-3.5 rounded accent-[#0055ff] cursor-pointer" onChange={e => {
                const checked = e.target.checked;
                setRememberLogin(checked);
                localStorage.setItem("nexohub_remember_login", String(checked));
                if (!checked) {
                  localStorage.removeItem(REMEMBERED_USER_KEY);
                  void credentialStore?.("clear").catch(() => setError("Não foi possível excluir as credenciais salvas."));
                }
              }} />
              <span style={{ fontFamily: FONT_FAMILY, fontSize: 11, fontWeight: 500, color: "#B9C7DD" }}>Lembrar e-mail e senha</span>
            </label>}
            {!credentialStore && rememberLogin && !local && <p className="text-xs text-slate-400">Permita salvar a senha no gerenciador do navegador.</p>}
            {/* Mantenha-me conectado */}
            {!onLocutorLogin && <label
              htmlFor="keep-connected"
              className="flex items-center gap-2 cursor-pointer select-none py-0.5"
            >
              <input
                id="keep-connected"
                name="keep-connected"
                type="checkbox"
                checked={keepConnected}
                onChange={(e) => {
                  setKeepConnected(e.target.checked);
                  localStorage.setItem(KEEP_CONNECTED_KEY, e.target.checked ? "true" : "false");
                }}
                className="w-3.5 h-3.5 rounded accent-[#0055ff] cursor-pointer"
              />
              <span
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: 11,
                  fontWeight: 500,
                  color: "#B9C7DD",
                }}
              >
                Mantenha-me conectado
              </span>
            </label>}

            {/* Bottom Actions */}
            <div className="flex justify-between items-center pt-3">
              {!onLocutorLogin && <button
                type="button"
                onClick={() => { if (local) { setLocalForgot(v => !v); setResetDone(false); setResetError(""); } else setShowForgot(!showForgot); setError(""); }}
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: 0.8,
                  textTransform: "uppercase",
                  color: "#9AAAC4",
                }}
                className="hover:text-[#0055ff] transition-colors cursor-pointer"
              >
                {local ? "Esqueci a senha local" : "Esqueci a senha"}
              </button>}

              <button
                type="button"
                onClick={handleSubmit}
                disabled={loading}
                aria-busy={loading}
                aria-live="polite"
                style={{
                  height: 44,
                  borderRadius: 10,
                  background: "linear-gradient(90deg, #0875FF, #0052D9)",
                  color: "#ffffff",
                  fontFamily: FONT_FAMILY,
                  fontWeight: 800,
                  fontSize: 12,
                  letterSpacing: 1.2,
                  textTransform: "uppercase",
                }}
                className="px-7 inline-flex items-center justify-center gap-2 hover:bg-[#0047d4] active:scale-95 transition-all shadow-md hover:shadow-lg hover:shadow-blue-500/25 disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="animate-spin text-white" size={15} />
                    <span>Entrando...</span>
                  </>
                ) : (
                  <>
                    <span>Entrar</span>
                    <ArrowRight size={15} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {local && localForgot && <section className="mt-3 rounded-xl p-4 space-y-3" style={{ fontFamily: FONT_FAMILY, background: "#080F20", border: "1px solid #172B4B" }} role="region" aria-label="Esqueci a senha local">
          {resetDone ? <>
            <p className="text-sm text-[#D8E2F4]">Senha local trocada. Entre com a nova senha.</p>
            <button type="button" className="text-xs font-bold uppercase text-[#9AAAC4]" onClick={() => setLocalForgot(false)}>Fechar</button>
          </> : <>
            <p className="text-xs text-[#B9C7DD]">Digite a chave do pacote desta rádio e crie outra senha local. Os dados não são apagados nem carregados de novo.</p>
            {!localAccount?.keyCheck && <div className="flex items-center gap-2">
              <button type="button" disabled={resetBusy} className="text-xs font-bold uppercase text-[#7FB2FF] underline" onClick={() => void chooseResetPackage()}>Escolher o pacote</button>
              <span className="text-xs text-[#B9C7DD] truncate">{resetFile}</span>
            </div>}
            <div><label style={labelStyle}>Chave do pacote</label>
              <input aria-label="Chave do pacote" autoComplete="off" value={resetKey} disabled={resetBusy} onChange={e => setResetKey(e.target.value)} className={fieldClass} style={fieldStyle} /></div>
            <div><label style={labelStyle}>Nova senha local</label>
              <input aria-label="Nova senha local" type="password" autoComplete="new-password" value={resetPass} disabled={resetBusy} onChange={e => setResetPass(e.target.value)} className={fieldClass} style={fieldStyle} /></div>
            <div><label style={labelStyle}>Repita a nova senha</label>
              <input aria-label="Repita a nova senha" type="password" autoComplete="new-password" value={resetPass2} disabled={resetBusy} onChange={e => setResetPass2(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void handleLocalReset(); }} className={fieldClass} style={fieldStyle} /></div>
            {resetError && <p className="text-center font-bold text-xs py-1 px-3 rounded-full bg-rose-50 border border-rose-200 text-rose-600">{resetError}</p>}
            <div className="flex justify-between items-center">
              <button type="button" className="text-xs font-bold uppercase text-[#9AAAC4]" onClick={() => setLocalForgot(false)}>Fechar</button>
              <button type="button" disabled={resetBusy} onClick={() => void handleLocalReset()} className="px-5 h-10 rounded-[10px] text-white text-xs font-extrabold uppercase inline-flex items-center gap-2 disabled:opacity-50" style={{ background: "linear-gradient(90deg, #0875FF, #0052D9)" }}>
                {resetBusy ? <Loader2 className="animate-spin" size={14} /> : "Trocar a senha"}
              </button>
            </div>
          </>}
        </section>}
        {serverMissing && offlineEntry && !local && desktop && !teamKeyNeeded && <section className="mt-3 rounded-xl p-3" style={{ background: "#080F20", border: "1px solid #172B4B" }} role="region" aria-label="Entrar sem internet">
          <p className="text-sm text-[#D8E2F4]">O servidor do House Mix não está respondendo.</p>
          <OfflineEntry desktop={desktop} />
        </section>}
        {pairable && desktop && !teamKeyNeeded && (local || serverMissing) && <section className="mt-3 rounded-xl p-3" style={{ background: "#080F20", border: "1px solid #172B4B" }} role="region" aria-label="Computador secundário">
          <button type="button" className="text-left text-sm font-semibold text-[#8FB4FF] underline" aria-expanded={pairingOpen} onClick={() => setPairingOpen(open => !open)}>Este é um segundo computador da rádio? Ligar ao principal</button>
          {pairingOpen && <PairWorkstation desktop={desktop} />}
        </section>}
        {localAccount?.secondary && <p className="mt-3 text-center text-xs text-[#A9B9D2]">{localAccount.team ? "Acesso de equipe: use o e-mail da sua função e a senha da rádio." : "Computador secundário: use o mesmo e-mail e senha do principal."}</p>}

        {/* Forgot Password Sub-Card */}
        <div
          className="overflow-hidden transition-all duration-300 ease-in-out mt-3"
          style={{
            maxHeight: showForgot ? "300px" : "0",
            opacity: showForgot ? 1 : 0,
            pointerEvents: showForgot ? "auto" : "none",
          }}
        >
          <div
            className="bg-white rounded-3xl p-6 shadow-2xl border border-slate-100/90"
            style={{ fontFamily: FONT_FAMILY }}
          >
            {forgotSent ? (
              <div className="flex flex-col items-center gap-3 py-2 text-center">
                <CheckCircle className="text-emerald-500" size={32} />
                <p className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                  Link enviado para <strong>{forgotEmail}</strong>
                </p>
                <button
                  type="button"
                  onClick={closeForgot}
                  style={{
                    height: 38,
                    borderRadius: 999,
                    background: "#0055ff",
                    color: "#ffffff",
                    fontFamily: FONT_FAMILY,
                    fontWeight: 800,
                    fontSize: 11,
                    letterSpacing: 1,
                    textTransform: "uppercase",
                  }}
                  className="px-6 mt-2 hover:bg-[#0047d4] active:scale-95 transition-all shadow-sm cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <label style={labelStyle}>Redefinição de Senha</label>
                <input
                  type="email"
                  placeholder="seu.email@empresa.com.br"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleForgot()}
                  className={fieldClass}
                style={fieldStyle}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = "#0055ff";
                    e.currentTarget.style.backgroundColor = "#ffffff";
                    e.currentTarget.style.boxShadow = "0 0 0 3px rgba(0,85,255,0.15)";
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = "rgba(226, 232, 240, 0.9)";
                    e.currentTarget.style.backgroundColor = "#ededed";
                    e.currentTarget.style.boxShadow = "none";
                  }}
                />
                {forgotError && (
                  <p className="text-center font-bold text-xs py-1 px-3 rounded-full bg-rose-50 border border-rose-200 text-rose-600">
                    {forgotError}
                  </p>
                )}
                <div className="flex justify-between items-center pt-2">
                  <button
                    type="button"
                    onClick={closeForgot}
                    style={{
                      fontFamily: FONT_FAMILY,
                      fontSize: 11,
                      fontWeight: 700,
                      letterSpacing: 0.8,
                      textTransform: "uppercase",
                      color: "#64748b",
                    }}
                    className="inline-flex items-center gap-1 hover:text-slate-900 transition-colors cursor-pointer"
                  >
                    <X size={14} /> Fechar
                  </button>
                  <button
                    type="button"
                    onClick={handleForgot}
                    disabled={forgotLoading}
                    style={{
                      height: 38,
                      borderRadius: 999,
                      background: "#0055ff",
                      color: "#ffffff",
                      fontFamily: FONT_FAMILY,
                      fontWeight: 800,
                      fontSize: 11,
                      letterSpacing: 1,
                      textTransform: "uppercase",
                    }}
                    className="px-6 inline-flex items-center gap-2 hover:bg-[#0047d4] active:scale-95 transition-all shadow-sm hover:shadow-md hover:shadow-blue-500/25 disabled:opacity-50 cursor-pointer"
                  >
                    {forgotLoading ? (
                      <Loader2 className="animate-spin text-white" size={14} />
                    ) : (
                      <>
                        <span>Enviar</span>
                        <ArrowRight size={14} />
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <p
        className="text-center mt-8 z-10"
        style={{
          fontFamily: FONT_FAMILY,
          fontSize: "11px",
          color: "rgba(255, 255, 255, 0.35)",
          letterSpacing: 1.2,
          textTransform: "uppercase",
          fontWeight: 600,
        }}
      >
        © {new Date().getFullYear()} Nexo Soluções Visuais
      </p>
    </div>
  );
}
