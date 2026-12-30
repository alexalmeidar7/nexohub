export type LocalLocutorStatus = { state: "paired" | "unpaired" | "setup" | "blocked"; canPair: boolean; email?: string; remembered?: boolean; route?: StationRoute };
export type StationRoute = "network" | "internet" | "none";
export type AccessNews = { route: StationRoute } | { waiting: { station: string } | null };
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
  operation: "status" | "join" | "join-cancel" | "forget" | "resume" | "login" | "logout" | "snapshot" | "media" | "interactivity" | "audience" | "vmix-keys" | "vmix-scores" | "presenter-swap" | "people" | "person", value?: unknown,
) => Promise<unknown>;

export const getLocalLocutor = () => (window as Window & {
  locutorDesktop?: { local?: LocalLocutorRequest };
}).locutorDesktop?.local;

export const getLocutorUpdates = () => (window as Window & {
  locutorDesktop?: { onLocalUpdate?: (callback: (value: { connected: boolean; expired?: boolean; changed?: boolean }) => void) => () => void };
}).locutorDesktop?.onLocalUpdate;

export const getLocutorNews = () => (window as Window & {
  locutorDesktop?: { onAccess?: (callback: (value: AccessNews) => void) => () => void };
}).locutorDesktop?.onAccess;
