import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import postgres from "postgres";
import { applySchemaUpgrades } from "../schema-upgrades.mjs";
import { commercialPatch, commercialDomain } from "../commercial-data.mjs";
import { startTvPublic, programOnAir, stationClock } from "../tv-public.mjs";
import { seedKnownChannels } from "../tv-channel-seed.mjs";

test("the program on air follows the station's clock, weekday, date and midnight", () => {
  const clock = stationClock(Date.parse("2026-12-26T21:30:15-03:00"));
  assert.deepEqual(clock, { day: "Sábado", date: "2026-12-26", time: "21:30", second: "15" });
  const row = (id, from, to, extra = {}) => ({ id, horario_inicio: from, horario_fim: to, dias_semana: ["Sábado"], ...extra });
  assert.equal(programOnAir([row("a", "20:00", "21:30"), row("b", "21:30", "22:00:00")], clock).id, "b");
  assert.equal(programOnAir([row("n", "21:00", "02:00")], clock).id, "n");
  assert.equal(programOnAir([row("d", "21:00", "22:00", { dias_semana: ["Domingo"] })], clock), null);
  assert.equal(programOnAir([row("v", "21:00", "22:00", { variavel: true, data_variavel: "2026-12-25" })], clock), null);
});
test("a channel needs a real address and only known fields", () => {
  assert.equal(commercialDomain("channels"), true);
  assert.ok(commercialPatch("channels", { name: "Áudio", url: "https://radio.example/stream", type: "audio_live", active: true, sort_order: 0, cover_url: null }));
  assert.equal(commercialPatch("channels", { url: "javascript:alert(1)" }), null);
  assert.equal(commercialPatch("channels", { url: "" }), null);
  assert.equal(commercialPatch("channels", { user_id: "x" }), null);
  assert.equal(commercialPatch("channels", {}), null);
});

const url = process.env.DATABASE_URL;
test("the TV reads only public data of its own station", { skip: !url && "DATABASE_URL not set" }, async () => {
  const parsed = new URL(url);
  assert.ok(["localhost", "127.0.0.1"].includes(parsed.hostname) && /test/.test(parsed.pathname), "disposable database only");
  const db = postgres(url, { max: 4, onnotice() {} });
  let tv;
  try {
    await applySchemaUpgrades(db);
    // The service serves the single active station of the computer.
    await db`UPDATE tenants SET status='suspended' WHERE status='active'`;
    const tenant = randomUUID(), owner = randomUUID(), device = randomUUID(), now = Date.parse("2026-12-26T21:30:00-03:00");
    await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenant},${"tv-" + tenant.slice(0, 8)},'Rádio Teste FM 99.1')`;
    await db`INSERT INTO housemix_station_imports(tenant_id,source_station_id,source_owner_id,source_digest) VALUES(${tenant},${randomUUID()},${owner},${"0".repeat(64)})`;
    await db`INSERT INTO local_devices(id,tenant_id,device_key_hash,label,device_role,status) VALUES(${device},${tenant},${randomBytes(32)},'P','primary_server','active')`;
    const file = async (bytes, mime = "image/png") => { const sha = createHash("sha256").update(bytes).digest("hex");
      await db`INSERT INTO housemix_station_media(tenant_id,sha256,mime,content) VALUES(${tenant},${sha},${mime},${bytes})`; return sha; };
    const photo = await file(Buffer.from("photo-1")), sponsor = await file(Buffer.from("sponsor-1")), hidden = await file(Buffer.from("private-1")), video = await file(Buffer.from("0123456789"), "video/mp4");
    const ref = sha => "/__housemix_program_media/" + sha, program = randomUUID(), presenter = randomUUID();
    await db`INSERT INTO housemix_local_programs(tenant_id,id,version,data) VALUES(${tenant},${program},1,${db.json({ nome: "Noite", horario_inicio: "21:00", horario_fim: "22:00",
      dias_semana: ["Sábado"], ativo: true, estudio: "Estúdio FM", selo: ref(photo), capa: "https://abc.supabase.co/x.png", apresentadores_ids: [presenter], roteiro_interno: "segredo" })})`;
    await db`INSERT INTO housemix_imported_presenters(tenant_id,id,source_record) VALUES(${tenant},${presenter},${db.json({ nome: "Bia", foto: ref(photo), whatsapp: "62999990000", ativo: true })})`;
    const record = (domain, data, inactive = false) => db`INSERT INTO housemix_commercial_records(tenant_id,domain,id,version,inactive,data) VALUES(${tenant},${domain},${randomUUID()},1,${inactive},${db.json(data)})`;
    await record("channels", { name: "Áudio", url: "https://radio.example/stream", type: "audio_live", active: true, sort_order: 1 });
    await record("channels", { name: "Vídeo", url: "https://radio.example/live.m3u8", type: "video_live", active: true, sort_order: 0 });
    await record("channels", { name: "Desligado", url: "https://radio.example/off", type: "audio_live", active: false });
    await record("station-profile", { nome: "Rádio Teste", cnpj: "00.000.000/0001-00", instagram: "@teste", timezone: "America/Sao_Paulo" });
    await record("station-settings", { weather_lat: -16.6, weather_lon: -49.2, vmix_pass: "senha-vmix" });
    await record("clients", { nome: "Patrocinador", programa_id: program, logo_url: ref(sponsor), telefone: "6233330000", ativo: true });
    await record("clients", { nome: "Cadastro", logo_url: ref(hidden), email_cobranca: "x@example.invalid", ativo: true });
    await record("campaigns", { client: "Cliente privado", active: true, start_date: "2026-12-01", end_date: "2026-12-31", program_ids: [], media: [{ placement: "preroll_video", url: ref(video), duration: 10 }] });
    await db`INSERT INTO housemix_local_music_state(tenant_id,sequence,data) VALUES(${tenant},5,${db.json({ playable: true, artista: "Ana", musica: "Som", start_ms: now - 60000, duration_seconds: 200 })})`;
    await db`INSERT INTO housemix_local_music_plays(tenant_id,start_ms,artista,musica,duration_seconds) VALUES(${tenant},${now - 60000},'Ana','Som',200)`;

    let forecasts = 0;
    tv = startTvPublic(db, { port: 0, now: () => now, request: async target => {
      if (String(target).startsWith("https://itunes.apple.com/")) return Response.json({ results: [{ artistName: "Ana", artworkUrl100: "https://is1.mzstatic.com/a/100x100bb.jpg" }] });
      if (String(target).startsWith("https://api.deezer.com/")) return Response.json({ data: [{ name: "Ana", picture_xl: "https://cdn.dzcdn.net/ana.jpg" }] });
      forecasts++; assert.match(String(target), /latitude=-16\.6&longitude=-49\.2/); return Response.json({ current: {}, daily: {} }); } });
    await once(tv.server, "listening");
    assert.equal(tv.server.address().address, "127.0.0.1");
    const origin = "http://127.0.0.1:" + tv.server.address().port, base = "/housemix-gateway/v1/stations/radiotestefm/";
    const get = async (path, options) => { const response = await fetch(origin + path, options); return { status: response.status, headers: response.headers, body: await response.text() }; };
    const json = async path => { const reply = await get(base + path); assert.equal(reply.status, 200, path + " " + reply.body); return JSON.parse(reply.body); };

    const station = await json("station");
    assert.equal(station.userId, owner); assert.equal(station.slug, "radiotestefm");
    assert.deepEqual(station.channels.map(c => [c.name, c.user_id, c.active]), [["Vídeo", owner, true], ["Áudio", owner, true]]);
    assert.equal(station.programas[0].selo, `${base}media/${photo}.png`); assert.equal(station.programas[0].capa, "");
    assert.equal(station.currentProgram.id, program); assert.equal(station.currentPresenter.nome, "Bia");
    const music = await json("music");
    assert.deepEqual([music.musica, music.epoch, music.plan, music.cursor, music.available, music.musicStartTime], ["Som", "1", "A", "5", true, now - 60000]);
    await new Promise(resolve => setTimeout(resolve, 50));
    const withArt = await json("music");
    assert.deepEqual([withArt.musicData.capa, withArt.musicDeezerArtistImg], ["https://is1.mzstatic.com/a/600x600bb.jpg", "https://cdn.dzcdn.net/ana.jpg"]);
    assert.deepEqual((await json("history")).items, [{ musica: "Som", artista: "Ana", horario: "21:29:00", dia: "2026-12-26", programa: "Noite" }]);
    const sponsors = await json("sponsors");
    assert.equal(sponsors.currentProgram.id, program);
    assert.deepEqual(sponsors.sponsorLogos.map(s => [s.nome, s.logo_url]), [["Patrocinador", `${base}media/${sponsor}.png`]]);
    assert.equal((await json("weather")).ok, true); await json("weather"); assert.equal(forecasts, 1, "one forecast for every TV");
    const campaigns = await json("campaigns");
    assert.equal(campaigns.campaigns[0].media[0].url, `${base}campaigns/media/${video}.mp4`);
    const everything = JSON.stringify([station, music, sponsors, campaigns]);
    assert.doesNotMatch(everything, /segredo|62999990000|0001-00|senha-vmix|6233330000|example\.invalid|privado|supabase/i);

    assert.equal((await get(`${base}media/${photo}.png`)).body, "photo-1");
    assert.equal((await get(`${base}media/${hidden}.png`)).status, 404, "an image no public record uses stays private");
    const part = await get(`${base}campaigns/media/${video}.mp4`, { headers: { range: "bytes=2-4" } });
    assert.deepEqual([part.status, part.body, part.headers.get("content-range")], [206, "234", "bytes 2-4/10"]);
    assert.equal((await get(`${base}campaigns/media/${video}.mp4`, { headers: { range: "bytes=50-" } })).status, 416);
    for (const path of ["/v1/programs", "/health", "/v1/operators/session", "/housemix-gateway/v1/stations/outraradio/station", base + "clients", base + "constructor", base + "../station", "/"]) assert.equal((await get(path)).status, 404, path);
    assert.equal((await get(base + "station", { method: "POST" })).status, 405);

    const stream = await fetch(origin + base + "events"), reader = stream.body.getReader();
    assert.match(stream.headers.get("content-type"), /^text\/event-stream/);
    const frame = async () => JSON.parse(new TextDecoder().decode((await reader.read()).value).replace(/^data: /, ""));
    assert.equal((await frame()).musica, "Som");
    await frame();
    await db`UPDATE housemix_local_music_state SET sequence=6,data=data||'{"musica":"Outra"}'::jsonb WHERE tenant_id=${tenant}`;
    // The clock is frozen in this test, so the half-second cache of the music never expires: only the first read is checked here.
    await reader.cancel();

    assert.equal(await seedKnownChannels(db, { [owner]: [{ id: randomUUID(), name: "X", url: "https://x.example", type: "audio_live" }] }), 0, "never over existing channels");
    await db`DELETE FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='channels'`;
    const seed = { [owner]: [{ id: randomUUID(), name: "X", url: "https://x.example", type: "audio_live" }] };
    assert.equal(await seedKnownChannels(db, seed), 1);
    await db`UPDATE housemix_commercial_records SET inactive=true WHERE tenant_id=${tenant} AND domain='channels'`;
    assert.equal(await seedKnownChannels(db, seed), 0, "a removed channel does not come back");
  } finally { await tv?.stop(); await db.end(); }
});
test("a taken port does not stop the House Mix", async () => {
  const first = startTvPublic(null, { port: 0 }); await once(first.server, "listening");
  const failure = await new Promise(resolve => { const second = startTvPublic(null, { port: first.server.address().port, onError: resolve }); void second; });
  assert.equal(failure.code, "EADDRINUSE"); await first.stop();
});
