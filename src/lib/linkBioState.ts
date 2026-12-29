import { useCallback, useEffect, useRef, useState } from "react";

export type LinkBioPageState = { state: "published" | "draft" | "waiting" | "problem" | "empty"; reason?: "offline" | "site" | "address" | "station"; at: string | null };
const ask = (value?: "publish") => (window.houseMixDesktop!.localPrograms as unknown as (operation: string, value?: unknown) => Promise<LinkBioPageState>)("link-bio", value);
const PROBLEM: Record<string, string> = {
  offline: "O computador principal está sem internet. O que você salvou está guardado e vai para a página assim que a internet voltar.",
  site: "O site da Nexo não respondeu agora. O House Mix tenta de novo sozinho.",
  address: "Esse endereço curto já é de outra rádio. Escolha outro e salve de novo.",
  station: "Esta rádio ainda não está autorizada no site da Nexo.",
};
/** What the screen says about the public page, always from what is really there. */
export function pageMessage(page: LinkBioPageState | null, saved: boolean, now = Date.now()): { label: string; text: string; good: boolean } {
  if (!saved) return { label: "Não salvo", text: "", good: false };
  const at = page?.at ? new Date(page.at) : null, today = at && at.toDateString() === new Date(now).toDateString();
  const when = at && !Number.isNaN(at.getTime()) ? `${today ? "hoje" : at.toLocaleDateString("pt-BR")}, às ${at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : "";
  if (page?.state === "published") return { label: "Publicada", text: `A página na internet está igual a esta tela.${when ? ` Última atualização: ${when}.` : ""}`, good: true };
  if (page?.state === "draft") return { label: "Fora do ar", text: "A página está salva, mas fora do ar. Ligue a publicação e salve para o público ver.", good: false };
  if (page?.state === "waiting") return { label: "Publicando", text: "Enviando para a página na internet. Leva poucos segundos.", good: false };
  if (page?.state === "problem") return { label: "Não publicada", text: PROBLEM[page.reason ?? "site"], good: false };
  return { label: "Salva na rádio", text: "", good: false };
}
export function useLinkBioState(active: boolean) {
  const [page, setPage] = useState<LinkBioPageState | null>(null), quick = useRef(0), timer = useRef<number>(), live = useRef(true);
  const read = useCallback(async () => {
    window.clearTimeout(timer.current);
    try { const next = await ask(); if (live.current) setPage(next); if (next.state === "published") quick.current = 0; } catch { /* asked again below */ }
    if (live.current) timer.current = window.setTimeout(() => void read(), Date.now() < quick.current ? 1500 : 20_000);
  }, []);
  useEffect(() => { live.current = true; if (active) void read(); return () => { live.current = false; window.clearTimeout(timer.current); }; }, [active, read]);
  return { page,
    follow: () => { quick.current = Date.now() + 60_000; setPage(old => ({ state: "waiting", at: old?.at ?? null })); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void read(), 1500); },
    again: () => { setPage(old => ({ state: "waiting", at: old?.at ?? null })); void ask("publish").then(next => { if (live.current) setPage(next); }, () => void read()); } };
}
