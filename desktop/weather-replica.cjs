"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { roots, snapshotMaxAge, validReplicaXml } = require("./xml-replica-policy.cjs");

function weatherReplicaConfig(env) {
  if (!env.HOUSEMIX_WEATHER_API_URL) return null;
  const url = new URL(env.HOUSEMIX_WEATHER_API_URL);
  const loopback = url.hostname === "127.0.0.1";
  const privateIp = /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(url.hostname)
    && /^(\d{1,3}\.){3}\d{1,3}$/.test(url.hostname);
  const station = env.HOUSEMIX_WEATHER_STATION;
  const key = env.HOUSEMIX_WEATHER_DEVICE_KEY;
  if ((!loopback && !privateIp) || !(url.protocol === "https:" || (loopback && url.protocol === "http:")) ||
      url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      !/^[a-z0-9_-]{1,64}$/.test(station || "") || !/^[A-Za-z0-9_-]{32,256}$/.test(key || "")) {
    throw new Error("invalid_weather_replica_configuration");
  }
  return { origin: url.origin, station, key };
}

function createWeatherReplica({ config, directory, encryption, transport, now = Date.now }) {
  const originScope = crypto.createHash("sha256").update(JSON.stringify(config)).digest("hex");
  const file = path.join(directory, `weather-outbox-${originScope.slice(0, 32)}.enc`);
  let working = Promise.resolve();
  let stopped = false;
  let timer;
  let flushing = false;
  let queuedDuringFlush = false;
  let failures = 0;
  let rejectedCount = 0;
  const skipReadsUntil = new Map();
  const reads = new Map();

  const serialize = task => {
    const job = working.then(task);
    working = job.catch(() => {});
    return job;
  };
  async function readQueue() {
    try {
      const value = JSON.parse(encryption.decryptString(await fs.readFile(file)));
      if (value.scope !== originScope || !Array.isArray(value.items)) throw new Error("weather_outbox_scope_mismatch");
      if (value.rejected !== undefined && !Array.isArray(value.rejected)) throw new Error("weather_outbox_invalid_rejections");
      const rejected = value.rejected || [];
      rejectedCount = rejected.length;
      return { items: value.items, rejected };
    } catch (error) {
      if (error.code === "ENOENT") return { items: [], rejected: [] };
      throw error;
    }
  }
  async function persist(queue) {
    await fs.mkdir(directory, { recursive: true });
    const temp = file + "." + crypto.randomUUID() + ".tmp";
    try {
      const handle = await fs.open(temp, "wx", 0o600);
      try {
        await handle.writeFile(encryption.encryptString(JSON.stringify({ scope: originScope, ...queue })));
        await handle.sync();
      } finally { await handle.close(); }
      await fs.rename(temp, file);
    } finally { await fs.unlink(temp).catch(() => {}); }
  }
  async function request(route, body) {
    const headers = { authorization: `Bearer ${config.key}` };
    if (body) headers["content-type"] = "application/json";
    const response = await transport(config.origin + route, {
      method: body ? "POST" : "GET", headers, body: body && JSON.stringify(body),
      redirect: "error", signal: AbortSignal.timeout(body ? 4500 : 900),
    });
    if (!response.ok) {
      const data = body && (response.status === 400 || response.status === 409)
        ? await response.json().catch(() => null) : null;
      throw Object.assign(new Error(`weather_replica_http_${response.status}`), {
        permanent: (response.status === 400 && data?.error === "invalid_weather_snapshot") ||
          (response.status === 409 && data?.error === "idempotency_conflict"),
        status: response.status,
      });
    }
    return response.json();
  }
  async function flush() {
    const queue = await readQueue();
    const { items, rejected } = queue;
    for (let count = 0; !stopped && items.length && count < 8; count++) {
      const item = items[0];
      let result;
      try {
        result = await request(item.filename ? "/v1/xml-snapshot" : "/v1/weather-snapshot", item);
      } catch (error) {
        if (!error.permanent || rejected.length >= 128) throw error;
        // Preserve permanently rejected payloads atomically without blocking
        // later snapshots. Transport and authorization failures stay pending.
        rejected.push({ item, status: error.status, at: new Date(now()).toISOString() });
        items.shift();
        await persist(queue);
        rejectedCount = rejected.length;
        continue;
      }
      if (result.accepted !== true || result.idempotency_key !== items[0].idempotency_key) {
        throw new Error("weather_replica_missing_ack");
      }
      items.shift();
      await persist(queue);
    }
    return items.length;
  }
  function schedule(delay = 0) {
    if (stopped || timer) return;
    if (flushing) { queuedDuringFlush = true; return; }
    timer = setTimeout(() => {
      timer = undefined;
      flushing = true;
      queuedDuringFlush = false;
      void serialize(flush).then(remaining => {
        flushing = false;
        failures = 0;
        if (remaining || queuedDuringFlush) schedule(250);
      }).catch(() => {
        flushing = false;
        failures = Math.min(failures + 1, 6);
        schedule(1000 * 2 ** failures + crypto.randomInt(501));
      });
    }, delay);
    timer.unref();
  }
  schedule();

  return {
    publish(station, xml, filename = "tempo.xml") {
      if (stopped || station !== config.station || !validReplicaXml(filename, xml)) return Promise.resolve(false);
      return serialize(async () => {
        const queue = await readQueue();
        const { items } = queue;
        const previous = items.findLast(item => (item.filename || "tempo.xml") === filename);
        if (previous?.xml === xml && now() - Date.parse(previous.observed_at) < snapshotMaxAge(filename)) return true;
        if (items.length >= 128) throw new Error("weather_outbox_full");
        const item = { station, xml, observed_at: new Date(now()).toISOString(), idempotency_key: crypto.randomUUID() };
        if (filename !== "tempo.xml") item.filename = filename;
        if (Buffer.byteLength(JSON.stringify(item)) > 60_000) return false;
        items.push(item);
        await persist(queue);
        schedule();
        return true;
      });
    },
    async read(station, filename = "tempo.xml") {
      if (stopped || station !== config.station || !Object.hasOwn(roots, filename) ||
          now() < (skipReadsUntil.get(filename) || 0)) return null;
      const pending = reads.get(filename);
      if (pending) return pending;
      const params = new URLSearchParams({ station });
      const isWeather = filename === "tempo.xml";
      if (!isWeather) {
        params.set("filename", filename);
        params.set("wait_ms", "600");
      }
      const job = request(`/v1/${isWeather ? "weather" : "xml"}-snapshot?${params}`).then(result => {
        const age = now() - Date.parse(result.observed_at);
        return age >= -5000 && age <= snapshotMaxAge(filename) && validReplicaXml(filename, result.xml) ? result.xml : null;
      }).catch(() => {
        skipReadsUntil.set(filename, now() + 10_000);
        return null;
      }).finally(() => reads.delete(filename));
      reads.set(filename, job);
      return job;
    },
    status() { return { rejectedSnapshots: rejectedCount }; },
    stop() { stopped = true; clearTimeout(timer); },
  };
}

module.exports = { createWeatherReplica, weatherReplicaConfig };
