/** Durable invalidation coordinator. A broadcast is a wake-up, never proof of delivery.
 * Revisions are read from the authoritative database; acknowledgements are per consumer
 * and only advance after that consumer has applied its current state. */
export const HOUSEMIX_DOMAINS = ["music", "script", "scenes", "programs", "logos", "promotions", "agenda", "settings", "interactions", "citations"] as const;
export type HouseMixDomain = typeof HOUSEMIX_DOMAINS[number];
export type Revision = { module: string; revision: number | string };
type Apply = (module: HouseMixDomain, revision: number) => Promise<boolean>;
type Listener = { modules: Set<HouseMixDomain>; applied: Map<HouseMixDomain, number>; running: Set<HouseMixDomain>; apply: Apply; active: boolean };
type Options = {
  read: () => Promise<Revision[]>;
  online: () => boolean;
  onError?: (error: unknown) => void;
  criticalIntervalMs?: number;
  normalIntervalMs?: number;
  debounceMs?: number;
};
const domains = new Set<string>(HOUSEMIX_DOMAINS);
const critical = new Set<HouseMixDomain>(["music", "script", "scenes", "programs"]);
export function createHouseMixRevisionCoordinator(options: Options) {
  const latest = new Map<HouseMixDomain, number>();
  const listeners = new Set<Listener>();
  let stopped = false, reading = false, pending = false, failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let safetyTimer: ReturnType<typeof setTimeout> | undefined;
  const report = (error: unknown) => options.onError?.(error);
  const pump = (listener: Listener, module: HouseMixDomain) => {
    const revision = latest.get(module) || 0;
    if (stopped || !listener.active || !options.online() || listener.running.has(module) ||
        revision <= (listener.applied.get(module) || 0)) return;
    listener.running.add(module);
    void Promise.resolve().then(() => listener.apply(module, revision)).then(success => {
      if (!stopped && listener.active && success) listener.applied.set(module, revision);
    }).catch(report).finally(() => {
      listener.running.delete(module);
      // Newer state arrived while applying. Never acknowledge it with an older result.
      if ((latest.get(module) || 0) > revision) pump(listener, module);
    });
  };
  const scheduleSafety = () => {
    clearTimeout(safetyTimer);
    if (stopped || !listeners.size) return;
    const important = [...listeners].some(listener => [...listener.modules].some(module => critical.has(module)));
    const interval = important ? (options.criticalIntervalMs ?? 10_000) : (options.normalIntervalMs ?? 60_000);
    const delay = Math.max(interval, failures ? Math.min(120_000, 2_000 * 2 ** failures) : 0);
    safetyTimer = setTimeout(wake, delay);
  };
  const reconcile = async () => {
    if (stopped || !listeners.size) return;
    if (reading) { pending = true; return; }
    if (!options.online()) { scheduleSafety(); return; }
    reading = true;
    try {
      const rows = await options.read();
      if (stopped) return;
      for (const row of rows) {
        const revision = Number(row.revision);
        if (!domains.has(row.module) || !Number.isSafeInteger(revision) || revision < 1) continue;
        const module = row.module as HouseMixDomain;
        latest.set(module, Math.max(latest.get(module) || 0, revision));
      }
      failures = 0;
      for (const listener of listeners) for (const module of listener.modules) pump(listener, module);
    } catch (error) {
      failures = Math.min(6, failures + 1);
      report(error);
    } finally {
      reading = false;
      if (stopped) return;
      const again = pending;
      pending = false;
      scheduleSafety();
      if (again && !failures) wake();
    }
  };
  function wake() {
    if (stopped || !listeners.size) return;
    if (reading) { pending = true; return; }
    // Coalesce multiple triggers from one save without indefinitely postponing a busy stream.
    if (timer !== undefined) return;
    timer = setTimeout(() => { timer = undefined; void reconcile(); }, options.debounceMs ?? 100);
  }
  return {
    wake,
    watch(modules: readonly HouseMixDomain[], apply: Apply) {
      const listener: Listener = { modules: new Set(modules), applied: new Map(), running: new Set(), apply, active: true };
      if (stopped) return () => {};
      listeners.add(listener);
      wake();
      return () => {
        listener.active = false;
        listeners.delete(listener);
        if (!listeners.size) { clearTimeout(timer); timer = undefined; clearTimeout(safetyTimer); }
      };
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(safetyTimer);
      for (const listener of listeners) listener.active = false;
      listeners.clear();
    },
  };
}
