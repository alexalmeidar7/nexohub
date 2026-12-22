import { describe, expect, it, vi } from "vitest";
import { installUnfocusedAnimationPause, isDecorativeLoop } from "./unfocusedAnimationPause";

const anim = (animationName: string, iterations = Infinity) => {
  const a = {
    animationName, playState: "running" as AnimationPlayState,
    effect: { getComputedTiming: () => ({ iterations }) },
    pause: vi.fn(() => { a.playState = "paused"; }),
    play: vi.fn(() => { a.playState = "running"; }),
  };
  return a;
};

function setup(animations: ReturnType<typeof anim>[], focused = true) {
  const listeners: Record<string, () => void> = {};
  let focus = focused;
  const win = {
    addEventListener: (name: string, fn: () => void) => { listeners[name] = fn; },
    removeEventListener: vi.fn(),
    setTimeout: (fn: () => void) => { fn(); return 1; },
    setInterval: vi.fn(() => 7), clearInterval: vi.fn(),
  };
  const doc = { getAnimations: () => animations, hasFocus: () => focus };
  const stop = installUnfocusedAnimationPause(win as never, doc as never);
  return { stop, win, blur: () => { focus = false; listeners.blur(); }, focus: () => { focus = true; listeners.focus(); } };
}

describe("unfocused animation pause", () => {
  it("rests only infinite decorative loops and keeps informative ones running", () => {
    expect(isDecorativeLoop(anim("pulse") as never)).toBe(true);
    expect(isDecorativeLoop(anim("fmp-pulse") as never)).toBe(true);
    expect(isDecorativeLoop(anim("ping") as never)).toBe(true);
    expect(isDecorativeLoop(anim("pulse", 1) as never)).toBe(false);
    for (const name of ["vmix-onair-pulse", "pulseOnAir", "grade-onair-pulse", "nexo-now-blink", "nexoMarquee88", "spin", "agenda-ticker-in", "fade-in", "shimmerProgress"])
      expect(isDecorativeLoop(anim(name) as never)).toBe(false);
  });

  it("pauses on blur, resumes on focus and never touches the loops while focused", () => {
    const pulse = anim("pulse"), onAir = anim("vmix-onair-pulse"), once = anim("pulse", 1);
    const t = setup([pulse, onAir, once]);
    expect(pulse.pause).not.toHaveBeenCalled();
    t.blur();
    expect(pulse.pause).toHaveBeenCalledTimes(1);
    expect(onAir.pause).not.toHaveBeenCalled();
    expect(once.pause).not.toHaveBeenCalled();
    expect(t.win.setInterval).toHaveBeenCalledTimes(1);
    t.focus();
    expect(pulse.play).toHaveBeenCalledTimes(1);
    expect(pulse.playState).toBe("running");
    expect(t.win.clearInterval).toHaveBeenCalledWith(7);
  });

  it("starts resting when the window opens without focus and restores on uninstall", () => {
    const pulse = anim("ping");
    const t = setup([pulse], false);
    expect(pulse.pause).toHaveBeenCalledTimes(1);
    t.stop();
    expect(pulse.play).toHaveBeenCalledTimes(1);
  });
});
