import { supabase } from "@/integrations/supabase/client";

export interface VmixAuditInput {
  user_id: string;
  locutor_nome: string | null;
  user_email: string | null;
  studio_name: string | null;
  button_id: string;
  button_name: string;
  button_category: string;
  points: number;
  program_name: string | null;
}
export type VmixAuditRow = VmixAuditInput & { id: string; created_at: string };
const key = (id: string) => `nexo_vmix_interaction_queue_v1:${id}`;
const historyKey = (id: string) => `nexo_vmix_interaction_history_v1:${id}`;
const active = new Map<string, Promise<void>>();
const lastFailure = new Map<string, number>();
const lastAttempt = new Map<string, number>();
export const VMIX_AUDIT_EVENT = "nexo:vmix-interaction-queued";
export function readPendingVmixInteractions(id: string): VmixAuditRow[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key(id)) || "[]");
    return Array.isArray(rows) ? rows.filter(row => row && row.user_id === id && row.id) : [];
  } catch { return []; }
}
export function readLocalVmixInteractions(id: string): VmixAuditRow[] {
  let history: VmixAuditRow[] = [];
  try { const rows = JSON.parse(localStorage.getItem(historyKey(id)) || "[]"); if (Array.isArray(rows)) history = rows.filter(row => row && row.user_id === id && row.id); } catch {}
  return [...new Map([...history, ...readPendingVmixInteractions(id)].map(row => [row.id, row])).values()];
}
function store(id: string, rows: VmixAuditRow[]) {
  localStorage.setItem(key(id), JSON.stringify(rows));
  window.dispatchEvent(new Event(VMIX_AUDIT_EVENT));
}
export function recordVmixInteraction(input: VmixAuditInput) {
  const row = { ...input, id: crypto.randomUUID(), created_at: new Date().toISOString() };
  store(input.user_id, [...readPendingVmixInteractions(input.user_id), row]);
  void flushVmixInteractions(input.user_id).catch(error => console.warn("[vMix] Registro local aguardando sincronização", error));
  return row;
}
export function flushVmixInteractions(id: string, force = false): Promise<void> {
  const running = active.get(id);
  if (running) return running;
  if (!navigator.onLine || (!force && (Date.now() - (lastFailure.get(id) || 0) < 60000 || Date.now() - (lastAttempt.get(id) || 0) < 15000))) return Promise.resolve();
  const rows = readPendingVmixInteractions(id).slice(0, 250);
  if (!rows.length) return Promise.resolve();
  lastAttempt.set(id, Date.now());
  const task = (async () => {
    const { error } = await (supabase.from("vmix_button_interactions" as any) as any).upsert(rows, { onConflict: "id", ignoreDuplicates: true });
    if (error) { lastFailure.set(id, Date.now()); throw error; }
    const sent = new Set(rows.map(row => row.id));
    // Retain confirmed local records for offline reporting; if storage fails, keep queue intact.
    const cutoff = Date.now() - 45 * 86400000;
    const history = readLocalVmixInteractions(id).filter(row => Date.parse(row.created_at) >= cutoff);
    localStorage.setItem(historyKey(id), JSON.stringify(history));
    store(id, readPendingVmixInteractions(id).filter(row => !sent.has(row.id)));
    lastFailure.delete(id);
  })().finally(() => active.delete(id));
  active.set(id, task);
  return task;
}
