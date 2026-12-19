import type { ClientAccountInfo } from "@/lib/clientAuthAccounts";

/**
 * Station identity of the signed-in account, built at runtime from the
 * account's own data (sub_users → main account, empresa_config → name).
 * Official desktop builds ship no client catalogue, so this is the only
 * source there. Only the current account is kept: never other clients.
 */
const CACHE_PREFIX = "housemix:session-station-account:";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let current: ClientAccountInfo[] = [];
const listeners = new Set<() => void>();

export function sessionStationAccounts(): readonly ClientAccountInfo[] {
  return current;
}

export function subscribeSessionStationAccounts(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setSessionStationAccounts(records: ClientAccountInfo[]): void {
  current = records;
  for (const listener of listeners) listener();
}

function valid(records: unknown, userId: string): records is ClientAccountInfo[] {
  if (!Array.isArray(records) || records.length < 1 || records.length > 2) return false;
  if (!records.some(r => r?.id === userId)) return false;
  return records.every(r => r && typeof r.id === "string" && uuid.test(r.id) && typeof r.email === "string" &&
    typeof r.nome === "string" && r.nome.trim() && typeof r.slug === "string" && /^[a-z0-9_-]{1,64}$/.test(r.slug) &&
    (r.parentUserId === undefined || uuid.test(r.parentUserId)));
}

export function readCachedStationAccounts(userId: string): ClientAccountInfo[] | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_PREFIX + userId.toLowerCase()) || "null");
    return valid(parsed, userId.toLowerCase()) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeCachedStationAccounts(userId: string, records: ClientAccountInfo[]): void {
  try { localStorage.setItem(CACHE_PREFIX + userId.toLowerCase(), JSON.stringify(records)); } catch { /* quota */ }
}

export interface StationAccountSources {
  /** sub_users row of this auth user, if any. */
  subUser(userId: string): Promise<{ parent_user_id: string | null; ativo: boolean | null; allowed_modules: string[] | null } | null>;
  /** empresa_config.nome of the station owner. */
  stationName(ownerId: string): Promise<string | null>;
  /** Folder slug for the station (desktopStationSlug in the HMD). */
  slug(ownerId: string, name: string): Promise<string>;
}

/** Builds the account records, or null when the account data is incomplete. */
export async function resolveStationAccounts(
  user: { id: string; email?: string | null },
  sources: StationAccountSources,
): Promise<ClientAccountInfo[] | null> {
  const id = user.id.toLowerCase();
  if (!uuid.test(id)) return null;
  const sub = await sources.subUser(id);
  const parent = sub?.ativo && sub.parent_user_id && uuid.test(sub.parent_user_id) ? sub.parent_user_id.toLowerCase() : null;
  const owner = parent || id;
  const name = (await sources.stationName(owner))?.trim();
  if (!name) return null;
  const slug = await sources.slug(owner, name);
  if (!/^[a-z0-9_-]{1,64}$/.test(slug)) return null;
  const base = { nome: name, razaoSocial: name, slug, cidade: "", timezone: "America/Sao_Paulo", plano: "" };
  const email = (user.email || "").trim().toLowerCase();
  if (!parent) return [{ ...base, id, email }];
  // The main record comes first, as in the catalogue: lookups by the owner id
  // must return the station, not the sub-account.
  return [
    { ...base, id: parent, email: "" },
    { ...base, id, email, isSubUser: true, parentUserId: parent, allowedModules: sub?.allowed_modules ?? undefined },
  ];
}
