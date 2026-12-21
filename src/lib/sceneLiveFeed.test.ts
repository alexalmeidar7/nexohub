import { afterEach, expect, it, vi } from "vitest";
import { subscribeSceneLive } from "./sceneLiveFeed";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
afterEach(() => { vi.useRealTimers(); invoke.mockReset(); });

it("shares one loop per station and aborts it after its last consumer leaves", async () => {
  vi.useFakeTimers();
  const payload = { ok: true, musicData: { titulo: "Faixa" } };
  invoke.mockResolvedValue({ data: payload, error: null });
  const first = vi.fn();
  const second = vi.fn();
  const other = vi.fn();
  const leaveFirst = subscribeSceneLive("alpha", first);
  const leaveSecond = subscribeSceneLive("alpha", second);
  const leaveOther = subscribeSceneLive("beta", other);
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(first).toHaveBeenCalledWith(payload);
    expect(second).toHaveBeenCalledWith(payload);
    leaveFirst();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(invoke).toHaveBeenCalledTimes(4);
    const signal = invoke.mock.calls.find(([url]) => url.includes("uid=alpha"))?.[1].signal;
    leaveSecond();
    expect(signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(invoke).toHaveBeenCalledTimes(5);
    expect(first).toHaveBeenCalledTimes(1);
  } finally {
    leaveFirst();
    leaveSecond();
    leaveOther();
  }
});
