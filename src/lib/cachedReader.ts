/**
 * Single-flight reader with a short per-key cache. Concurrent reads share one
 * request. A forced read (for example after a realtime event) bypasses the
 * cache; if it arrives while a request is running, exactly one more read runs
 * afterwards so the newer change is never hidden behind an older response.
 * Failures are never cached.
 */
export function createCachedReader<T>(read: (key: string) => Promise<T>, ttlMs: number, now: () => number = Date.now) {
  const entries = new Map<string, { value?: T; at: number; inflight?: Promise<T>; rerun: boolean }>();
  return {
    get(key: string, force = false): Promise<T> {
      let entry = entries.get(key);
      if (!entry) entries.set(key, entry = { at: 0, rerun: false });
      const current = entry;
      if (!force && current.value !== undefined && now() - current.at < ttlMs) return Promise.resolve(current.value);
      if (current.inflight) {
        if (force) current.rerun = true;
        return current.inflight;
      }
      current.inflight = (async () => {
        try {
          let value: T;
          do {
            current.rerun = false;
            value = await read(key);
            current.value = value;
            current.at = now();
          } while (current.rerun);
          return value;
        } finally {
          current.inflight = undefined;
        }
      })();
      return current.inflight;
    },
    clear(key?: string) { if (key === undefined) entries.clear(); else entries.delete(key); },
  };
}
