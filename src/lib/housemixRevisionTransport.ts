import { supabase } from "@/integrations/supabase/client";
import { createHouseMixRevisionCoordinator, type HouseMixDomain, type Revision } from "./housemixRevisionSync";
import type { RealtimeChannel } from "@supabase/supabase-js";

/** Enabled after the revision migration; explicit false is an emergency rollback switch. */
export const houseMixRevisionPilotEnabled = () => import.meta.env.VITE_HOUSEMIX_SMART_SYNC_PILOT !== "false";
type Entry = {
  coordinator: ReturnType<typeof createHouseMixRevisionCoordinator>;
  references: number;
  channel?: RealtimeChannel;
  closing: boolean;
  cleanup?: ReturnType<typeof setTimeout>;
  online: () => void;
};
const entries = new Map<string, Entry>();
function connect(owner: string, entry: Entry) {
  if (entry.channel || entry.closing || !entry.references) return;
  try {
    const channel = supabase.channel(`housemix-sync:${owner}`, { config: { private: true } });
    entry.channel = channel;
    channel.on("broadcast", { event: "changed" }, () => {
      if (entry.channel === channel) entry.coordinator.wake();
    }).subscribe(status => {
      if (entry.channel !== channel) return;
      if (status === "SUBSCRIBED") entry.coordinator.wake();
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        // Reconcile without waiting for the normal safety interval.
        entry.coordinator.wake();
      }
    });
  } catch (error) {
    console.warn("House Mix revision Realtime unavailable", error);
    // The independent revision read and the legacy paths remain active.
  }
}
export function watchHouseMixRevisions(owner: string, modules: readonly HouseMixDomain[],
  apply: (module: HouseMixDomain, revision: number) => Promise<boolean>) {
  if (!houseMixRevisionPilotEnabled() || !/^[0-9a-f-]{36}$/i.test(owner)) return () => {};
  let entry = entries.get(owner);
  if (!entry) {
    const coordinator = createHouseMixRevisionCoordinator({
      read: async () => {
        const result = await (supabase.from("housemix_sync_revisions" as any) as any)
          .select("module,revision").eq("user_id", owner);
        if (result.error) throw result.error;
        if (!Array.isArray(result.data)) throw new Error("Revision snapshot missing");
        return result.data as Revision[];
      },
      online: () => navigator.onLine,
      criticalIntervalMs: 15 * 60_000,
      normalIntervalMs: 15 * 60_000,
      onError: error => console.warn("House Mix revision reconciliation", error),
    });
    entry = { coordinator, references: 0, closing: false, online: coordinator.wake };
    entries.set(owner, entry);
    window.addEventListener("online", entry.online);
  }
  const current = entry;
  clearTimeout(current.cleanup);
  current.references++;
  const unwatch = current.coordinator.watch(modules, apply);
  connect(owner, current);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    unwatch();
    if (--current.references) return;
    // Reuse the same subscription across React remounts, not a second channel
    // with the same topic while the old channel is being removed.
    current.cleanup = setTimeout(() => {
      if (current.references || current.closing) return;
      current.closing = true;
      const channel = current.channel;
      current.channel = undefined;
      void Promise.resolve().then(() => channel && supabase.removeChannel(channel))
        .catch(error => console.warn("House Mix revision channel cleanup", error))
        .finally(() => {
          current.closing = false;
          if (current.references) { connect(owner, current); return; }
          current.coordinator.stop();
          window.removeEventListener("online", current.online);
          if (entries.get(owner) === current) entries.delete(owner);
        });
    }, 100);
  };
}
