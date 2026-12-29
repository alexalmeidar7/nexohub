import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { applySchemaUpgrades } from "../schema-upgrades.mjs";
import { countSource, createAudience, programAt, readCount, stationSources } from "../audience.mjs";
const ice = (...list) => JSON.stringify({ icestats: { source: list.length === 1 ? list[0] : list } });
test("reads only the number the server says", () => {
  assert.equal(readCount(ice({ listenurl: "http://x:1/stream", listeners: 134, listener_peak: 900 }), "audio", { mount: "/stream" }), 134);
  assert.equal(readCount(ice({ listenurl: "http://x/a", listeners: 5 }, { listenurl: "http://x/stream", listeners: 9 }), "audio", { mount: "/stream" }), 9);
  assert.equal(readCount(ice({ listenurl: "http://x/a", listeners: 5 }, { listenurl: "http://x/b", listeners: 9 }), "audio", { mount: "/c" }), null);
  assert.equal(readCount('{"currentlisteners":12,"peaklisteners":40,"maxlisteners":500}', "audio"), 12);
  assert.equal(readCount("<html><body>17,1,40,500,15,128,Musica</body></html>", "audio"), 17); assert.equal(readCount("17,0,40,500,15,128,", "audio"), null);
  assert.equal(readCount("<SHOUTCASTSERVER><CURRENTLISTENERS>31</CURRENTLISTENERS><PEAKLISTENERS>80</PEAKLISTENERS></SHOUTCASTSERVER>", "audio"), 31);
  assert.equal(readCount("<info><status>Ligado</status><espectadores_conectados><![CDATA[22]]></espectadores_conectados></info>", "video", { path: "info/espectadores_conectados" }), 22);
  assert.equal(readCount('{"info":{"espectadores_conectados":"7"}}', "video", { path: "info/espectadores_conectados" }), 7);
  assert.equal(readCount("#EXTM3U\n#EXT-X-VIEWERS: 8\nx.m3u8", "video"), 8); assert.equal(readCount("#EXTM3U\nx.m3u8", "video"), null);
  assert.equal(readCount("<html><title>Login</title><input name=senha></html>", "video"), null); assert.equal(readCount('{"peak":50}', "audio"), null);
});
const answers = map => async url => map[String(url)] === undefined ? new Response("", { status: 404 }) : typeof map[url] === "string" ? new Response(map[url], { headers: { "content-type": "text/html" } }) : map[url]();
test("a stream finds the statistics page of its server, and the sound itself is never read", async () => {
  const sound = () => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(9)); } }), { headers: { "content-type": "audio/mpeg" } });
  assert.equal(await countSource({ url: "https://r.com:10/stream" }, "audio", answers({ "https://r.com:10/stream": sound, "https://r.com:10/status-json.xsl": ice({ listenurl: "http://localhost:10/stream", listeners: 3 }) })), 3);
  assert.equal(await countSource({ url: "http://r.com:13551/" }, "audio", answers({ "http://r.com:13551/7.html": "<body>4,1,9,99,4,128,x</body>" })), 4);
  assert.equal(await countSource({ url: "https://r.com/x.m3u8" }, "video", answers({ "https://r.com/x.m3u8": "#EXTM3U" })), null);
  assert.equal(await countSource({ url: "file:///etc/passwd" }, "audio", answers({})), null);
});
test("one source per server; the address typed in Configurações replaces the old one", () => {
  const owner = "d17e65af-e407-466f-9b60-b55c43399513", channels = [{ type: "audio_live", active: true, url: "https://radio.saopaulo01.com.br:10895/stream" }, { type: "video_live", active: true, url: "https://v.com/a.m3u8" }, { type: "catalog", url: "https://youtube.com/x" }];
  const all = stationSources({ owner, channels }); assert.deepEqual([all.audio.length, all.video.length, all.playlists.length], [1, 1, 1]);
  assert.equal(stationSources({ owner, channels, profile: { video_stream_api_url: "https://novo.com/api/1" } }).video[0].url, "https://novo.com/api/1");
  assert.deepEqual(stationSources({ owner: "x", channels: [] }).audio, []);
});
test("programme on air", () => {
  const at = text => new Date(text + "-03:00"), all = [{ nome: "Primeira Hora", estudio: "FM", dias_semana: ["Terça"], horario_inicio: "07:00:00", horario_fim: "07:59:59", ativo: true }, { nome: "Podcast", estudio: "Studio", dias_semana: ["Terça"], horario_inicio: "07:00", horario_fim: "08:00", ativo: true }, { nome: "Madrugada", estudio: "FM", dias_semana: ["Segunda"], horario_inicio: "23:00", horario_fim: "05:00", ativo: true }];
  assert.equal(programAt(all, at("2026-12-29T07:28:00")), "Primeira Hora"); assert.equal(programAt(all, at("2026-12-29T04:00:00")), "Madrugada"); assert.equal(programAt(all, at("2026-12-29T12:00:00")), "Programação musical");
});
const url = process.env.DATABASE_URL, local = url && new URL(url).hostname === "127.0.0.1" && new URL(url).pathname.endsWith("_test");
test("keeps one sample each quarter of hour", { skip: !local }, async t => {
  const db = postgres(url, { onnotice: () => {} }); t.after(() => db.end()); await applySchemaUpgrades(db);
  const tenant = randomUUID(); await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenant},${"a-" + tenant.slice(0, 6)},'Rádio')`;
  await db`INSERT INTO housemix_station_imports(tenant_id,source_station_id,source_owner_id,source_digest) VALUES(${tenant},${randomUUID()},${randomUUID()},repeat('c',64))`;
  await db`INSERT INTO housemix_commercial_records(tenant_id,domain,id,version,data) VALUES(${tenant},'channels',${randomUUID()},1,${db.json({ type: "audio_live", active: true, url: "https://r.com/stream" })})`;
  let clock = Date.parse("2026-12-29T10:03:00Z"), people = 10;
  const audience = createAudience(db, { now: () => clock, request: async u => String(u).endsWith("status-json.xsl") ? new Response(ice({ listenurl: "http://r.com/stream", listeners: people }), { headers: { "content-type": "application/json" } }) : new Response("", { status: 404 }) });
  assert.equal((await audience.collect(tenant)).audio, 10); clock += 300_000; people = 20; assert.equal(await audience.collect(tenant), null);
  clock += 600_000; assert.equal((await audience.collect(tenant)).audio, 20);
  const live = await audience.live(tenant); assert.deepEqual([live.audio, live.video, live.sources.audio.answered, live.sources.video.found], [20, null, 1, 0]);
  assert.equal((await db`SELECT count(*)::int n FROM housemix_audience_samples WHERE tenant_id=${tenant}`)[0].n, 2);
});
