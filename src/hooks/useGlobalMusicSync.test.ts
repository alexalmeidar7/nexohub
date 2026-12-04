import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readMusicData, readMusicStart } from "@/lib/musicStorageKeys";
import { useGlobalMusicSync } from "./useGlobalMusicSync";

const mocks = vi.hoisted(() => {
  const callbacks: Record<string, (event: any) => void> = {};
  const channel = {
    on: vi.fn((type: string, _filter: unknown, callback: (event: any) => void) => {
      callbacks[type] = callback;
      return channel;
    }),
    subscribe: vi.fn((callback: (status: string) => void) => {
      callback("SUBSCRIBED");
      return channel;
    }),
    send: vi.fn(async () => "ok"),
  };
  const db = {
    channel: vi.fn(() => channel),
    removeChannel: vi.fn(),
    from: vi.fn(),
    functions: { invoke: vi.fn() },
  };
  return {
    db, channel, callbacks, merge: vi.fn(async () => {}),
    journal: vi.fn(), replay: vi.fn(async () => {}),
    rules: [] as { id: string; termo: string; capa_url: string; artista_url: null; background_url: null }[],
  };
});

const station = "683e55d3-78ce-46ab-a406-14deafe60b21";
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: station } }) }));
vi.mock("@/hooks/usePlayerAuth", () => ({ usePlayerAuth: () => ({ user: { id: station } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mocks.db }));
vi.mock("@/integrations/supabase/playerClient", () => ({ playerSupabase: mocks.db }));
vi.mock("@/lib/clientAuthAccounts", () => ({ findClientAccountById: vi.fn(), findClientAccountByEmail: vi.fn() }));
vi.mock("@/lib/userSettings", () => ({ mergeUserDashboardItems: mocks.merge }));
vi.mock("@/lib/musicOfflineJournal", () => ({ recordOfflinePlay: mocks.journal, flushOfflinePlays: mocks.replay }));
vi.mock("@/lib/musicCoverResolver", () => ({ fetchTrackCover: vi.fn(async () => "cover"), getTrackCoverSync: vi.fn() }));
vi.mock("@/lib/artistImageCache", () => ({ fetchArtistImageCached: vi.fn(async () => "artist") }));

const start = Date.UTC(2026, 11, 4, 12);
const broadcast = (titulo: string, startTime: number) => mocks.callbacks.broadcast({
  payload: { titulo, artista: "Artist", startTime, duracao: 123, source: "pasta" },
});

describe("global music sync integration", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // resetAllMocks keeps the original implementations of vi.fn(callback).
    vi.useFakeTimers();
    vi.setSystemTime(start);
    localStorage.clear();
    mocks.rules.length = 0;
    mocks.db.functions.invoke.mockResolvedValue({ data: null, error: null });
    mocks.db.from.mockImplementation((table: string) => ({
      select: () => ({
        eq: () => table === "user_settings"
          ? { maybeSingle: async () => ({ data: { music_source_mode: "pasta" }, error: null }) }
          : Promise.resolve({ data: mocks.rules, error: null }),
      }),
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("applies broadcast immediately, ignores a stale poll and backs off without overlapping requests", async () => {
    let resolve!: (value: unknown) => void;
    mocks.db.functions.invoke.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const hook = renderHook(() => useGlobalMusicSync(undefined, true, true));
    expect(mocks.db.channel).toHaveBeenCalledWith(`music-live-sync:${station}`);
    broadcast("Live", start);
    expect(readMusicData(station)?.titulo).toBe("Live");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.db.functions.invoke).toHaveBeenCalledTimes(1);
    resolve({ data: { musica: "Stale", syncTrackStartTime: start - 1 }, error: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(readMusicStart(station)).toBe(start);

    mocks.db.functions.invoke.mockResolvedValue({ error: new Error("offline") });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(mocks.db.functions.invoke).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(mocks.db.functions.invoke).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.db.functions.invoke).toHaveBeenCalledTimes(3);
    expect(mocks.merge).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("reads a native station file offline, then publishes and enriches it once on reconnect", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const read = vi.fn()
      .mockResolvedValueOnce({ changed: true, content: "<xml><title>Local</title><artist>Artist</artist></xml>", lastModified: start })
      .mockResolvedValue({ changed: false, lastModified: start });
    vi.stubGlobal("houseMixDesktop", {
      isDesktop: true, getLocalMusicSource: async () => ({ configured: true }), readLocalMusicSource: read,
    });
    const hook = renderHook(() => useGlobalMusicSync());
    await vi.advanceTimersByTimeAsync(0);
    expect(readMusicData(station)?.titulo).toBe("Local");
    expect(mocks.journal).toHaveBeenCalledTimes(1);
    expect(mocks.db.from).not.toHaveBeenCalled();
    expect(mocks.merge).not.toHaveBeenCalled();

    online.mockReturnValue(true);
    mocks.db.functions.invoke.mockResolvedValue({ data: { curiosidade: "Curiosity" }, error: null });
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.replay).toHaveBeenCalledTimes(1);
    expect(mocks.merge).toHaveBeenNthCalledWith(1, station, expect.objectContaining({ music_current_curiosity: "" }));
    expect(mocks.merge).toHaveBeenNthCalledWith(2, station, expect.objectContaining({ music_current_curiosity: "Curiosity" }));
    await vi.advanceTimersByTimeAsync(179_999);
    expect(mocks.db.from).toHaveBeenCalledTimes(2);
    expect(mocks.db.functions.invoke).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("accepts a blocked broadcast without exposing its metadata or starting cloud requests", async () => {
    mocks.rules.push({ id: "rule", termo: "Blocked", capa_url: "mask", artista_url: null, background_url: null });
    const hook = renderHook(() => useGlobalMusicSync());
    await vi.advanceTimersByTimeAsync(0);
    broadcast("Blocked song", start);
    expect(readMusicData(station)).toMatchObject({ titulo: "", artista: "", duracao: 0, capa: "mask" });
    expect(mocks.merge).not.toHaveBeenCalled();
    expect(mocks.db.functions.invoke).not.toHaveBeenCalled();
    hook.unmount();
  });
});
