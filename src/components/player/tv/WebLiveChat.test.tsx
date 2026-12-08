import { act, render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import WebLiveChat from "./WebLiveChat";
import { consumptionSnapshot } from "@/integrations/supabase/consumption";

const mock = vi.hoisted(() => ({ query: vi.fn(), on: vi.fn() }));
beforeEach(() => { mock.query.mockReset(); mock.on.mockReset().mockReturnThis(); });
vi.mock("@/hooks/usePlayerAuth", () => ({ usePlayerAuth: () => ({ user: null }) }));
vi.mock("@/integrations/supabase/playerClient", () => {
  const chain = {
    select: () => chain, eq: () => chain, gte: () => chain,
    order: () => chain, limit: () => chain, abortSignal: mock.query,
  };
  const channel = { on: mock.on, subscribe: () => channel };
  return { playerSupabase: { from: () => chain, channel: () => channel, removeChannel: vi.fn() } };
});

it("records changes found by the repair poll without recording messages in telemetry", async () => {
  vi.useFakeTimers();
  mock.query.mockReset().mockResolvedValueOnce({ data: [], error: null }).mockResolvedValue({
    data: [{ id: "msg", nome: "Author", message: "private-text", created_at: "2026-12-08" }], error: null,
  });
  mock.on.mockReturnThis();
  const before = consumptionSnapshot().webChatRepairs;
  const view = render(<WebLiveChat radioUserId="station" onClose={() => {}} />);
  try {
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    const after = consumptionSnapshot();
    expect(after.webChatRepairs.compared - before.compared).toBe(1);
    expect(after.webChatRepairs.changedWithoutSignal - before.changedWithoutSignal).toBe(1);
    expect(JSON.stringify(after)).not.toContain("private-text");
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});
vi.mock("@/lib/playerRadioChatScope", () => ({ radioChatChannelId: (id: string) => id }));

it("coalesces changes during a read and reloads immediately after that read", async () => {
  let resolve!: (rows: { data: []; error: null }) => void;
  const first = new Promise<{ data: []; error: null }>(finish => { resolve = finish; });
  mock.query.mockReturnValueOnce(first).mockResolvedValue({ data: [], error: null });
  mock.on.mockReturnThis();
  const view = render(<WebLiveChat radioUserId="station" onClose={() => {}} />);
  try {
    const change = mock.on.mock.calls[0][2];
    act(() => { change(); change(); change(); });
    expect(mock.query).toHaveBeenCalledTimes(1);
    await act(async () => { resolve({ data: [], error: null }); });
    expect(mock.query).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
  }
});
