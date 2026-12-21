// Shared cadence for the public scene pages that read public-cenario-data.
// One request at a time, 10 s after the previous one finished, paused while the
// tab is hidden (refreshed at once when it becomes visible) and backing off on errors.
export const PUBLIC_CENARIO_INTERVAL_MS = 10_000;
export const PUBLIC_CENARIO_MAX_DELAY_MS = 60_000;

export function publicCenarioDelay(failures: number, random: () => number = Math.random): number {
  if (failures <= 0) return PUBLIC_CENARIO_INTERVAL_MS;
  const backoff = Math.min(PUBLIC_CENARIO_INTERVAL_MS * 2 ** failures, PUBLIC_CENARIO_MAX_DELAY_MS);
  return backoff + Math.floor(random() * 2_000);
}

/** `run` resolves true on success. Returns a function that stops the loop. */
export function startPublicCenarioPoll(run: () => Promise<boolean>, { immediate = true } = {}): () => void {
  let stopped = false;
  let running = false;
  let waitingVisible = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hidden = () => typeof document !== "undefined" && document.hidden;
  const schedule = () => {
    if (!stopped) timer = setTimeout(() => void tick(), publicCenarioDelay(failures));
  };
  const tick = async () => {
    timer = undefined;
    if (stopped || running) return;
    if (hidden()) { waitingVisible = true; return; }
    running = true;
    try {
      failures = (await run()) ? 0 : Math.min(failures + 1, 6);
    } catch {
      failures = Math.min(failures + 1, 6);
    } finally {
      running = false;
      schedule();
    }
  };
  const onVisibility = () => {
    if (stopped || hidden() || !waitingVisible) return;
    waitingVisible = false;
    void tick();
  };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
  if (immediate) void tick(); else schedule();
  return () => {
    stopped = true;
    clearTimeout(timer);
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
  };
}
