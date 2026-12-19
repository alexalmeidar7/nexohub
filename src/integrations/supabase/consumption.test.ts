import { afterEach, expect, it, vi } from "vitest";
import { consumptionSnapshot, measuredSupabaseFetch, recordLocalReuse, realtimeConsumptionLogger } from "./consumption";

afterEach(() => vi.unstubAllGlobals());

it("reports network, failed responses and reuse without retaining query or credentials", async () => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(new Response("data", { headers: { "content-length": "4" } }))
    .mockResolvedValueOnce(new Response(null, { status: 429 })));
  const input = "https://station.invalid/rest/v1/programas?user_id=private";
  await measuredSupabaseFetch(input, { headers: { authorization: "secret" } });
  await measuredSupabaseFetch(input);
  recordLocalReuse("https://station.invalid/rest/v1/programas", true);
  recordLocalReuse("https://station.invalid/rest/v1/programas", false);
  const snapshot = consumptionSnapshot();
  expect(snapshot.routes["rest/v1/programas"]).toEqual({
    requests: 2, errors: 1, bytesDeclared: 4, responsesWithoutLength: 1, cacheHits: 1, joinedRequests: 1,
  });
  expect(JSON.stringify(snapshot)).not.toMatch(/private|secret|station\.invalid/);
});

it("counts Player frames and reconnects without retaining channel names or URLs", () => {
  const log = realtimeConsumptionLogger("player");
  log("transport", "connected to wss://private.invalid");
  log("push", "private-channel");
  log("receive", "private-channel");
  log("transport", "connected to wss://private.invalid");
  const snapshot = consumptionSnapshot();
  expect(snapshot.realtime.player).toEqual({ sent: 1, received: 1, connections: 2, reconnects: 1 });
  expect(JSON.stringify(snapshot)).not.toContain("private");
});

it("identifies RPC procedures without collecting input or credentials", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
  await measuredSupabaseFetch("https://station.invalid/rest/v1/rpc/get_player_poll_results", {
    method: "POST", body: '{"poll_id":"private"}',
  });
  const snapshot = consumptionSnapshot();
  expect(snapshot.routes["rest/v1/rpc/get_player_poll_results"].requests).toBe(1);
  expect(JSON.stringify(snapshot)).not.toContain("private");
});
