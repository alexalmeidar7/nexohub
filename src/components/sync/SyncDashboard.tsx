import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Database, Download, FileDown, HardDrive, Loader2, TriangleAlert, Upload } from "lucide-react";
import { toast } from "sonner";
import ErrorTable from "./ErrorTable";
import { KIND_LABEL, currentMonth, formatBytes, formatDateTime, formatNumber, reportCsv, telemetry, type Dashboard, type DailyRow, type Report } from "./syncTelemetry";

const REFRESH_MS = 5_000, FAILURE_MS = 30_000;
const STATE_STYLE: Record<string, string> = {
  online: "bg-emerald-100 text-emerald-800", atrasado: "bg-amber-100 text-amber-900", offline: "bg-slate-200 text-slate-600",
  em_dia: "bg-emerald-100 text-emerald-800", sem_uso: "bg-slate-200 text-slate-600",
};
const STATE_LABEL: Record<string, string> = { online: "Online", atrasado: "Atrasado", offline: "Sem sinal", em_dia: "Em dia", sem_uso: "Sem uso" };

function Indicator({ icon, label, value, hint, alert }: { icon: React.ReactNode; label: string; value: string; hint?: string; alert?: boolean }) {
  return <div className={"rounded-2xl border p-4 " + (alert ? "border-red-200 bg-red-50" : "border-slate-200 bg-slate-50")}>
    <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-600">{icon}{label}</div>
    <div className="mt-2 text-2xl font-extrabold text-slate-900">{value}</div>
    {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
  </div>;
}

/** Bytes per day in the month: one series, so no legend; error days carry a status marker and label. */
export function DailyChart({ month, daily }: { month: string; daily: DailyRow[] }) {
  const [year, monthNumber] = month.split("-").map(Number);
  const days = new Date(year, monthNumber, 0).getDate();
  const byDay = new Map(daily.map(row => [Number(row.day.slice(8, 10)), row]));
  const max = Math.max(1, ...daily.map(row => row.bytes));
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ? byDay.get(hover) : undefined;
  return <div>
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
      <span>Pico do mês: <b className="text-slate-900">{formatBytes(max === 1 && !daily.length ? 0 : max)}</b></span>
      <span className="flex items-center gap-1.5"><TriangleAlert size={13} className="text-red-700"/>Dia com erro</span>
    </div>
    <div className="relative">
      <div className="flex h-40 items-end gap-[2px] border-b border-slate-300" role="img"
        aria-label={`Consumo de rede por dia em ${month}`}>
        {Array.from({ length: days }, (_, index) => {
          const day = index + 1, row = byDay.get(day), height = row ? Math.max(2, (row.bytes / max) * 100) : 0;
          return <button key={day} type="button" className="group relative flex h-full flex-1 items-end focus:outline-none"
            onMouseEnter={() => setHover(day)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(day)} onBlur={() => setHover(null)}
            aria-label={`Dia ${day}: ${row ? formatBytes(row.bytes) + ", " + formatNumber(row.reads) + " leituras" : "sem uso"}${row?.errorDay ? ", dia com erro" : ""}`}>
            <span className={"w-full rounded-t " + (row?.errorDay ? "bg-red-600" : "bg-[#0055ff]") + (hover === day ? " opacity-80" : "")}
              style={{ height: height + "%" }}/>
          </button>;
        })}
      </div>
      {shown && <div className="pointer-events-none absolute -top-2 right-0 rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow">
        <b>{shown.day.split("-").reverse().join("/")}</b> · {formatBytes(shown.bytes)} · {formatNumber(shown.reads)} leituras
        {shown.errorDay && <span> · dia com erro</span>}
      </div>}
    </div>
    <div className="mt-1 flex text-[10px] text-slate-500">
      {Array.from({ length: days }, (_, index) => <span key={index} className="flex-1 text-center">
        {(index + 1) % 5 === 0 || index === 0 ? index + 1 : ""}
        {byDay.get(index + 1)?.errorDay && <TriangleAlert size={10} className="mx-auto text-red-700" aria-hidden/>}
      </span>)}
    </div>
    <details className="mt-3 text-xs">
      <summary className="cursor-pointer font-semibold text-slate-700">Ver tabela do mês</summary>
      <table className="mt-2 w-full text-left">
        <thead><tr className="text-slate-500"><th>Dia</th><th>Leituras</th><th>Dados</th><th>Erros</th></tr></thead>
        <tbody>{daily.map(row => <tr key={row.day}><td>{row.day.split("-").reverse().join("/")}</td><td>{formatNumber(row.reads)}</td>
          <td>{formatBytes(row.bytes)}</td><td>{row.errorDay ? "Sim" : "—"}</td></tr>)}</tbody>
      </table>
    </details>
  </div>;
}

export default function SyncDashboard({ onConfigure }: { onConfigure: () => void }) {
  const [data, setData] = useState<Dashboard>();
  const [unavailable, setUnavailable] = useState(false);
  const [exporting, setExporting] = useState(false);
  useEffect(() => {
    let stopped = false, timer: ReturnType<typeof setTimeout>;
    // Completion-based: the next read starts only after the previous one ends; paused while hidden.
    async function poll() {
      let wait = REFRESH_MS;
      if (document.visibilityState === "visible") {
        try { const next = await telemetry<Dashboard>({ op: "dashboard" }); if (!stopped) { setData(next); setUnavailable(false); } }
        catch { if (!stopped) setUnavailable(true); wait = FAILURE_MS; }
      }
      if (!stopped) timer = setTimeout(poll, wait);
    }
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);
  async function exportReport() {
    if (exporting || !data) return;
    setExporting(true);
    try {
      const report = await telemetry<Report>({ op: "report", month: data.month || currentMonth() });
      const url = URL.createObjectURL(new Blob([reportCsv(report)], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url; link.download = `relatorio-sincronizacao-${report.month}.csv`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast.error("Não foi possível gerar o relatório do mês."); }
    finally { setExporting(false); }
  }

  if (unavailable && !data) return <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-700">
    <p className="font-semibold text-slate-900">O banco local ainda não está em uso neste computador.</p>
    <p>O painel mostra o banco local depois que o modo local estiver ativo. Nada é consultado no Supabase.</p>
    <button type="button" onClick={onConfigure} className="rounded-xl bg-[#0055ff] px-4 py-2 text-xs font-bold text-white">Configurar modo local</button>
  </div>;
  if (!data) return <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin"/>Lendo o banco local…</p>;

  return <div className="space-y-6">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <Indicator icon={<Database size={14}/>} label="Saúde do banco" value={data.health.state === "ok" ? "Saudável" : "Lento"}
        hint={`Resposta em ${data.health.latencyMs} ms`} alert={data.health.state !== "ok"}/>
      <Indicator icon={<HardDrive size={14}/>} label="Tamanho" value={formatBytes(data.databaseBytes)}/>
      <Indicator icon={<Download size={14}/>} label="Leituras hoje" value={formatNumber(data.today.reads)}/>
      <Indicator icon={<Upload size={14}/>} label="Enviado hoje" value={formatBytes(data.today.bytes)}/>
      <Indicator icon={<AlertTriangle size={14}/>} label="Erros abertos" value={formatNumber(data.errors.open)}
        hint={data.errors.pendingDelivery ? `${data.errors.pendingDelivery} pendente(s) de envio` : "Nenhum pendente de envio"} alert={data.errors.open > 0}/>
    </div>
    {unavailable && <p role="status" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Sem resposta do banco local. Mostrando a última leitura de {formatDateTime(data.generatedAt)}.</p>}

    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">Quem está usando o banco agora</h4>
        <span className="text-[11px] text-slate-500">Atualiza a cada 5 s</span>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
            <tr><th className="px-3 py-2">Dispositivo</th><th className="px-3 py-2">Situação</th><th className="px-3 py-2">Lendo</th>
              <th className="px-3 py-2 text-right">Leituras no dia</th><th className="px-3 py-2 text-right">Dados no dia</th><th className="px-3 py-2">Último sinal</th></tr>
          </thead>
          <tbody>
            {data.devices.map(row => <tr key={row.id} className="border-t border-slate-100">
              <td className="px-3 py-2"><b className="text-slate-900">{row.label || KIND_LABEL[row.kind]}</b>
                <div className="text-[11px] text-slate-500">{KIND_LABEL[row.kind] ?? row.kind}</div></td>
              <td className="px-3 py-2"><span className={"rounded-full px-2 py-1 text-[10px] font-bold " + STATE_STYLE[row.state]}>{STATE_LABEL[row.state]}</span></td>
              <td className="max-w-[220px] truncate px-3 py-2 font-mono text-[11px] text-slate-600" title={row.reading}>{row.reading || "—"}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.reads)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatBytes(row.bytes)}</td>
              <td className="px-3 py-2 text-slate-600">{formatDateTime(row.lastSeenAt)}</td>
            </tr>)}
            {!data.devices.length && <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-500">Nenhum dispositivo leu o banco local ainda.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>

    <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
      <section className="space-y-2">
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">Consumo de rede por dia · {data.month.split("-").reverse().join("/")}</h4>
        <DailyChart month={data.month} daily={data.daily}/>
      </section>
      <section className="space-y-2">
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">Para onde vão os dados</h4>
        {data.destinations.map(item => <div key={item.kind} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
          <div><b className="text-slate-900">{KIND_LABEL[item.kind]}</b>
            <div className="text-[11px] text-slate-500">{item.lastSeenAt ? "Último envio " + formatDateTime(item.lastSeenAt) : "Sem envio registrado"}</div></div>
          <span className={"rounded-full px-2 py-1 text-[10px] font-bold " + STATE_STYLE[item.state]}>
            {item.state === "em_dia" && <CheckCircle2 size={10} className="mr-1 inline"/>}{STATE_LABEL[item.state]}</span>
        </div>)}
      </section>
    </div>

    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">Erros recentes</h4>
        <button type="button" disabled={exporting} onClick={() => void exportReport()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0055ff] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
          {exporting ? <Loader2 size={14} className="animate-spin"/> : <FileDown size={14}/>}Relatório do mês</button>
      </div>
      <ErrorTable rows={data.errors.latest}/>
    </section>
  </div>;
}
