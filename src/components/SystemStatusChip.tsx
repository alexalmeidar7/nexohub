import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, AlertCircle, Bell, ArrowUpFromLine, ArrowDownToLine, Database } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDesktopMusicMode } from "@/hooks/useDesktopMusicMode";
import { dismissStatusNotice, useActivityStatus, type StatusTone } from "@/lib/activityStatus";

const TONES: Record<StatusTone, { bg: string; border: string; color: string }> = {
  success: { bg: "#16a34a", border: "rgba(255,255,255,0.28)", color: "#ffffff" },
  error: { bg: "#dc2626", border: "rgba(255,255,255,0.28)", color: "#ffffff" },
  info: { bg: "#0055ff", border: "rgba(255,255,255,0.28)", color: "#ffffff" },
};

export default function SystemStatusChip() {
  const { notice, active, lastByOrigin } = useActivityStatus();
  const reducedMotion = useReducedMotion();
  const mode = useDesktopMusicMode();
  const desktop = window.houseMixDesktop;
  const [localStatus, setLocalStatus] = useState<{connected:boolean;role?:string;pending?:number|null;error?:string|null}|null>(null);
  const [details, setDetails] = useState(false);
  useEffect(() => {
    const off = desktop?.onLocalMusicStatus?.(value => {
      const status = value as {connected:boolean;role?:string;pending?:number|null;error?:string|null};
      if (status && typeof status.connected === "boolean") setLocalStatus(status);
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
    } else if (localStatus?.connected && !localStatus.error) {
      text = localStatus.role === "primary_server" ? "Música · Banco local ativo" :
        localStatus.role === "workstation" ? "Música · LAN conectada" : "Música · Conexão local";
    } else {
      text = localStatus?.error ? "Música · Reconectando" : "Música · Aguardando conexão";
    }
  } else if (desktop && mode.kind === "blocked") {
    tone = "error"; Icon = AlertCircle; text = "Banco local não autorizado";
  } else if (desktop && mode.kind === "pending") {
    tone = "info"; text = "Verificando banco local";
  } else if (desktop && !operations.length && !notice) {
    text = "Online · Banco local não ativo";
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
        {desktop && <p className="text-xs">Banco de Música: {mode.kind === "local" ? (localStatus?.connected ? "conectado" : "aguardando conexão") : mode.kind === "cloud" ? "online" : mode.kind === "blocked" ? mode.reason : "verificando"}</p>}
        {localStatus && <p className="text-xs">Fila de Música: {localStatus.pending ?? "não informada"}</p>}
        {localStatus?.error && <p className="text-xs">Falha na conexão ou sincronização local.</p>}
        {desktop && <p className="text-xs">O estado de Música não comprova migração dos demais módulos.</p>}
      </TooltipContent>
    </Tooltip>
  );
}
