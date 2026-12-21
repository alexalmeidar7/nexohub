import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import ErrorTable from "./ErrorTable";
import { currentMonth, telemetry, type ErrorRow } from "./syncTelemetry";

export default function SyncErrors() {
  const [month, setMonth] = useState(currentMonth());
  const [rows, setRows] = useState<ErrorRow[]>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async (value: string) => {
    try { const result = await telemetry<{ errors: ErrorRow[] }>({ op: "errors", month: value }); setRows(result.errors); setFailed(false); }
    catch { setFailed(true); }
  }, []);
  useEffect(() => { setRows(undefined); void load(month); }, [month, load]);
  async function resolve(id: string) {
    setBusy(id);
    try { await telemetry({ op: "resolve", id }); await load(month); }
    catch { toast.error("Não foi possível marcar como resolvido."); }
    finally { setBusy(null); }
  }
  const open = rows?.filter(row => row.status === "open").length ?? 0;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <label className="text-xs font-extrabold uppercase tracking-wider text-slate-700">Mês
        <input type="month" value={month} max={currentMonth()} onChange={event => event.target.value && setMonth(event.target.value)}
          className="mt-1 block rounded-xl bg-slate-100 px-3 py-2 text-sm font-normal normal-case tracking-normal text-slate-900"/>
      </label>
      {rows && <p className="text-xs text-slate-600">{rows.length} erro(s) no mês · {open} aberto(s)</p>}
    </div>
    {failed && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">O banco local não respondeu. Confira se o modo local está ativo neste computador.</p>}
    {!rows && !failed && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin"/>Lendo erros…</p>}
    {rows && <ErrorTable rows={rows} onResolve={id => void resolve(id)} busy={busy}/>}
    <p className="text-[11px] text-slate-500">Os erros ficam guardados neste computador. O envio ao super admin fica pendente até o Nexo Bridge Admin estar instalado.</p>
  </div>;
}
