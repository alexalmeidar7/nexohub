/**
 * The hours of a programme, one rule for the whole House Mix: it is on air from its start until just before its end. When one
 * ends at 17:00 and another starts at 17:00, at 17:00 the second one is on air. "00:00" as the end is midnight, and an end
 * before the start goes on after midnight.
 */
const DAY = 86_400;
export function hourSeconds(value: unknown): number {
  const [h, m, s] = String(value ?? "").trim().split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) && h >= 0 && h <= 24 && m >= 0 && m < 60 ? h * 3600 + m * 60 + (Number.isFinite(s) ? s : 0) : NaN;
}
/** Start and end in seconds of the day; the end is always after the start and may pass 24:00. */
export function hoursSpan(start: unknown, end: unknown): { from: number; to: number } | null {
  const from = hourSeconds(start), to = hourSeconds(end);
  return Number.isNaN(from) || Number.isNaN(to) ? null : { from, to: to <= from ? to + DAY : to };
}
/** On air at that second of the day of its start. */
export const onAirAt = (start: unknown, end: unknown, now: number) => { const span = hoursSpan(start, end); return Boolean(span && now >= span.from && now < span.to); };
/** The part of last night's programme that is still running now. */
export const carriesOver = (start: unknown, end: unknown, now: number) => { const span = hoursSpan(start, end); return Boolean(span && span.to > DAY && now < span.to - DAY); };
export const secondsNow = (date = new Date()) => date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
/** Two programmes at the same time on the same day. Ending when the other starts is not the same time. */
export function sameHours(a: { start: unknown; end: unknown }, b: { start: unknown; end: unknown }): boolean {
  const x = hoursSpan(a.start, a.end), y = hoursSpan(b.start, b.end);
  return Boolean(x && y && x.from < y.to && y.from < x.to);
}

/** 16:58, 16:59:59 and 17:01 become 17:00; 08:14:59 becomes 08:15. Any other time stays as it is. */
export function wholeTime(value: string, kind: "start" | "end"): string {
  const seconds = hourSeconds(value); if (Number.isNaN(seconds)) return value;
  const near = Math.round(seconds / 300) * 300; if (near === seconds || Math.abs(near - seconds) > 120) return value;
  // A start moved to midnight would go to another day.
  if (near >= DAY && kind === "start") return value;
  const at = near % DAY, text = `${String(Math.floor(at / 3600)).padStart(2, "0")}:${String(Math.floor(at / 60) % 60).padStart(2, "0")}`;
  return value.trim().length > 5 ? text + ":00" : text;
}
type Row = { id: string; nome?: string; estudio: string; dias_semana: string[]; horario_inicio: string; horario_fim: string; ativo: boolean; variavel?: boolean | null; deleted_at?: string | null };
/** The programmes whose hours change to whole ones. Nothing that would put two programmes at the same time changes. */
export function wholeSchedule<T extends Row>(rows: T[]): { row: T; horario_inicio: string; horario_fim: string }[] {
  const live = rows.filter(row => !row.deleted_at && hoursSpan(row.horario_inicio, row.horario_fim));
  const made = new Map(live.map(row => [row.id, { row, horario_inicio: wholeTime(row.horario_inicio, "start"), horario_fim: wholeTime(row.horario_fim, "end") }]));
  const clash = (a: T, b: T, x: { start: string; end: string }, y: { start: string; end: string }) => a.ativo && b.ativo && !a.variavel && !b.variavel && a.estudio === b.estudio && a.dias_semana.some(day => b.dias_semana.includes(day)) && sameHours(x, y);
  const old = (row: T) => ({ start: row.horario_inicio, end: row.horario_fim }), now = (row: T) => { const item = made.get(row.id)!; return { start: item.horario_inicio, end: item.horario_fim }; };
  for (const item of made.values()) if (hourSeconds(item.horario_inicio) === hourSeconds(item.horario_fim)) Object.assign(item, { horario_inicio: item.row.horario_inicio, horario_fim: item.row.horario_fim });
  for (let turn = 0, again = true; again && turn < live.length; turn++) {
    again = false;
    for (const a of live) for (const b of live) if (a !== b && clash(a, b, now(a), now(b)) && !clash(a, b, old(a), old(b))) for (const row of [a, b]) { const item = made.get(row.id)!; if (item.horario_inicio !== row.horario_inicio || item.horario_fim !== row.horario_fim) { item.horario_inicio = row.horario_inicio; item.horario_fim = row.horario_fim; again = true; } }
  }
  return [...made.values()].filter(({ row, horario_inicio, horario_fim }) => horario_inicio !== row.horario_inicio || horario_fim !== row.horario_fim);
}
