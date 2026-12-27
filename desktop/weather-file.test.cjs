"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { startWeatherFile, localizeWeatherIcons } = require("./weather-file.cjs");
const { validReplicaXml } = require("./xml-replica-policy.cjs");
const { localModeRequestAllowed: ok } = require("./local-mode-media.cjs");
const daily = { time: ["2026-12-27", "2026-12-28"], temperature_2m_max: [30, 31], temperature_2m_min: [20, 21], precipitation_probability_max: [10, 80], weather_code: [2, 63], relative_humidity_2m_max: [80, 90] };
const answer = { current: { temperature_2m: 27.4, relative_humidity_2m: 60, weather_code: 2, is_day: 0 }, daily };
const wait = ms => new Promise(done => setTimeout(done, ms));
test("tempo.xml: the chosen city, again when it changes, and the last file stays without internet", async () => {
  const files = []; let city = "Goiânia & Cia", online = true;
  const job = startWeatherFile({ settings: async () => ({ weather_city: city, weather_lat: -16, weather_lon: -49 }), active: () => true, checkMs: 5, retryMs: 5,
    persist: async xml => { files.push(xml); }, fetch: async () => { if (!online) throw Error("offline"); return { ok: true, json: async () => answer }; } });
  await wait(30);
  assert.equal(files.length, 1);
  assert.match(files[0], /<cidade>Goiânia &amp; Cia<\/cidade>[\s\S]*<temperatura>27ºC/);
  assert.ok(validReplicaXml("tempo.xml", files[0]));
  online = false; city = "Inhumas"; await wait(30); assert.equal(files.length, 1);
  online = true; await wait(40); job.stop(); assert.equal(files.length, 2); assert.match(files[1], /Inhumas/);
  const saved = []; const xml = await localizeWeatherIcons(files[1], async (name, bytes) => { saved.push(name); assert.equal(bytes.readUInt32BE(0), 0x89504e47); return "file:///x/" + name + ".png"; });
  assert.deepEqual(saved.sort(), ["partly-cloudy-night", "rain"]);
  assert.ok(!xml.includes("/v1/weather-icon/"));
});
test("local mode reaches only the public services of the screens", () => {
  for (const url of ["https://api.open-meteo.com/v1/forecast?x=1", "https://servicodados.ibge.gov.br/api/v1", "https://api.github.com/repos/alexalmeidar7/nexohub/releases/latest",
    "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.js"]) assert.equal(ok(url), true, url);
  for (const url of ["https://x.supabase.co/rest/v1/a", "https://api.github.com/user", "https://cdn.jsdelivr.net/npm/other", "http://api.open-meteo.com/"]) assert.equal(ok(url), false, url);
});
