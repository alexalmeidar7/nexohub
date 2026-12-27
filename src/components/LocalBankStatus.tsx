import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowUpFromLine, CheckCircle2, Database, Loader2, Monitor, MonitorDown, Music, ShieldCheck } from "lucide-react";
import { onBankSave } from "@/lib/bankSaves";

type Computer = { label: string; badge: string; primary: boolean; mine: boolean; online: boolean; sending: boolean; receivedAt: number | null };
type Distribution = { computers?: Computer[]; serverName?: string | null; lastVerifiedBackup?: number | null };
type MusicStatus = { connected: boolean; role?: string; transport?: "loopback" | "lan"; serverHostname?: string; error?: string | null } | null;
type Tone = "ok" | "busy" | "warn" | "error";
const COLORS: Record<Tone, string> = { ok: "#15803d", busy: "#0055ff", warn: "#b45309", error: "#dc2626" };
const TEXTS: Record<Tone, string> = { ok: "#4ade80", busy: "#8fb4ff", warn: "#fbbf24", error: "#fca5a5" };
const nameOf = (computer: Computer) => computer.primary ? "Principal" : "Secundário " + computer.badge.replace(/\D/g, "");
export const time = (value: number) => {
  const date = new Date(value), today = new Date().toDateString() === date.toDateString();
  const hour = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return today ? `Hoje, às ${hour}` : `${date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, às ${hour}`;
};
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * The station's database in one glance. At rest it is green. Blue only appears while something the operator saved
 * is really on its way, and a secondary only turns "ok" after that computer confirmed that it received everything.
 */
export default function LocalBankStatus({ serverStatus, problem }: { serverStatus: HouseMixLocalServerStatus | null; problem: HouseMixLocalServerProblem | null }) {
  const desktop = window.houseMixDesktop;
  const [music, setMusic] = useState<MusicStatus>(null);
  const [state, setState] = useState<Distribution | null>(null);
  const [step, setStep] = useState<{ text: string; tone: Tone } | null>(null);
  const [open, setOpen] = useState(false);
  const [lastSong, setLastSong] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const turn = useRef(0);
  const read = useCallback(async () => {
    try {
      const value = await desktop?.localMusic?.("distribution-status") as Distribution | null;
      if (value) setState(value);
      return value ?? null;
    } catch { return null; }
  }, [desktop]);

  useEffect(() => {
    const off = desktop?.onLocalMusicStatus?.(value => {
      const next = value as MusicStatus;
      if (next === null || typeof next?.connected === "boolean") setMusic(next);
    });
    let song = "";
    const offSong = desktop?.onLocalMusic?.(value => {
      const current = (value as { state?: { musica?: string; artista?: string } } | null)?.state;
      const key = current?.musica ? current.musica + "\n" + (current.artista ?? "") : "";
      if (key && key !== song) { song = key; setLastSong(Date.now()); }
    });
    return () => { off?.(); offSong?.(); };
  }, [desktop]);
  const connected = music?.connected === true;
  useEffect(() => {
    if (!connected) return;
    void read();
    const timer = setInterval(() => void read(), open ? 3_000 : 15_000);
    return () => clearInterval(timer);
  }, [connected, read, open]);

  useEffect(() => onBankSave(save => {
    if (!save.byUser) return;
    const mine = ++turn.current;
    const current = () => turn.current === mine;
    if (save.phase === "start") {
      setTimeout(() => { if (current()) setStep({ text: "Salvando no banco", tone: "busy" }); }, 350);
      return;
    }
    if (!save.ok) { setStep(null); return; }
    void (async () => {
      const others = (value: Distribution | null) => (value?.computers ?? []).filter(item => !item.mine && !item.primary && item.online);
      let value = await read();
      if (!current()) return;
      const targets = others(value);
      if (targets.length && value?.computers?.some(item => item.mine && item.primary)) {
        const names = targets.length === 1 ? "o " + nameOf(targets[0]) : "os secundários";
        setStep({ text: "Enviando para " + names, tone: "busy" });
        const until = Date.now() + 20_000;
        await wait(900);
        while (current() && others(value = await read()).some(item => item.sending) && Date.now() < until) await wait(700);
        if (!current()) return;
        const late = others(value).some(item => item.sending);
        setStep(late ? { text: (targets.length === 1 ? nameOf(targets[0]) : "Secundários") + " demorando", tone: "warn" }
          : { text: targets.length === 1 ? nameOf(targets[0]) + " ok" : "Secundários ok", tone: "ok" });
        await wait(3000);
      }
      if (current()) setStep(null);
    })();
  }), [read]);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  const secondary = music?.transport === "lan" || music?.role === "workstation";
  const computers = state?.computers ?? [];
  const missing = secondary ? [] : computers.filter(item => !item.primary && !item.online);
  const rest: { text: string; tone: Tone } = connected ? { text: "Banco atualizado", tone: "ok" }
    : secondary ? { text: "Procurando o principal", tone: "warn" }
    : problem && serverStatus !== "ready" ? { text: "Banco com problema", tone: "error" }
    : { text: serverStatus === "retrying" ? "Reconectando ao banco" : "Abrindo o banco", tone: "warn" };
  const shown = connected && step ? step : rest;
  const Icon = shown.tone === "ok" ? (step ? CheckCircle2 : Database) : shown.tone === "busy" ? ArrowUpFromLine : shown.tone === "warn" ? Loader2 : AlertCircle;

  const row = (key: string, RowIcon: typeof Database, title: string, detail: string, status: string, tone: Tone | "off") => (
    <li key={key} className="flex items-center gap-3 border-b border-white/10 py-3 last:border-b-0">
      <RowIcon size={19} className="shrink-0 text-[#8fb4ff]" aria-hidden/>
      <div className="min-w-0 flex-1"><p className="truncate text-[13px] font-semibold text-white">{title}</p>
        <p className="text-xs leading-snug text-slate-300">{detail}</p></div>
      <span className="shrink-0 text-xs font-semibold" style={{ color: tone === "off" ? "#a9b9d2" : TEXTS[tone] }}>{status}</span>
    </li>);
  const principal = computers.find(item => item.primary);
  return (
    <div ref={box} className="relative hidden shrink-0 sm:block">
      <button type="button" data-nexo-status-chip aria-expanded={open} title={shown.text} onClick={() => setOpen(value => !value)}
        className="flex w-[220px] items-center gap-2 overflow-hidden rounded-full border border-white/25 px-3.5 py-2 text-left text-xs font-semibold text-white"
        style={{ background: COLORS[shown.tone], transition: "background-color 300ms ease" }}>
        <Icon size={14} aria-hidden className={"shrink-0 " + (shown.tone === "warn" ? "animate-spin" : shown.tone === "busy" ? "animate-pulse" : "")}/>
        <span role="status" aria-live="polite" className="min-w-0 truncate">{shown.text}</span>
      </button>
      {open && <div role="dialog" aria-label="Situação do banco de dados" className="absolute right-0 top-full z-[60] mt-2 w-[370px] max-w-[92vw] rounded-2xl border border-white/15 bg-[#0f1830] px-4 py-1 shadow-xl">
        <ul>
          {row("bank", Database, "Banco da rádio",
            !connected ? (secondary ? "Confira se o computador principal está ligado e com o House Mix aberto." : problem?.message ?? "Aguarde alguns segundos.")
              : secondary ? `No computador principal${principal ? ` (${principal.label})` : ""}` : `Neste computador${principal ? ` (${principal.label})` : ""}`,
            connected ? "Atualizado" : "Sem conexão", connected ? "ok" : rest.tone)}
          {connected && computers.filter(item => !item.primary).map(item => row(item.badge, item.sending ? MonitorDown : Monitor, nameOf(item) + (item.mine ? " (este)" : ""),
            item.online ? item.receivedAt ? `${item.label} · recebeu ${time(item.receivedAt).toLowerCase()}` : item.label : `${item.label} · desligado ou com o House Mix fechado`,
            !item.online ? "Desligado" : item.sending ? "Recebendo" : "Atualizado", !item.online ? "off" : item.sending ? "busy" : "ok"))}
          {row("music", Music, "Música no ar", lastSong ? `Última troca: ${time(lastSong).toLowerCase()}` : "Esperando a próxima música", connected ? "Recebendo" : "Parada", connected ? "ok" : "off")}
          {connected && !secondary && row("backup", ShieldCheck, "Último backup", state?.lastVerifiedBackup ? time(state.lastVerifiedBackup) : "Ainda não foi feito neste computador",
            state?.lastVerifiedBackup ? "Conferido" : "Aguardando", state?.lastVerifiedBackup ? "ok" : "off")}
        </ul>
        {missing.length > 0 && <p className="pb-3 text-xs leading-snug text-slate-300">Quando o secundário abrir, ele recebe sozinho o que mudou.</p>}
      </div>}
    </div>
  );
}
