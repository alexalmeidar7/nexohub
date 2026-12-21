"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createTickerFeed, rssTitles, rssUrl } = require("./ticker-feed.cjs");

const reply = (body, status = 200) => new Response(body, { status });

test("rss titles come from items and entries, decoded and deduplicated", () => {
  const xml = `<rss><channel><title>Canal</title>
    <item><title><![CDATA[Prefeitura <b>anuncia</b> obra]]></title></item>
    <item><title>Chuva &amp; frio &#233; previsto</title></item>
    <item><title>Chuva &amp; frio &#233; previsto</title></item>
  </channel></rss><feed><entry><title type="html">Atom &lt;ok&gt;</title></entry></feed>`;
  assert.deepEqual(rssTitles(xml), ["Prefeitura anuncia obra", "Chuva & frio é previsto", "Atom <ok>"]);
});

test("rss url refuses loopback, link-local and non-http schemes", () => {
  assert.equal(rssUrl("https://g1.globo.com/rss/g1/"), "https://g1.globo.com/rss/g1/");
  for (const bad of ["file:///c:/x", "http://127.0.0.1/rss", "http://localhost:8080/", "http://169.254.169.254/latest",
    "http://[::1]/", "https://user:pass@example.com/", "javascript:alert(1)", 42]) assert.equal(rssUrl(bad), null, String(bad));
});

test("quotes are cached, deduplicated in flight and keep the last value on failure", async () => {
  let clock = 0, calls = 0, fail = false;
  const fetch = async url => {
    calls++;
    assert.match(url, /awesomeapi/);
    if (fail) throw Error("offline");
    return reply(JSON.stringify({ USDBRL: { bid: "5.10", pctChange: "-0.5" }, EURBRL: { bid: "5.50", pctChange: "0.2" } }));
  };
  const feed = createTickerFeed({ fetch, now: () => clock });
  const [a, b] = await Promise.all([feed.quotes(), feed.quotes()]);
  assert.equal(calls, 1, "one request for simultaneous readers");
  assert.deepEqual(a.usd, { bid: 5.1, pctChange: -0.5 });
  assert.equal(b.ok, true);
  clock = 30_000;
  await feed.quotes();
  assert.equal(calls, 1, "fresh value served from cache");
  clock = 61_000; fail = true;
  const offline = await feed.quotes();
  assert.equal(calls, 2);
  assert.equal(offline.stale, true);
  assert.deepEqual(offline.eur, { bid: 5.5, pctChange: 0.2 }, "last good value kept");
  clock = 120_000;
  await feed.quotes();
  assert.equal(calls, 2, "backs off after a failure instead of retrying every call");
});

test("rss rejects oversized bodies and reports a feed without titles", async () => {
  const big = createTickerFeed({ fetch: async () => reply("x".repeat(1_000_001)) });
  const tooLarge = await big.rss("https://example.com/rss");
  assert.equal(tooLarge.ok, false);
  assert.match(tooLarge.error, /too_large/);
  const empty = createTickerFeed({ fetch: async () => reply("<rss><channel></channel></rss>") });
  assert.equal((await empty.rss("https://example.com/rss")).ok, false);
  const invalid = await empty.rss("http://127.0.0.1/");
  assert.equal(invalid.error, "invalid_rss_url");
});

test("weather validates the location and keeps only the fields the ticker shows", async () => {
  const urls = [];
  const feed = createTickerFeed({ fetch: async url => {
    urls.push(url);
    return reply(JSON.stringify({ current: { temperature_2m: 24.4, weather_code: 2, humidity: 80 },
      daily: { temperature_2m_min: [18, 17], temperature_2m_max: [29, 30], weather_code: [2, 61] } }));
  } });
  const result = await feed.weather({ lat: -23.55, lon: -46.63 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.current, { temperature_2m: 24.4, weather_code: 2 });
  assert.deepEqual(result.daily.weather_code, [2, 61]);
  assert.match(urls[0], /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=-23\.5500&longitude=-46\.6300&/);
  await feed.weather({ lat: -23.55, lon: -46.63 });
  assert.equal(urls.length, 1, "cached per location");
  for (const bad of [null, { lat: 91, lon: 0 }, { lat: 0, lon: 0 }, { lat: "x", lon: 1 }]) {
    assert.equal((await feed.weather(bad)).error, "invalid_weather_location");
  }
  assert.equal(urls.length, 1);
});
