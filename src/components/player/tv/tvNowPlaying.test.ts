import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useTvNowPlaying } from "./tvNowPlaying";

vi.mock("@/integrations/supabase/playerClient", () => ({ playerSupabase: {} }));
vi.mock("./tvAudio", () => ({ getTvAudioSyncClock: () => undefined }));
vi.mock("@/lib/houseMixGateway", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/houseMixGateway")>(),
  gatewayEnabled: () => true,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps the live event when a pending HTTP response arrives and avoids polling while SSE is healthy", async () => {
  vi.useFakeTimers();
  let stream: TestEventSource | undefined;
  class TestEventSource {
    onmessage?: (event: { data: string }) => void;
    close = vi.fn();
    constructor() { stream = this; }
  }
  vi.stubGlobal("EventSource", TestEventSource);
  let respond!: (value: Response) => void;
  const read = vi.fn(() => new Promise<Response>(resolve => { respond = resolve; }));
  vi.stubGlobal("fetch", read);
  const owner = "12345678-1234-1234-1234-123456789012";
  const payload = {
    slug: "test-station", userId: owner, available: true, plan: "A", epoch: "1", cursor: "1",
    serverSentAt: Date.now(), musicStartTime: Date.now(),
    musicData: { titulo: "Faixa ao vivo", artista: "Artista", capa: "", duracao: 180, horario: "" },
  };
  const { result, unmount } = renderHook(() => useTvNowPlaying(payload.slug, owner, true));
  act(() => stream!.onmessage!({ data: JSON.stringify(payload) }));
  expect(result.current?.titulo).toBe("Faixa ao vivo");
  await act(async () => respond(new Response(JSON.stringify({
    ...payload, available: false, cursor: null, musicData: null,
  }))));
  expect(result.current?.titulo).toBe("Faixa ao vivo");
  await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
  expect(read).toHaveBeenCalledTimes(1);
  unmount();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(stream!.close).toHaveBeenCalledOnce();
});
