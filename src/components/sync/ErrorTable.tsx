import { KIND_LABEL, formatDateTime, type ErrorRow } from "./syncTelemetry";

export default function ErrorTable({ rows, onResolve, busy }: { rows: ErrorRow[]; onResolve?: (id: string) => void; busy?: string | null }) {
  return <div className="overflow-x-auto rounded-2xl border border-slate-200">
    <table className="w-full min-w-[720px] text-left text-xs">
      <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
        <tr><th className="px-3 py-2">Data/hora</th><th className="px-3 py-2">Erro</th><th className="px-3 py-2">Módulo / dispositivo</th>
          <th className="px-3 py-2">Super admin</th><th className="px-3 py-2">Situação</th>{onResolve && <th className="px-3 py-2"/>}</tr>
      </thead>
      <tbody>
        {rows.map(row => <tr key={row.id} className="border-t border-slate-100">
          <td className="whitespace-nowrap px-3 py-2 text-slate-600">{formatDateTime(row.occurredAt)}</td>
          <td className="px-3 py-2 font-semibold text-slate-900">{row.name}</td>
          <td className="px-3 py-2 text-slate-600">{row.module}{row.device ? " · " + (KIND_LABEL[row.device] ?? row.device.slice(0, 8)) : ""}</td>
          <td className="px-3 py-2">{row.delivery === "sent"
            ? <span className="text-emerald-800">Enviado em {formatDateTime(row.deliveredAt)}</span>
            : <span className="text-amber-900">Pendente de envio</span>}</td>
          <td className="px-3 py-2">{row.status === "open"
            ? <span className="rounded-full bg-red-100 px-2 py-1 text-[10px] font-bold text-red-800">Aberto</span>
            : <span className="rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-800" title={formatDateTime(row.resolvedAt)}>Resolvido</span>}</td>
          {onResolve && <td className="px-3 py-2 text-right">{row.status === "open" &&
            <button type="button" disabled={busy === row.id} onClick={() => onResolve(row.id)}
              className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50">Marcar resolvido</button>}</td>}
        </tr>)}
        {!rows.length && <tr><td colSpan={onResolve ? 6 : 5} className="px-3 py-4 text-center text-slate-500">Nenhum erro registrado.</td></tr>}
      </tbody>
    </table>
  </div>;
}
