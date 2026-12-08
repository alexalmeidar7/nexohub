/** Completion-based refresh: coalesce realtime bursts and never overlap cycles. */
export function createDesktopXmlRefresh(sync: (feeds?: readonly string[], allowReplica?: boolean) => Promise<void>, interval = 60_000, clockInterval = 60_000) {
  let running = false, pending = false, stopped = false;
  let full = false;
  let freshRequested = false;
  const selected = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let clockTimer: ReturnType<typeof setTimeout> | undefined;
  const run = async (repair = false) => {
    if (stopped) return;
    if (repair) full = true;
    if (running) { pending = true; return; }
    const feeds = full || !selected.size ? undefined : [...selected];
    const allowReplica = !freshRequested;
    full = false;
    freshRequested = false;
    selected.clear();
    running = true;
    try { await sync(feeds, allowReplica); }
    finally {
      running = false;
      if (!stopped) {
        const replay = pending;
        timer = setTimeout(() => void run(!replay), replay ? 250 : interval);
        pending = false;
      }
    }
  };
  const clock = () => {
    clockTimer = setTimeout(() => {
      if (stopped) return;
      clearTimeout(timer);
      void run(true);
      clock();
    }, clockInterval - Date.now() % clockInterval + 25);
  };
  clock();
  return {
    request(feeds?: readonly string[]) {
      if (stopped) return;
      freshRequested = true;
      if (feeds?.length) feeds.forEach(feed => selected.add(feed));
      else full = true;
      if (running) { pending = true; return; }
      clearTimeout(timer);
      timer = setTimeout(() => void run(), 250);
    },
    stop() { stopped = true; clearTimeout(timer); clearTimeout(clockTimer); },
  };
}
