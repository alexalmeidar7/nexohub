/** One request at a time; realtime remains the immediate update path. */
export function startMusicSyncPolling(
  sync: () => Promise<void>,
  isRealtimeConnected: () => boolean,
  options: { desktop?: boolean; local?: boolean } = {},
) {
  let stopped = false;
  let running = false;
  let failures = 0;
  let refreshPending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const run = async () => {
    if (stopped || running) return;
    running = true;
    try {
      await sync();
      failures = 0;
    } catch {
      failures = Math.min(failures + 1, 5);
    } finally {
      running = false;
      if (!stopped) {
        const immediate = refreshPending && failures === 0;
        refreshPending = false;
        const delay = immediate ? 0 : failures > 0
          ? Math.min(300_000, 15_000 * 2 ** failures)
          : options.local ? 1_500
          : options.desktop
            ? (isRealtimeConnected() ? 180_000 : 90_000)
            : (isRealtimeConnected() ? 15_000 : 20_000);
        timer = setTimeout(() => { void run(); }, delay);
      }
    }
  };

  void run();
  return {
    refresh: (preserveBackoff = false) => {
      if (stopped || (preserveBackoff && failures > 0)) return;
      if (running) {
        refreshPending ||= preserveBackoff;
        return;
      }
      clearTimeout(timer);
      void run();
    },
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}