import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  createRateTracker, detailLine, formatDuration, formatMb, isWaiting, overallPercent, running, transferred, type OperationProgress,
} from "@/lib/activationProgress";

const REASONS: Record<string, string> = {
  cancelled: "Cancelado. Nada foi apagado no Supabase.", space: "Espaço livre insuficiente no disco de destino.",
  running: "O PostgreSQL local ainda estava em uso. Tente novamente.", integrity: "A conferência não bateu. O banco anterior foi mantido.",
};
const OPERATION_TITLE: Record<string, string> = { prepare: "Preparando o PostgreSQL", import: "Importando dados da emissora", activate: "Ativando o Plano A", move: "Movendo o banco local" };

/** One progress panel for every long Plan A operation. */
export default function ActivationProgressPanel({ progress, cancellable, onCancel, failure }: {
  progress: OperationProgress; cancellable: boolean; onCancel: () => void; failure?: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  const tracker = useRef(createRateTracker());
  const started = useRef<number | undefined>();
  const live = running(progress);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  if (started.current !== progress.startedAt) { started.current = progress.startedAt; tracker.current.reset(); }
  const percent = overallPercent(progress);
  if (live) tracker.current.add(now, percent, transferred(progress));
  const remaining = live ? tracker.current.remaining(percent) : null;
  const rates = live ? tracker.current.rates() : null;
  const elapsed = (progress.finishedAt ?? now) - (progress.startedAt ?? now);
  const waiting = isWaiting(progress, now);
  const title = OPERATION_TITLE[progress.operation ?? "import"] ?? "Operação em andamento";
  const detail = detailLine(progress);

  if (!live) {
    const ok = !progress.reason && !["failed", "cancelled"].includes(progress.phase);
    return <div role="status" className={"space-y-1 rounded-xl p-3 " + (ok ? "bg-emerald-50 text-emerald-900" : "bg-slate-50 text-slate-900")}>
      <b>{ok ? title + " — concluído" : progress.phase === "cancelled" ? "Operação cancelada" : "Etapa interrompida"}</b>
      {ok && <p>
        {progress.rows != null && <>{new Intl.NumberFormat("pt-BR").format(progress.rows)} registros</>}
        {progress.rows != null && " · "}{progress.files != null ? progress.files + " arquivos · " : ""}
        {formatMb(progress.mediaBytes || progress.bytes)}
        {progress.tables != null ? ` · ${progress.tables} tabelas` : ""} · tempo gasto {formatDuration(elapsed)}
      </p>}
      {ok && (progress.database || progress.media) && <p className="break-all text-xs">Salvo em: {progress.database}{progress.media ? " · mídias em " + progress.media : ""}{progress.previous ? " (antes em " + progress.previous + ")" : ""}</p>}
      {!ok && <p className="text-red-800">{REASONS[progress.reason ?? ""] ?? failure}</p>}
      {progress.keptCopy && <p className="break-all text-xs">A cópia conferida foi mantida em {progress.keptCopy} para revisão. Nada foi apagado.</p>}
    </div>;
  }
  return <div role="status" aria-live="polite" className="space-y-2 rounded-xl bg-slate-50 p-4 text-slate-900">
    <div className="flex items-end justify-between gap-3">
      <div><b>{title}</b>{waiting && <p className="flex items-center gap-1 text-xs text-amber-900"><Loader2 size={12} className="animate-spin" />Aguardando resposta…</p>}</div>
      <span className="text-4xl font-bold tabular-nums leading-none text-blue-800">{percent}%</span>
    </div>
    <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="h-full rounded-full bg-blue-700 transition-[width] duration-500" style={{ width: percent + "%" }} />
    </div>
    <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-700">
      <span>Decorrido {formatDuration(elapsed)}</span>
      <span>{remaining == null ? "Calculando o tempo restante…" : "Restante ≈ " + formatDuration(remaining)}</span>
    </div>
    <p className="text-sm">{detail}</p>
    <p className="text-xs text-slate-600">
      {progress.rows != null && <>{new Intl.NumberFormat("pt-BR").format(progress.rows)} registros lidos · </>}
      {formatMb(transferred(progress))} copiados{rates && rates.bytesPerSecond > 0 ? " · " + formatMb(rates.bytesPerSecond) + "/s" : ""}
    </p>
    {cancellable && <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-2">
      <p className="text-xs text-slate-600">Cancelar é seguro: nada é apagado ou alterado no Supabase.</p>
      <button type="button" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold" onClick={onCancel}>Cancelar</button>
    </div>}
  </div>;
}
