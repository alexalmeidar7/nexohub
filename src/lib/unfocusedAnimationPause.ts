/**
 * House Mix Desktop shares the computer (and its GPU) with vMix. Infinite
 * decorative loops (pulse, ping, glow, shimmer) make Chromium composite a new
 * frame 60 times a second even when nothing changes. While the window is not
 * focused - the operator is working in vMix - those loops rest; they resume the
 * moment the window is focused again. Blinks and on-air indicators, marquees,
 * tickers and spinners are never touched: they carry information.
 */
const DECORATIVE = /pulse|ping|glow|shimmer|breathe/i;
const INFORMATIVE = /blink|on-?air|vmix|marquee|ticker|spin|scroll|pan|progress/i;
const SWEEP_MS = 5_000;

type AnimationLike = Pick<Animation, "playState" | "pause" | "play"> & {
  animationName?: string;
  effect: { getComputedTiming(): { iterations?: number | null } } | null;
};
type DocumentLike = { getAnimations(): AnimationLike[]; hasFocus(): boolean };
type WindowLike = Pick<Window, "addEventListener" | "removeEventListener" | "setTimeout" | "setInterval" | "clearInterval">;

export function isDecorativeLoop(animation: AnimationLike) {
  const name = animation.animationName || "";
  if (!name || !DECORATIVE.test(name) || INFORMATIVE.test(name)) return false;
  return animation.effect?.getComputedTiming().iterations === Infinity;
}

export function installUnfocusedAnimationPause(win: WindowLike = window, doc: DocumentLike = document as unknown as DocumentLike) {
  const paused = new Set<AnimationLike>();
  let sweepTimer: number | undefined;
  const sweep = () => {
    if (doc.hasFocus()) return;
    for (const animation of doc.getAnimations()) {
      if (animation.playState === "running" && isDecorativeLoop(animation)) {
        animation.pause();
        paused.add(animation);
      }
    }
  };
  const resume = () => {
    if (sweepTimer !== undefined) win.clearInterval(sweepTimer);
    sweepTimer = undefined;
    for (const animation of paused) {
      try { if (animation.playState === "paused") animation.play(); } catch { /* element removed */ }
    }
    paused.clear();
  };
  const onBlur = () => {
    // Focus moving into an embedded frame still leaves the document focused.
    win.setTimeout(() => {
      if (doc.hasFocus()) return;
      sweep();
      // Loops mounted while unfocused (a new badge, a new screen) rest as well.
      if (sweepTimer === undefined) sweepTimer = win.setInterval(sweep, SWEEP_MS);
    }, 0);
  };
  win.addEventListener("blur", onBlur);
  win.addEventListener("focus", resume);
  if (!doc.hasFocus()) onBlur();
  return () => {
    win.removeEventListener("blur", onBlur);
    win.removeEventListener("focus", resume);
    resume();
  };
}
