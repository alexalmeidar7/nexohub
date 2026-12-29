export type LocalLocutorStatus = { state: "paired" | "unpaired" | "setup" | "blocked"; canPair: boolean; email?: string; remembered?: boolean };
export type LocalLocutorSession = { slug: string; role: "operator" | "viewer" };
type LocalRow = { id: string; data: Record<string, unknown> };
export type LocalLocutorSnapshot = {
  promoScreen?: {rows:{data:Record<string,unknown>}[]}|null;
  programs: { programs: LocalRow[]; presenters: Record<string, unknown>[] };
  promotions: { rows: LocalRow[] } | null;
  citations: { rows: LocalRow[] } | null;
  company?: Record<string, unknown> | null;
  weather?: Record<string, unknown> | null;
  blitz?: LocalRow[];
  polls?: LocalRow[];
  battles?: LocalRow[];
  shortcuts?: { id: string; nome: string; shortcut: string; category?: string }[];
};
export type LocalLocutorRequest = (
  operation: "status" | "join" | "forget" | "resume" | "login" | "logout" | "snapshot" | "media" | "interactivity" | "audience" | "vmix-keys" | "vmix-scores", value?: unknown,
) => Promise<unknown>;

export const getLocalLocutor = () => (window as Window & {
  locutorDesktop?: { local?: LocalLocutorRequest };
}).locutorDesktop?.local;

export const getLocutorUpdates = () => (window as Window & {
  locutorDesktop?: { onLocalUpdate?: (callback: (value: { connected: boolean; expired?: boolean; changed?: boolean }) => void) => () => void };
}).locutorDesktop?.onLocalUpdate;
