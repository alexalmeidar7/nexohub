/**
 * The clock of the station: "Fuso horário" of Dados da empresa. A radio in Mato Grosso do Sul is one hour behind Brasília and
 * registers its programmes in its own hours, whatever the computer's clock says.
 */
const DEFAULT = "America/Sao_Paulo";
let known: string | null = null;
export const stationZone = () => known ?? DEFAULT;
export function setStationZone(value: unknown) {
  if (typeof value !== "string" || !value) return;
  try { new Intl.DateTimeFormat("en", { timeZone: value }); known = value; } catch { /* an unknown name keeps the last one */ }
}
/** A date whose getHours(), getDay()... are the station's. For the schedule only, never to save an instant. */
export function stationNow(date = new Date()): Date {
  if (!known) return date;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: known, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .formatToParts(date).map(part => [part.type, Number(part.value)]));
  return new Date(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}
