import { useCallback, useEffect, useState } from "react";

export type SwapPerson = { id: string; nome: string; foto?: string | null };
export type PresenterSwap = { program: string; until: string; presenters: SwapPerson[] };
type Request = (operation: never, value?: unknown) => Promise<unknown>;
const ask = async (request: Request, value?: { program: string; presenters: string[] }) => {
  const answer = await (request as unknown as (operation: string, value?: unknown) => Promise<{ swaps?: PresenterSwap[] }>)("presenter-swap", value);
  return Array.isArray(answer?.swaps) ? answer.swaps : [];
};
export const activeSwap = (swaps: PresenterSwap[], program: string | null | undefined, now = Date.now()) => program ? swaps.find(swap => swap.program === program && Date.parse(swap.until) > now && swap.presenters.length) ?? null : null;
/** Why the change was not made, in the words of the studio. */
export function swapProblem(error: unknown) {
  const text = String((error as Error)?.message ?? error);
  if (text.includes("program_not_on_air")) return "Este programa já terminou. Feche e abra de novo para ver quem está no ar.";
  if (text.includes("unknown_presenter")) return "Este locutor não está mais no cadastro da rádio.";
  if (text.includes("forbidden") || text.includes("team_not_allowed")) return "Este acesso não pode trocar o locutor. Fale com o responsável da rádio.";
  return "Não consegui falar com o computador principal. Tente de novo.";
}
/** Who is really in the studio, the same in every computer of the station. */
export function usePresenterSwaps(request: Request | null | undefined, everyMs = 5000) {
  const [swaps, setSwaps] = useState<PresenterSwap[]>([]), [, setTurn] = useState(0);
  const keep = useCallback((next: PresenterSwap[]) => setSwaps(old => JSON.stringify(old) === JSON.stringify(next) ? old : next), []);
  useEffect(() => {
    if (!request) return;
    let live = true, timer = 0;
    // A principal of an earlier version does not know this: the grid is what counts.
    const turn = async () => { const next = await ask(request).catch(() => null); if (!live) return; if (next) keep(next); setTurn(value => value + 1); timer = window.setTimeout(turn, everyMs); };
    void turn(); return () => { live = false; window.clearTimeout(timer); };
  }, [request, everyMs, keep]);
  const change = useCallback(async (program: string, presenters: string[]) => { if (!request) throw new Error("local_station_unavailable"); keep(await ask(request, { program, presenters })); }, [request, keep]);
  return { swaps, change };
}
/** Who took the place in this edition, already with name and photo. */
export const inStudio = (program: unknown) => (program as { noEstudio?: SwapPerson[] } | null | undefined)?.noEstudio ?? null;
/** The programmes of the home screen with who is really in the studio. Without an answer the grid stays. */
export async function withPresenterSwaps<T extends { id: string; apresentadorId: string; apresentadoresIds: string[] }>(programs: T[]): Promise<T[]> {
  const desktop = (window as unknown as { houseMixDesktop?: { localPrograms?: Request } }).houseMixDesktop?.localPrograms;
  const swaps = desktop ? await ask(desktop).catch(() => []) : [];
  return !swaps.length ? programs : programs.map(program => { const swap = activeSwap(swaps, program.id); return swap ? { ...program, apresentadorId: swap.presenters[0].id, apresentadoresIds: swap.presenters.map(person => person.id), noEstudio: swap.presenters } : program; });
}
