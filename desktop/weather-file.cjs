"use strict";
// tempo.xml without the cloud: the city chosen in Cidade Tempo (station's database), the forecast straight from
// Open-Meteo and the same file the online House Mix wrote. Every computer writes its own copy for its own vMix.
const icons = require("./weather-icons.cjs");

const LABELS = { 0: "Céu limpo", 1: "Parcialmente limpo", 2: "Parcialmente nublado", 3: "Nublado", 45: "Neblina", 48: "Neblina",
  51: "Garoa leve", 53: "Garoa", 55: "Garoa forte", 61: "Chuva leve", 63: "Chuva moderada", 65: "Chuva forte",
  71: "Neve leve", 73: "Neve", 75: "Neve forte", 80: "Pancadas leves", 81: "Pancadas", 82: "Pancadas fortes",
  95: "Tempestade", 96: "Tempestade com granizo", 99: "Tempestade severa" };
const codes = Object.keys(LABELS).map(Number);
const closest = code => codes.reduce((a, b) => Math.abs(b - code) < Math.abs(a - code) ? b : a);
const label = code => LABELS[closest(Number(code) || 0)];
function iconName(code, night = false) {
  const c = closest(Number(code) || 0);
  if (c === 0) return night ? "clear-night" : "clear-day";
  if (c <= 2) return night ? "partly-cloudy-night" : "partly-cloudy-day";
  if (c === 3) return "cloudy";
  if (c <= 48) return "fog";
  if (c <= 55) return "drizzle";
  if (c <= 65) return "rain";
  if (c <= 75) return "snow";
  if (c <= 82) return "rain";
  return "thunderstorms-rain";
}
// Kept as a reference in the database; each computer changes it to the file on its own disk.
const iconReference = name => `/v1/weather-icon/${name}.png`;
const iconTag = /(>)\/v1\/weather-icon\/([a-z-]+)\.png(?=<)/g;
const escape = value => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;")
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const round = value => Math.round(Number(value) || 0);

function weatherXml(city, data) {
  const now = data?.current, daily = data?.daily;
  if (!Number.isFinite(now?.temperature_2m) || !Array.isArray(daily?.time) || !daily.time.length) throw Error("weather_unavailable");
  const day = i => {
    const code = i ? daily.weather_code?.[i] : now.weather_code;
    const min = daily.temperature_2m_min?.[i], max = daily.temperature_2m_max?.[i];
    return `  <${i ? "dia" : "atual"} date="${i ? escape(daily.time[i]) : "Agora"}">\n` +
      `    <cidade>${escape(city)}</cidade>\n` +
      `    <temperatura>${i ? Math.round(((Number(max) || 0) + (Number(min) || 0)) / 2) : round(now.temperature_2m)}ºC</temperatura>\n` +
      `    <descricao>${escape(label(code))}</descricao>\n` +
      `    <icone_url>${iconReference(iconName(code, !i && now.is_day === 0))}</icone_url>\n` +
      `    <minima>${round(min)}ºC</minima>\n    <maxima>${round(max)}ºC</maxima>\n` +
      `    <humidade>${round(i ? daily.relative_humidity_2m_max?.[i] : now.relative_humidity_2m)}%</humidade>\n` +
      `    <precipitacao>${round(daily.precipitation_probability_max?.[i])}%</precipitacao>\n` +
      `  </${i ? "dia" : "atual"}>`;
  };
  const tomorrow = daily.time.length > 1 ? `  <amanha date="${escape(daily.time[1])}">\n` +
    `    <temperatura_minima>${round(daily.temperature_2m_min?.[1])}ºC</temperatura_minima>\n` +
    `    <temperatura_maxima>${round(daily.temperature_2m_max?.[1])}ºC</temperatura_maxima>\n` +
    `    <url_imagem_icone>${iconReference(iconName(daily.weather_code?.[1]))}</url_imagem_icone>\n` +
    `    <descricao_tempo>${escape(label(daily.weather_code?.[1]))}</descricao_tempo>\n  </amanha>\n` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<previsao>\n  <cidade>${escape(city)}</cidade>\n${day(0)}\n${tomorrow}` +
    `${daily.time.slice(1).map((_, i) => day(i + 1)).join("\n")}\n</previsao>`;
}

async function download(url, fetchImpl) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(10_000), headers: { accept: "application/json" } });
  if (!response.ok) throw Error(`weather_http_${response.status}`);
  return response.json();
}

/**
 * settings(): {weather_city, weather_lat, weather_lon} of the station; persist(xml): writes tempo.xml here;
 * publish(xml): keeps it in the database for geral.xml (principal only). Without internet the last file stays.
 */
function startWeatherFile({ settings, persist, publish = async () => {}, active, onError = () => {}, fetch: fetchImpl = globalThis.fetch,
  everyMs = 10 * 60_000, checkMs = 60_000, retryMs = 2 * 60_000, now = Date.now }) {
  let stopped = false, timer, running = false, again = false, city = null, due = 0;
  const live = () => !stopped && active();
  async function run() {
    if (!live()) return;
    if (running) { again = true; return; }
    running = true;
    clearTimeout(timer);
    try {
      const chosen = await settings();
      const name = String(chosen?.weather_city ?? "").trim();
      const key = JSON.stringify([name, chosen?.weather_lat ?? null, chosen?.weather_lon ?? null]);
      if (live() && name && (key !== city || now() >= due)) {
        due = now() + retryMs;
        let lat = chosen.weather_lat, lon = chosen.weather_lon;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          const found = (await download("https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&format=json&name=" +
            encodeURIComponent(name.split(/[,/]/)[0].trim()), fetchImpl))?.results?.[0];
          if (!found) throw Error("weather_city_not_found");
          lat = found.latitude; lon = found.longitude;
        }
        const xml = weatherXml(name, await download(`https://api.open-meteo.com/v1/forecast?latitude=${Number(lat)}&longitude=${Number(lon)}` +
          "&current=temperature_2m,relative_humidity_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min," +
          "precipitation_probability_max,weather_code,relative_humidity_2m_max&timezone=auto&forecast_days=6", fetchImpl));
        if (live()) {
          await persist(xml);
          city = key;
          due = now() + everyMs;
          await publish(xml);
        }
      }
    } catch (error) { try { onError(error); } catch { /* keep trying */ } }
    running = false;
    if (!live()) return;
    if (again) { again = false; void run(); } else timer = setTimeout(run, checkMs);
  }
  void run();
  return { stop() { stopped = true; clearTimeout(timer); }, refresh() { void run(); }, rewrite() { due = 0; void run(); } };
}

/** Changes the icon references of an XML to files on this computer, writing the PNG files the first time. */
async function localizeWeatherIcons(xml, save) {
  const names = [...new Set([...xml.matchAll(iconTag)].map(match => match[2]))].filter(name => Object.hasOwn(icons, name));
  const urls = new Map();
  for (const name of names) urls.set(name, await save(name, Buffer.from(icons[name], "base64")));
  return xml.replace(iconTag, (_match, open, name) => open + (urls.get(name) ?? ""));
}

module.exports = { weatherXml, startWeatherFile, localizeWeatherIcons, iconName };
