/** Master level of the vMix, from its own XML: <audio><master meterF1 meterF2/></audio>, from 0 to 1. */
export function masterLevels(text: string): [number, number] | null {
  const tag = /<audio>[\s\S]*?<master\b([^>]*)>/i.exec(text)?.[1]; if (!tag) return null;
  const read = (name: string) => { const value = new RegExp(`\\b${name}="([^"]*)"`, "i").exec(tag)?.[1]?.trim(), number = value ? Number(value.replace(",", ".")) : NaN; return Number.isFinite(number) ? Math.max(0, number) : null; };
  const left = read("meterF1"), right = read("meterF2");
  return left === null || right === null ? null : [toDb(left), toDb(right)];
}
export const FLOOR = -60;
export const toDb = (level: number) => level > 0 ? Math.min(0, Math.max(FLOOR, 20 * Math.log10(level))) : FLOOR;
/** The scale opens more room for the loud part, as in the meter of the vMix: 0 at the top, 1 at the bottom. */
const SCALE: [number, number][] = [[0, 0], [-5, .13], [-10, .27], [-15, .4], [-20, .53], [-30, .71], [-40, .84], [-50, .93], [FLOOR, 1]];
export function meterPlace(db: number) {
  if (db >= 0) return 0;
  for (let i = 1; i < SCALE.length; i++) if (db >= SCALE[i][0]) { const [a, from] = SCALE[i - 1], [b, to] = SCALE[i]; return from + (a - db) / (a - b) * (to - from); }
  return 1;
}
export type MeterLine = { shown: number; peak: number; peakAt: number };
export const restLine = (): MeterLine => ({ shown: FLOOR, peak: FLOOR, peakAt: 0 });
/** Up at once, down slowly; the peak waits a little before falling. */
export function moveLine(line: MeterLine, target: number, now: number, elapsed: number): MeterLine {
  const shown = target >= line.shown ? target : Math.max(target, line.shown - 34 * elapsed);
  if (shown >= line.peak) return { shown, peak: shown, peakAt: now };
  return { shown, peak: now - line.peakAt < 1200 ? line.peak : Math.max(shown, line.peak - 22 * elapsed), peakAt: line.peakAt };
}
