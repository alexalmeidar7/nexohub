// Run with deno test --allow-env supabase/functions/public-player-data/now_playing_sync_test.ts.
// The network is mocked; the test needs no Supabase credentials.
let handleRequest: ((request: Request) => Promise<Response>) | undefined;
const originalServe = Deno.serve;
try {
  Deno.serve = ((handler: typeof handleRequest) => {
    handleRequest = handler;
  }) as typeof Deno.serve;
  await import("./index.ts");
} finally {
  Deno.serve = originalServe;
}

async function nowPlaying(dashboardItems: Record<string, unknown>) {
  const url = "https://nexo-test.invalid";
  const previousEnv = new Map([
    ["SUPABASE_URL", Deno.env.get("SUPABASE_URL")],
    ["SUPABASE_SERVICE_ROLE_KEY", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")],
  ]);
  const originalFetch = globalThis.fetch;
  let reads = 0;
  try {
    Deno.env.set("SUPABASE_URL", url);
    Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-only");
    globalThis.fetch = (input) => {
      const requestUrl = new URL(
        input instanceof Request ? input.url : String(input),
      );
      if (
        requestUrl.origin !== url ||
        requestUrl.pathname !== "/rest/v1/user_settings"
      ) {
        throw new Error("Unexpected network access");
      }
      reads++;
      return Promise.resolve(
        Response.json([{ dashboard_items: dashboardItems }]),
      );
    };
    if (!handleRequest) throw new Error("Missing public-player-data handler");
    const response = await handleRequest(
      new Request(
        url + "/?slug=12345678-1234-1234-1234-123456789012&section=now_playing",
      ),
    );
    if (!response.ok) {
      throw new Error(`Unexpected now_playing status ${response.status}`);
    }
    return { reads, data: await response.json() };
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of previousEnv) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

Deno.test("now_playing includes clock and artwork in its existing settings read", async () => {
  const { reads, data } = await nowPlaying({
    music_current_title: "Faixa",
    music_current_artist: "Artista",
    music_current_cover: "https://nexo-test.invalid/capa",
    music_deezer_artist_img: "https://nexo-test.invalid/artista",
    music_start_time: 1700000000000,
  });
  if (
    reads !== 1 || data.musicData.titulo !== "Faixa" ||
    data.syncTrackStartTime !== data.musicStartTime ||
    data.musicDeezerArtistImg !== "https://nexo-test.invalid/artista" ||
    !(data.serverSentAt >= data.serverReceivedAt && data.serverReceivedAt > 0)
  ) {
    throw new Error(
      "Unexpected settings read count or now_playing sync payload",
    );
  }
});

Deno.test("a stale timestamp stays out of the sync contract when its track is absent", async () => {
  const { data } = await nowPlaying({
    music_current_title: "Sem título",
    music_deezer_artist_img: "https://nexo-test.invalid/old-artist",
    music_start_time: 1700000000000,
  });
  if (
    data.musicStartTime !== 1700000000000 || data.syncTrackStartTime !== null ||
    data.musicDeezerArtistImg !== null || data.musicData !== null
  ) {
    throw new Error(
      "An unpaired start or artist image leaked into the sync payload",
    );
  }
});

Deno.test("break exposes automation seconds and original epoch, without stale legacy duration", async () => {
 const snapshot={music_current_title:"BREAK",music_current_artist:"BREAK",music_current_cover:"https://nexo-test.invalid/cover",music_current_duration:125,music_current_duracao:180,music_start_time:1796300000000};
 const first=await nowPlaying(snapshot);
 if(first.reads!==1||first.data.duracao!==125||first.data.musicData.duracao!==125||first.data.syncTrackStartTime!==snapshot.music_start_time)throw new Error("Invalid break timing");
 const unknown=await nowPlaying({...snapshot,music_current_duration:0});
 if(unknown.data.duracao!==0||unknown.data.musicData.duracao!==undefined)throw new Error("Stale duration");
});

Deno.test("break without cover uses the single authoritative snapshot and normalizes legacy epoch seconds", async () => {
 const snapshot={music_current_title:"BREAK",music_current_artist:"BREAK",music_current_duration:95,music_start_time:1796300000};
 const r=await nowPlaying(snapshot);
 if(r.reads!==1||r.data.duracao!==95||r.data.syncTrackStartTime!==1796300000000)throw new Error("Unexpected break snapshot");
 const bad=await nowPlaying({...snapshot,music_start_time:5});
 if(bad.data.syncTrackStartTime!==null)throw new Error("Invalid epoch accepted");
});
