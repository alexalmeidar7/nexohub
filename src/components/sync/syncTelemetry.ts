export type DeviceRow = { id: string; kind: string; label: string; reading: string; lastSeenAt: string; state: "online" | "atrasado" | "offline"; reads: number; bytes: number };
export type ErrorRow = { id: string; occurredAt: string; name: string; module: string; device: string; status: "open" | "resolved"; resolvedAt: string | null; delivery: "pending" | "sent"; deliveredAt: string | null };
export type DailyRow = { day: string; reads: number; bytes: number; errors: number; errorDay: boolean };
export type Dashboard = {
  generatedAt: string; month: string;
  health: { state: "ok" | "lento"; latencyMs: number };
  databaseBytes: number;
  today: { reads: number; bytes: number };
  errors: { open: number; pendingDelivery: number; latest: ErrorRow[] };
  devices: DeviceRow[];
  destinations: { kind: string; devices: number; lastSeenAt: string | null; state: "em_dia" | "atrasado" | "sem_uso" }[];
  daily: DailyRow[]; errorDays: string[];
};
export type Report = { month: string; usage: { day: string; device: string; destination: string; reads: number; bytes: number; errors: number }[]; errors: ErrorRow[] };

export const KIND_LABEL: Record<string, string> = {
  principal: "Computador principal", secundario: "Computador secundário", vmix: "vMix", app_tv: "App TV",
  player: "Player web", plano_b: "Plano B", outro: "Outro",
};

/** Local API only (IPC → API local). Never calls Supabase. */
export function telemetry<T>(value: Record<string, unknown>): Promise<T> {
  const call = window.houseMixDesktop?.localPrograms;
  if (!call) return Promise.reject(new Error("local_programs_unavailable"));
  return call("telemetry", value) as Promise<T>;
}

export const formatBytes = (bytes = 0) => {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes, unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: unit ? 1 : 0 }).format(value) + " " + units[unit];
};
export const formatNumber = (value = 0) => new Intl.NumberFormat("pt-BR").format(value);
export const formatDateTime = (value: string | null) => value
  ? new Date(value).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
  : "—";
export const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

const csvCell = (value: unknown) => {
  const text = String(value ?? "");
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
/** Monthly report as CSV (semicolon, Excel pt-BR). */
export function reportCsv(report: Report): string {
  const lines = [["Dia", "Dispositivo", "Destino", "Leituras", "Bytes", "Erros"].join(";")];
  for (const row of report.usage) lines.push([row.day, row.device, KIND_LABEL[row.destination] ?? row.destination, row.reads, row.bytes, row.errors].map(csvCell).join(";"));
  lines.push("", ["Data/hora", "Erro", "Módulo", "Dispositivo", "Enviado ao super admin", "Situação", "Resolvido em"].join(";"));
  for (const row of report.errors) lines.push([formatDateTime(row.occurredAt), row.name, row.module, row.device,
    row.delivery === "sent" ? "Sim" : "Pendente", row.status === "open" ? "Aberto" : "Resolvido", formatDateTime(row.resolvedAt)].map(csvCell).join(";"));
  return "\ufeff" + lines.join("\r\n");
}
