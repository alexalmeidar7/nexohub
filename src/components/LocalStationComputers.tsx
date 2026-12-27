import { useCallback, useEffect, useState } from "react";
import { Copy, Loader2, Monitor, RefreshCw, Server } from "lucide-react";
import { toast } from "sonner";

export type StationComputer = { id: string; label: string; primary: boolean; badge: string; mine: boolean; online: boolean };
const failures: [string, string][] = [
  ["station_link_network_public", "A rede continua marcada como pública no Windows. Marque como particular para ligar outro computador."],
  ["station_link_network_closed", "A rede da rádio não abriu neste computador. Confira se o cabo ou o Wi-Fi está conectado e tente de novo."],
];

/** Offline House Mix: the station's computers come from the local database (principal and its secondaries). */
export default function LocalStationComputers({ link }: { link: NonNullable<NonNullable<Window["houseMixDesktop"]>["stationLink"]> }) {
  const [computers, setComputers] = useState<StationComputer[]>([]);
  const [secondary, setSecondary] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ code: string; expiresAt: string } | null>(null);
  const reload = useCallback(async () => {
    try {
      const value = await link("list") as { computers: StationComputer[]; secondary: boolean };
      setComputers(value.computers);
      setSecondary(value.secondary);
      setError("");
    } catch { setError("Não foi possível ler a lista de computadores."); }
    finally { setLoading(false); }
  }, [link]);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 10_000);
    return () => window.clearInterval(timer);
  }, [reload]);
  useEffect(() => {
    if (!created) return;
    const timer = window.setTimeout(() => setCreated(null), Math.max(0, Date.parse(created.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [created]);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); }
    catch (reason) {
      const text = String((reason as Error)?.message ?? reason);
      toast.error(failures.find(([key]) => text.includes(key))?.[1] ?? "Não foi possível concluir. Tente de novo.");
    } finally { setBusy(false); }
  };
  const create = () => run(async () => {
    setCreated(null);
    setCreated(await link("create") as { code: string; expiresAt: string });
    toast.success("Código copiado. Cole no outro computador.");
  });
  return <div className="space-y-5">
    <p className="text-sm text-slate-600">
      Um principal por emissora, com o banco da rádio. Os demais computadores são secundários e usam o banco dele.
    </p>
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-extrabold uppercase tracking-wider text-slate-800">Computadores da emissora ({computers.length})</span>
      <button type="button" disabled={loading || busy} onClick={() => void reload()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-40">
        <RefreshCw size={13}/> Atualizar
      </button>
    </div>
    {error && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{error}</p>}
    <div className="space-y-2">
      {computers.map(computer => <div key={computer.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 px-4 py-3">
        {computer.primary ? <Server size={20} className="shrink-0 text-[#0055ff]"/> : <Monitor size={20} className="shrink-0 text-slate-500"/>}
        <div className="min-w-[150px] flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-sm text-slate-900">{computer.badge} · {computer.label}</strong>
            {computer.mine && <span className="text-[10px] font-semibold text-slate-500">Este computador</span>}
          </div>
          <p className="text-xs text-slate-500">{computer.primary ? "Principal" : "Secundário"} · {computer.online ? "conectado" : "desconectado"}</p>
        </div>
        {!secondary && !computer.primary && <button type="button" disabled={busy}
          onClick={() => void run(async () => { await link({ revoke: computer.id }); await reload(); })}
          className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-40">Remover</button>}
      </div>)}
    </div>
    {!secondary && <button type="button" disabled={busy || loading} onClick={() => void create()}
      className="inline-flex items-center gap-2 rounded-xl bg-[#0055ff] px-5 py-3 text-xs font-bold text-white hover:bg-[#0049dd] disabled:opacity-40">
      {busy ? <><Loader2 size={15} className="animate-spin"/> Abrindo a rede da rádio…</> : "Ligar outro computador"}
    </button>}
    {!secondary && created && <div className="space-y-2 rounded-xl bg-slate-50 p-4">
      <p className="text-sm text-slate-700">Cole este código no outro computador, na tela de login do House Mix. Ele vale até {new Date(created.expiresAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} e só serve uma vez.</p>
      <textarea readOnly ref={element => element?.style.setProperty("text-transform", "none", "important")} aria-label="Código para o outro computador" value={created.code} onFocus={event => event.target.select()}
        className="block h-20 w-full resize-none break-all rounded-lg border border-slate-200 bg-white p-2 text-[11px] text-slate-700"/>
      <button type="button" onClick={() => void navigator.clipboard.writeText(created.code).then(() => toast.success("Código copiado."))}
        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-200 px-3 py-2 text-xs font-semibold text-slate-800"><Copy size={13}/> Copiar código</button>
    </div>}
    {secondary && <button type="button" disabled={busy} onClick={() => void run(async () => { await link("unlink"); })}
      className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-40">Desligar este computador do principal</button>}
  </div>;
}
