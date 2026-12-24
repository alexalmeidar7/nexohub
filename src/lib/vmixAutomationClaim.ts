// Local House Mix: the desktop allows each automatic vMix firing once, and only on the screen that runs
// vMix at that moment (the vMix Control window when open, otherwise the main screen). Online, and in the
// browser, every call is allowed, as before.
export async function claimVmixAutomation(key: string): Promise<boolean> {
  const claim = window.houseMixDesktop?.vmixClaim;
  if (!claim) return true;
  try { return await claim(key); } catch { return false; }
}
export function releaseVmixAutomation(key: string): void {
  void window.houseMixDesktop?.vmixClaim?.(key, true).catch(() => {});
}
export function setVmixExecutorReady(ready: boolean): void {
  void window.houseMixDesktop?.vmixExecutorReady?.(ready).catch(() => {});
}
