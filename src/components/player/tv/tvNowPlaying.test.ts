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


it("R09: releases BREAK on the authoritative next track even with a delayed manual clock", async () => {
  vi.useFakeTimers();
  let stream: {onmessage?: (event:{data:string})=>void; close:()=>void}|undefined;
  class TestEventSource {onmessage?: (event:{data:string})=>void;close=vi.fn();constructor(){stream=this;}}
  vi.stubGlobal("EventSource", TestEventSource);
  vi.stubGlobal("fetch",vi.fn(()=>new Promise(()=>{})));
  const slug="r09-sync-regression",owner="12345678-1234-1234-1234-123456789012";
  localStorage.setItem(`nexo-smart-sync-ms:${slug}`,"120000");
  const base={slug,userId:owner,available:true,plan:"A",epoch:"1",serverSentAt:Date.now(),musicStartTime:Date.now()};
  const emit=(cursor:string,titulo:string)=>stream!.onmessage!({data:JSON.stringify({...base,cursor,musicData:{titulo,artista:"",capa:"",duracao:180,horario:""}})});
  const {result,unmount}=renderHook(()=>useTvNowPlaying(slug,owner,true));
  try{act(()=>emit("1","BREAK"));expect(result.current?.titulo).toBe("BREAK");act(()=>emit("2","Programa ao vivo"));expect(result.current?.titulo).toBe("Programa ao vivo");}
  finally{unmount();localStorage.removeItem(`nexo-smart-sync-ms:${slug}`);await vi.advanceTimersByTimeAsync(5000);}
});
