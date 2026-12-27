import type { LocalProgramsRequest } from "@/hooks/useLocalCommercial";
import { showStatusNotice } from "./activityStatus";

/** Local mode: what the operator saves on this computer, for the notices and the database status. */
export type BankSave = { phase: "start" | "end"; ok: boolean; byUser: boolean };
const EVENT = "housemix:bank-save";
const SAVES = new Set(["write", "commercial-save", "script-save"]);
// [singular, feminine]: "Ouvinte excluído", "Enquete salva".
const NAMES: Record<string, [string, boolean]> = {
  presenters: ["Participante", false], clients: ["Cliente", false], ouvintes: ["Ouvinte", false], agenda: ["Evento da agenda", false],
  blitz: ["Blitz", true], promotions: ["Promoção", true], citations: ["Citação", true], campaigns: ["Campanha", true],
  "ads-categories": ["Categorias", true], "studio-web": ["Cenário", false], "studio-images": ["Cenário", false], broadcast: ["Broadcast", false],
  "promo-screen": ["Tela do locutor", true], "vmix-connections": ["Conexão do vMix", true], "vmix-buttons": ["Botão do vMix", false],
  "vmix-presets": ["Preset do vMix", false], "station-profile": ["Dados da empresa", false], channels: ["Canal", false],
  "sorteio-premios": ["Prêmio", false], "sorteio-sorteios": ["Sorteio", false], "poll-history": ["Enquete", true],
  "battle-history": ["Batalha", true], "quiz-history": ["Quiz", false], programs: ["Programa", false],
};
let lastTouch = 0, lastNotice = 0, watching = false;
export function watchOperator() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  for (const event of ["pointerdown", "keydown"]) window.addEventListener(event, () => { lastTouch = Date.now(); }, { capture: true, passive: true });
  window.addEventListener("nexo-notify", () => { lastNotice = Date.now(); });
}
const announce = (detail: BankSave) => window.dispatchEvent(new CustomEvent<BankSave>(EVENT, { detail }));
export function onBankSave(notify: (save: BankSave) => void) {
  const listener = (event: Event) => notify((event as CustomEvent<BankSave>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
export function saveNotice(operation: string, value: unknown): string | null {
  const { domain, inactive, expectedVersion } = (value ?? {}) as { domain?: string; inactive?: boolean; expectedVersion?: number };
  const name = NAMES[operation === "write" ? "programs" : domain ?? ""];
  if (!name) return null;
  const [label, feminine] = name, plural = label === "Dados da empresa" || label === "Categorias";
  return `${label} ${inactive ? "excluíd" : expectedVersion ? "atualizad" : "salv"}${feminine ? "a" : "o"}${plural ? "s" : ""}`;
}
/** Every save of the screens passes here: the bank status reacts, and no save made by the operator ends in silence. */
export function trackBankSaves(request: LocalProgramsRequest): LocalProgramsRequest {
  watchOperator();
  const tracked = (async (operation: Parameters<LocalProgramsRequest>[0], value?: unknown) => {
    if (!SAVES.has(operation)) return request(operation, value);
    const startedAt = Date.now(), byUser = startedAt - lastTouch < 10_000;
    announce({ phase: "start", ok: false, byUser });
    try {
      const result = await request(operation, value);
      announce({ phase: "end", ok: true, byUser });
      const text = byUser && saveNotice(operation, value);
      // The screen's own message comes first; this one only covers the screens that say nothing.
      if (text) setTimeout(() => { if (lastNotice < startedAt) { lastNotice = Date.now(); showStatusNotice(text, "success"); } }, 1200);
      return result;
    } catch (error) {
      announce({ phase: "end", ok: false, byUser });
      if (byUser) setTimeout(() => {
        if (lastNotice < startedAt) { lastNotice = Date.now(); showStatusNotice("Não foi possível salvar. Tente de novo.", "error"); }
      }, 1200);
      throw error;
    }
  }) as LocalProgramsRequest;
  return tracked;
}
