import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, AlertCircle, Bell, ArrowUpFromLine, ArrowDownToLine, Database } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDesktopMusicMode } from "@/hooks/useDesktopMusicMode";
import LocalBankStatus from "./LocalBankStatus";
import { dismissStatusNotice, useActivityStatus, type StatusTone } from "@/lib/activityStatus";

const TONES: Record<StatusTone, { bg: string; border: string; color: string }> = {
  success: { bg: "#16a34a", border: "rgba(255,255,255,0.28)", color: "#ffffff" },
  error: { bg: "#dc2626", border: "rgba(255,255,255,0.28)", color: "#ffffff" },
  info: { bg: "#0055ff", border: "rgba(255,255,255,0.28)", color: "#ffffff" },
};

const SERVER_STATUS: Record<HouseMixLocalServerStatus, string> = {
  inactive: "inativo",
  starting: "iniciando",
  ready: "pronto",
  retrying: "reconectando",
};

type LocalMusicStatus = {
  connected: boolean;
  role?: string;
  deviceLabel?: string | null;
  pending?: number | null;
  error?: string | null;
  serverHostname?: string;
  transport?: "loopback" | "lan";
  lastSyncAt?: number | null;
};

type DistributionPresence = {
  devices: number;
  connections: number;
  queuedReads?: number;
  activeReads?: number;
  serverName?: string | null;
  postgresReady?: boolean;
  imports?: { programsImported: boolean; musicImported: boolean; programs: number; presenters: number; musicRows: number; files: number };
  modules?: Record<string, { devices: number; connections: number }>;
  lastVerifiedBackup?: number | null;
  lastAdsReplay?: {completedAt:number;copiedEvents:number}|null;
};

const DISTRIBUTION_MODULES = [
  ["music", "Música no Ar"],
  ["programs", "Programas"],
  ["scripts", "Roteiros"],
] as const;

const LOCAL_STATUS_ERRORS: Record<string, string> = {
  invalid_device_credentials: "O servidor recusou a credencial do dispositivo.",
  invalid_local_session: "A sessão local expirou ou foi revogada.",
  local_session_renewal_pending: "A renovação da sessão local aguarda o servidor.",
  music_outbox_unavailable: "A fila local de Música está indisponível.",
};

/** With a window open over the header (Editar Roteiro, for example), the same notice shows at the top, above it. */
function CoveredNotice({ text, tone }: { text: string; tone: StatusTone }) {
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    const check = () => {
      const badge = document.querySelector("[data-nexo-notice]"), box = badge?.getBoundingClientRect();
      if (!badge || !box?.width) return;
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      setCovered(Boolean(top) && !badge.contains(top));
    };
    const first = setTimeout(check, 60), timer = setInterval(check, 400);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, []);
  if (!covered) return null;
  const Icon = tone === "error" ? AlertCircle : tone === "success" ? CheckCircle2 : Bell;
  return createPortal(<div data-nexo-notice-top role={tone === "error" ? "alert" : "status"} className="pointer-events-none fixed inset-x-0 top-3 flex justify-center px-4" style={{ zIndex: 2147483000 }}>
    <div className="flex max-w-[560px] items-center gap-2 rounded-full border border-white/30 px-4 py-2.5 text-sm font-semibold text-white shadow-xl"
      style={{ background: tone === "success" ? "#15803d" : TONES[tone].bg }}><Icon size={16} className="shrink-0" aria-hidden/><span>{text}</span></div>
  </div>, document.body);
}

export default function SystemStatusChip() {
  const { notice, active, lastByOrigin } = useActivityStatus();
  const reducedMotion = useReducedMotion();
  const mode = useDesktopMusicMode();
  const desktop = window.houseMixDesktop;
  const [localStatus, setLocalStatus] = useState<LocalMusicStatus | null>(null);
  const [details, setDetails] = useState(false);
  const [serverStatus, setServerStatus] = useState<HouseMixLocalServerStatus | null>(null);
  const [serverProblem, setServerProblem] = useState<HouseMixLocalServerProblem | null>(null);
  const [presence, setPresence] = useState<DistributionPresence | null>(null);
  const [responseTimeMs, setResponseTimeMs] = useState<number | null>(null);
  const [presenceUnavailable, setPresenceUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    let receivedEvent = false;
    const off = desktop?.onLocalServerStatus?.(status => {
      receivedEvent = true;
      setServerStatus(status);
    });
    void desktop?.getLocalServerStatus?.().then(status => {
      if (active && !receivedEvent) setServerStatus(status);
    }).catch(() => {});
    let receivedProblem = false;
    const offProblem = desktop?.onLocalServerProblem?.(problem => {
      receivedProblem = true;
      setServerProblem(problem);
    });
    void desktop?.getLocalServerProblem?.().then(problem => {
      if (active && !receivedProblem) setServerProblem(problem);
    }).catch(() => {});
    return () => { active = false; off?.(); offProblem?.(); };
  }, [desktop]);
  useEffect(() => {
    setPresence(null);
    setResponseTimeMs(null);
    setPresenceUnavailable(false);
    if (!details || !localStatus?.connected || !desktop?.localMusic) return;
    let active = true;
    const startedAt = performance.now();
    void desktop.localMusic("distribution-status").then(value => {
      if (!active) return;
      const status = value as DistributionPresence | null;
      if (!status || !Number.isSafeInteger(status.devices) || !Number.isSafeInteger(status.connections)) {
        setPresenceUnavailable(true);
        return;
      }
      setPresence(status);
      if (localStatus.transport === "lan") setResponseTimeMs(Math.round(performance.now() - startedAt));
    }).catch(() => { if (active) setPresenceUnavailable(true); });
    return () => { active = false; };
  }, [details, desktop, localStatus?.connected, localStatus?.transport, localStatus?.serverHostname]);
  useEffect(() => {
    const off = desktop?.onLocalMusicStatus?.(value => {
      const status = value as LocalMusicStatus | null;
      if (status === null || typeof status?.connected === "boolean") setLocalStatus(status);
    });
    const offSnapshot = desktop?.onLocalMusic?.(value => {
      if (value === null) setLocalStatus(null);
    });
    return () => { off?.(); offSnapshot?.(); };
  }, [desktop]);

  useEffect(() => {
    document.body.classList.add("nexo-status-chip-on");
    return () => document.body.classList.remove("nexo-status-chip-on");
  }, []);

  let Icon = Database;
  let text = "Sem operações";
  let tone: StatusTone | "idle" = "idle";
  let pulse = false;
  const operations: string[] = [];
  if (active.online.write) operations.push("Online · Gravando");
  if (active.online.read) operations.push("Online · Lendo");
  if (active.local.write) operations.push("Local (HMD) · Gravando");
  if (active.local.read) operations.push("Local (HMD) · Lendo");

  if (notice) {
    tone = notice.tone;
    text = notice.text;
    Icon = notice.tone === "success" ? CheckCircle2 : notice.tone === "error" ? AlertCircle : Bell;
  } else if (operations.length) {
    tone = "info";
    text = operations.join("  |  ");
    Icon = active.online.write || active.local.write ? ArrowUpFromLine : ArrowDownToLine;
    pulse = true;
  }

  // Activity is not proof of database authority. Only an authenticated
  // local runtime connection can establish the source for Música no Ar.
  if (desktop && mode.kind === "local") {
    tone = "info";
    Icon = Database;
    pulse = false;
    if (active.online.read || active.online.write) {
      text = "Modo misto · Operação online";
    } else if (localStatus?.connected) {
      text = "Distribuindo dados";
    } else if (localStatus?.transport === "lan") {
      text = localStatus.error ? "Reconectando ao principal" : "Localizando computador principal";
    } else if (serverStatus === "starting") {
      text = "Preparando servidor local";
    } else if (serverStatus === "retrying") {
      text = serverProblem ? serverProblem.message : "Reconectando ao servidor local";
    } else {
      text = localStatus?.error ? "Música · Reconectando" : "Música · Aguardando conexão";
    }
  } else if (desktop && mode.kind === "blocked") {
    tone = "error"; Icon = AlertCircle; text = "Banco local não autorizado";
  } else if (desktop && mode.kind === "pending") {
    tone = "info"; text = "Verificando banco local";
  } else if (desktop && !operations.length && !notice) {
    text = serverStatus === "ready" ? "Banco local pronto · uso online" :
      serverStatus === "starting" ? "Iniciando banco local" :
      serverStatus === "retrying" ? (serverProblem ? serverProblem.message : "Reconectando ao banco local") : "Banco local inativo";
  }

  // Local mode: what was done (saved, changed, deleted, refused) and the database are two separate badges.
  if (desktop && mode.kind === "local") {
    const NoticeIcon = notice?.tone === "error" ? AlertCircle : notice?.tone === "success" ? CheckCircle2 : Bell;
    return <>
      {notice && <CoveredNotice key={"covered-" + notice.id} text={notice.text} tone={notice.tone}/>}
      <AnimatePresence initial={false}>
        {notice && <motion.button key={notice.id} type="button" data-nexo-notice role={notice.tone === "error" ? "alert" : "status"} title={notice.text} onClick={dismissStatusNotice}
          className="hidden min-w-0 max-w-[360px] items-center gap-2 rounded-full border border-white/25 px-3.5 py-2 text-left text-xs font-semibold text-white sm:flex"
          style={{ background: notice.tone === "success" ? "#15803d" : TONES[notice.tone].bg }}
          initial={{ opacity: 0, x: reducedMotion ? 0 : 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <NoticeIcon size={14} className="shrink-0" aria-hidden/><span className="min-w-0 truncate">{notice.text}</span>
        </motion.button>}
      </AnimatePresence>
      <LocalBankStatus serverStatus={serverStatus} problem={serverProblem}/>
    </>;
  }

  const palette = tone === "idle" ? null : TONES[tone];

  const showSyncTooltip = true;
  const formatActivity = (name: string, activity: typeof lastByOrigin.online) => {
    if (!activity) return `${name}: nenhuma operação registrada`;
    return `${name}: última ${activity.operation === "read" ? "leitura" : "gravação"} às ${new Date(activity.at).toLocaleString("pt-BR", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    })}`;
  };
  const syncLabel = [formatActivity("Online (Supabase)", lastByOrigin.online),
    formatActivity("Local no computador (não implica banco LAN compartilhado)", lastByOrigin.local)];

  const chip = (
    <div
      data-nexo-status-chip
      role="status"
      aria-live="polite"
      onClick={() => { if (notice) dismissStatusNotice(); setDetails(v => !v); }}
      onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setDetails(v => !v); } }}
      tabIndex={0}
      title={showSyncTooltip ? undefined : text}
      className="hidden sm:flex w-[220px] shrink-0 items-center overflow-hidden rounded-full py-2 text-xs font-semibold"
      style={{
        paddingLeft: 12,
        paddingRight: 14,
        boxSizing: "border-box",
        background: palette ? palette.bg : "rgba(255,255,255,0.14)",
        border: `1px solid ${palette ? palette.border : "rgba(255,255,255,0.16)"}`,
        color: palette ? palette.color : "var(--layout-nav-text, #ffffff)",
        backdropFilter: "blur(14px)",
        cursor: "pointer",
        boxShadow: palette ? "0 4px 14px rgba(0,0,0,0.25)" : "none",
        transition:
          "background-color 300ms ease, border-color 300ms ease, box-shadow 300ms ease",
      }}
    >
      <span className="relative flex min-w-0 flex-1 items-center overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={`${tone}:${text}`}
            className="inline-flex min-w-0 w-full items-center gap-2 will-change-transform"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6, x: 6, filter: "blur(3px)" }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, x: 0, filter: "blur(0px)" }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, x: -6, filter: "blur(2px)" }}
            transition={{ duration: reducedMotion ? 0.1 : 0.25, ease: [0.22, 1, 0.36, 1] }}
          >
            <Icon className={`w-3.5 h-3.5 shrink-0 ${pulse ? "animate-pulse" : "opacity-80"}`} />
            <span className="min-w-0 truncate" style={{ opacity: tone === "idle" ? 0.75 : 1 }}>{text}</span>
          </motion.span>
        </AnimatePresence>
      </span>
    </div>
  );

  // Keep Tooltip/Trigger mounted for every status; switching between a bare
  // chip and a Tooltip remounts the animated content and hides exit transitions.
  return (
    <Tooltip open={details ? true : undefined}>
      <TooltipTrigger asChild>{chip}</TooltipTrigger>
      <TooltipContent side="bottom">
        {syncLabel.map(label => <p key={label} className="text-xs">{label}</p>)}
        {desktop && <p className="text-xs">Banco de Música: {mode.kind === "local" ? (localStatus?.connected ? "conectado" : "aguardando conexão") : mode.kind === "cloud" ? "fonte online configurada" : mode.kind === "blocked" ? mode.reason : "verificando"}</p>}
        {localStatus && <p className="text-xs">Fila de Música: {localStatus.pending ?? "não informada"}</p>}
        {localStatus?.role && <p className="text-xs">Dispositivo: {localStatus.deviceLabel ? localStatus.deviceLabel + " · " : ""}{localStatus.role === "primary_server" ? "principal" : "secundário"}</p>}
        {localStatus?.serverHostname && <p className="text-xs">Endereço do servidor de Música: {localStatus.serverHostname}</p>}
        {presence?.serverName && <p className="text-xs">Computador principal: {presence.serverName}</p>}
        {localStatus?.connected && <p className="text-xs">Fonte de Música: {localStatus.transport === "lan" ? "servidor principal pela LAN" : "servidor neste computador"}</p>}
        {presence && <p className="text-xs">Dispositivos conectados: {presence.devices} · Conexões ativas: {presence.connections}</p>}
        {typeof presence?.queuedReads === "number" && typeof presence.activeReads === "number" &&
          <p className="text-xs">Leituras aguardando: {presence.queuedReads} · Em andamento: {presence.activeReads}</p>}
        {presence?.postgresReady && <p className="text-xs">PostgreSQL disponível na última consulta</p>}
        {presence?.imports?.programsImported && <p className="text-xs">
          Importação de Programas · {presence.imports.programs} programas e {presence.imports.presenters} apresentadores
        </p>}
        {presence?.imports?.musicImported && <p className="text-xs">
          Importação de Música · {presence.imports.musicRows} registros de origem
        </p>}
        {presence?.imports?.programsImported && <p className="text-xs">
          Arquivos no cache da emissora · {presence.imports.files}
        </p>}
        {DISTRIBUTION_MODULES.map(([module, label]) => {
          const counts = presence?.modules?.[module];
          return counts && <p key={module} className="text-xs">{label} · Assinaturas ativas: {counts.connections}</p>;
        })}
        {responseTimeMs !== null && <p className="text-xs">Tempo de resposta da API pela LAN: {responseTimeMs} ms</p>}
        {presenceUnavailable && <p className="text-xs">Dados de distribuição indisponíveis.</p>}
        {serverStatus && <p className="text-xs">Servidor neste computador: {SERVER_STATUS[serverStatus]}</p>}
        {serverProblem && serverStatus !== "ready" && <p className="text-xs">Motivo: {serverProblem.cause} O registro completo fica em %LOCALAPPDATA%\HouseMix\OfflineFirst\logs\local-server.log.</p>}
        {presence?.lastVerifiedBackup && <p className="text-xs">Último backup verificado: {new Date(presence.lastVerifiedBackup).toLocaleString("pt-BR")}</p>}
        {presence?.lastAdsReplay && <p className="text-xs">Último replay ADS na Reserva: {new Date(presence.lastAdsReplay.completedAt).toLocaleString("pt-BR")} · {presence.lastAdsReplay.copiedEvents} eventos copiados</p>}
        {localStatus?.lastSyncAt && <p className="text-xs">Último contato de Música: {new Date(localStatus.lastSyncAt).toLocaleString("pt-BR")}</p>}
        {localStatus?.error && <p className="text-xs">{LOCAL_STATUS_ERRORS[localStatus.error] ?? "Falha na conexão ou sincronização local."}</p>}
        {desktop && <p className="text-xs">O estado de Música não comprova migração dos demais módulos.</p>}
      </TooltipContent>
    </Tooltip>
  );
}
