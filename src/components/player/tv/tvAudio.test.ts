import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { retainTvAudio, takeTvAudio, useTvAudio } from "./tvAudio";

it.each([[0, 80], [35, 35]])("restores sound without restarting the stream at saved volume %i", (saved, expected) => {
  const media = document.createElement("audio");
  Object.defineProperty(media, "paused", { value: false });
  const play = vi.spyOn(media, "play").mockResolvedValue(undefined);
  media.muted = true;
  media.volume = 0;
  localStorage.setItem("player:lastMuted", "1");
  localStorage.setItem("player:lastVolume", String(saved));
  retainTvAudio(media, null, false, "/live");
  const hook = renderHook(useTvAudio);
  try {
    expect(hook.result.current.silent).toBe(true);
    act(() => hook.result.current.enableSound());
    expect(hook.result.current.silent).toBe(false);
    expect(media.volume).toBeCloseTo(expected * 0.008);
    act(() => { expect(takeTvAudio("/live")?.media).toBe(media); });
    expect(media.muted).toBe(false);
    expect(media.volume).toBeCloseTo(expected * 0.008);
    expect(play).not.toHaveBeenCalled();
  } finally {
    hook.unmount();
    takeTvAudio("/live");
    media.remove();
    play.mockRestore();
    localStorage.removeItem("player:lastMuted");
    localStorage.removeItem("player:lastVolume");
  }
});
