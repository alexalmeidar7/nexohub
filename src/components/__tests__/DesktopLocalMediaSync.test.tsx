import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  channel: { on: vi.fn(), subscribe: vi.fn() },
  save: vi.fn().mockResolvedValue("local.xml"),
  localize: vi.fn(async (xml: string) => xml),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "station" }, loading: false }) }));
vi.mock("@/hooks/useUserSlug", () => ({ useUserSlug: () => "station-slug" }));
vi.mock("@/lib/clientAuthAccounts", () => ({ findClientAccountById: () => null }));
vi.mock("@/lib/desktopLocalXml", () => ({ localizeXmlImageUrls: mocks.localize }));
vi.mock("@/lib/desktopPromotionBanners", () => ({
  cachePromotionBanners: vi.fn().mockResolvedValue({ failed: [] }), rotateDesktopBanner: vi.fn().mockResolvedValue(undefined),
  hasRotatingPromotionBanners: vi.fn().mockReturnValue(false),
  saveDesktopXml: (...args: unknown[]) => mocks.save(...args), refreshLocalOnAirFile: vi.fn().mockResolvedValue(undefined), BANNER_DURATION_MS: 5000,
}));
vi.mock("@/lib/ownedRealtimeChannel", () => ({ createOwnedRealtimeChannel: () => mocks.channel }));
vi.mock("@/integrations/supabase/client", () => {
  const query = { select: () => query, eq: () => query, order: () => query, then: (resolve: (v: unknown) => void) => resolve({ data: [], error: null }) };
  return { supabase: { realtime: {}, from: () => query, removeChannel: vi.fn() } };
});
import DesktopLocalMediaSync from "../DesktopLocalMediaSync";
import { MUSIC_DATA_EVENT } from "@/lib/musicStorageKeys";
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe("HMD local XML synchronization", () => {
  it("updates other feeds despite one failure, and reconciles on a low-frequency safety tick", async () => {
    vi.useFakeTimers(); vi.setSystemTime(0); mocks.save.mockClear();
    vi.stubEnv("VITE_SUPABASE_URL", "https://xml-test.invalid");
    vi.stubGlobal("AbortSignal", { timeout: () => new AbortController().signal });
    mocks.channel.on.mockReturnValue(mocks.channel); mocks.channel.subscribe.mockReturnValue(mocks.channel);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    window.houseMixDesktop = { initializeLocalAssets: vi.fn().mockResolvedValue(undefined), cacheImage: vi.fn(), getCachedImageFileUrl: vi.fn().mockResolvedValue("file:///C:/logos/blank.png"), cacheImageFileUrl: vi.fn().mockResolvedValue("file:///C:/logos/blank.png"), readXml: vi.fn().mockResolvedValue(null) } as any;
    let program = "Before";
    const fetchXml = vi.fn(async (url: string) => {
      if (url.includes("serve-xml-geral")) throw new Error("Unavailable feed");
      if (url.includes("serve-xml-tempo")) return new Response(null, { status: 402 });
      if (url.includes("serve-xml-quiz")) return new Response(null, { status: 429 });
      if (url.endsWith("serve-xml-broadcast?user_id=station")) await new Promise(resolve => setTimeout(resolve, 40));
      return new Response(`<items><programa_nome>${program}</programa_nome></items>`);
    });
    vi.stubGlobal("fetch", fetchXml);
    const view = render(<DesktopLocalMediaSync />);
    await act(async () => { await vi.advanceTimersByTimeAsync(240); });
    window.dispatchEvent(new CustomEvent("broadcast:aseguir-triggered", { detail: { userId: "station" } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1_510); });
    expect(fetchXml.mock.calls.filter(([url]) => url.endsWith("serve-xml-broadcast?user_id=station"))).toHaveLength(1);
    for (const feed of ["serve-xml-tempo", "serve-xml-quiz"]) {
      expect(fetchXml.mock.calls.filter(([url]) => url.includes(feed))).toHaveLength(1);
    }
    expect(fetchXml.mock.calls.filter(([url]) => url.includes("serve-xml-geral"))).toHaveLength(3);
    expect(mocks.save.mock.calls.map(call => call[2])).toContain("broadcast.xml");
    expect(mocks.save.mock.calls.map(call => call[2])).toContain("vmix-live.xml");
    expect(fetchXml.mock.calls.some(([url]) => {
      const request = new URL(url);
      return request.pathname.endsWith("/serve-xml-vmix-live") && request.searchParams.get("hmd_assets") === "1";
    })).toBe(true);
    expect(mocks.save.mock.calls.find(call => call[2] === "logos.xml")?.[3]).toContain("file:///C:/logos/blank.png");
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("serve-xml-logos"))).toBe(false);
    fetchXml.mockClear();
    window.dispatchEvent(new CustomEvent(MUSIC_DATA_EVENT, { detail: { userId: "station", data: { titulo: "Nova faixa" } } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1_750); });
    expect(fetchXml.mock.calls.map(([url]) => new URL(url).pathname.split("/").pop()).sort()).toEqual([
      "serve-xml-broadcast", "serve-xml-broadcast", "serve-xml-geral", "serve-xml-geral", "serve-xml-geral", "serve-xml-vmix-live",
    ]);
    const readSharedXml = vi.fn(async (_id, _slug, filename) => filename === "quiz.xml" ? "<items><dados><pergunta>Local</pergunta></dados></items>" : null);
    window.houseMixDesktop!.readSharedXml = readSharedXml;
    fetchXml.mockClear();
    program = "After";
    await act(async () => { await vi.advanceTimersByTimeAsync(15 * 60 * 1000); });
    expect(readSharedXml).toHaveBeenCalledWith("station", "station-slug", "quiz.xml");
    expect(fetchXml.mock.calls.some(([url]) => url.includes("serve-xml-quiz"))).toBe(false);
    expect(mocks.save.mock.calls.some(call => call[2] === "quiz.xml" && call[3].includes("Local"))).toBe(true);
    expect(mocks.save.mock.calls.some(call => call[2] === "broadcast.xml" && call[3].includes("After"))).toBe(true);
    expect(mocks.channel.on).toHaveBeenCalledWith("postgres_changes", expect.objectContaining({ table: "programas", filter: "user_id=eq.station" }), expect.any(Function));
    const readSharedWeather = vi.fn().mockResolvedValue("<previsao><cidade>Compartilhada</cidade></previsao>");
    window.houseMixDesktop!.readSharedWeather = readSharedWeather;
    fetchXml.mockClear();
    window.dispatchEvent(new Event("online"));
    await act(async () => { await vi.advanceTimersByTimeAsync(1_750); });
    expect(readSharedWeather).toHaveBeenCalledWith("station", "station-slug");
    expect(fetchXml.mock.calls.some(([url]) => url.includes("serve-xml-tempo"))).toBe(false);
    expect(mocks.save.mock.calls.some(call => call[2] === "tempo.xml" && call[3].includes("Compartilhada"))).toBe(true);
    const count = mocks.save.mock.calls.length; view.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
    expect(mocks.save).toHaveBeenCalledTimes(count);
  });
});
