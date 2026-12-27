import assert from "node:assert/strict";
import test from "node:test";
import { createSmartDistribution } from "../smart-distribution.mjs";

test("prioritizes Música, shares a journal page, and scopes presence and notifications", async () => {
  const distribution = createSmartDistribution({ maxReads: 1, cacheMs: 10_000 });
  const calls = [], notifications = [];
  const stop = distribution.subscribe("A", "programs", "P", () => notifications.push("programs"));
  distribution.subscribe("A", "music", "P", () => notifications.push("music"));
  distribution.subscribe("A", "music", "S1", () => notifications.push("music"));
  distribution.subscribe("B", "music", "P", () => notifications.push("other"));
  const read = (tenant, module, cursor) => distribution.read(tenant, module, cursor, () => {
    calls.push([tenant, module, cursor]);
    return [{ sequence: "1" }];
  });
  const programs = read("A", "programs", "0");
  const music = read("A", "music", "0");
  assert.equal(read("A", "music", "0"), music);
  await Promise.all([programs, music, read("B", "music", "0")]);
  assert.deepEqual(calls, [["A", "music", "0"], ["B", "music", "0"], ["A", "programs", "0"]]);
  distribution.publish("A", "music");
  assert.deepEqual(notifications, ["music", "music"]);
  await read("A", "music", "0");
  assert.equal(calls.length, 4);
  assert.deepEqual(distribution.presence("A"), {
    devices: 2, connections: 3, modules: { programs: { devices: 1, connections: 1 }, music: { devices: 2, connections: 2 } },
  });
  stop();
  assert.equal(distribution.presence("A").connections, 2);
  assert.equal(distribution.presence("A").modules.programs, undefined);
});

test("retries failed pages and resumes from the subscriber's cursor after reconnect", async () => {
  const distribution = createSmartDistribution();
  const stop = distribution.subscribe("A", "music", "S1", () => {});
  await assert.rejects(distribution.read("A", "music", "20", () => { throw Error("offline"); }), /offline/);
  stop();
  distribution.subscribe("A", "music", "S1", () => {});
  const resumed = await distribution.read("A", "music", "21", () => [{ sequence: "22" }]);
  assert.deepEqual(resumed, [{ sequence: "22" }]);
  stop(); // Cleanup from a previous connection cannot evict the new subscription.
  assert.equal(distribution.presence("A").connections, 1);
});

test("snapshot feeds share in-flight reads without retaining an old primary or crossing stations", async () => {
  const distribution = createSmartDistribution({ maxReads: 1 });
  const calls = [];
  const read = (station, feed) => distribution.readSnapshot(station, feed, () => {
    calls.push([station, feed]);
    return calls.length;
  });
  const weather = read("A", "tempo.xml");
  assert.equal(read("A", "tempo.xml"), weather);
  const onAir = read("A", "musica.xml");
  const other = read("B", "tempo.xml");
  await Promise.all([weather, onAir, other]);
  assert.deepEqual(calls, [["A", "musica.xml"], ["A", "tempo.xml"], ["B", "tempo.xml"]]);
  const before = read("A", "tempo.xml");
  distribution.publishSnapshot("A", "tempo.xml");
  const after = read("A", "tempo.xml");
  assert.notEqual(before, after);
  await Promise.all([before, after]);
  assert.equal(await read("A", "tempo.xml"), 6);
});

test("reports queued and active distribution reads only for the requested station", async () => {
  const distribution = createSmartDistribution({ maxReads: 1 });
  let finish;
  const first = distribution.readSnapshot("A", "musica.xml", () => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  await Promise.resolve();
  const sameStation = distribution.readSnapshot("A", "tempo.xml", () => "weather");
  const otherStation = distribution.readSnapshot("B", "tempo.xml", () => "weather");
  assert.deepEqual(distribution.activity("A"), { queuedReads: 1, activeReads: 1 });
  assert.deepEqual(distribution.activity("B"), { queuedReads: 1, activeReads: 0 });
  finish("track");
  await Promise.all([first, sameStation, otherStation]);
  await Promise.resolve();
  assert.deepEqual(distribution.activity("A"), { queuedReads: 0, activeReads: 0 });
  assert.deepEqual(distribution.activity("B"), { queuedReads: 0, activeReads: 0 });
});

test("continuous music traffic cannot starve queued program and script reads", async () => {
  const distribution = createSmartDistribution({ maxReads: 1, priorityBurst: 2 });
  const calls = [];
  distribution.subscribe("A", "programs", "P", () => {});
  distribution.subscribe("A", "scripts", "P", () => {});
  distribution.subscribe("A", "music", "P", () => {});
  const read = (stream, cursor) => distribution.read("A", stream, cursor, () => calls.push(stream));
  const work = [read("programs", "0"), read("scripts", "0"), ...Array.from({ length: 6 }, (_, i) => read("music", String(i)))];
  await Promise.all(work);
  assert.deepEqual(calls, ["music", "music", "programs", "music", "music", "scripts", "music", "music"]);
});

test("bounds waiting reads and permits a failed queue admission to be retried", async () => {
  const distribution = createSmartDistribution({ maxReads: 1, maxQueued: 1 });
  let release;
  const first = distribution.readSnapshot("A", "first", () => new Promise(resolve => { release = resolve; }));
  await Promise.resolve();
  await Promise.resolve();
  const waiting = distribution.readSnapshot("A", "second", () => "second");
  await assert.rejects(distribution.readSnapshot("B", "third", () => "third"), /distribution_queue_full/);
  release("first");
  await Promise.all([first, waiting]);
  assert.equal(await distribution.readSnapshot("B", "third", () => "third"), "third");
});

test("a secondary is up to date only after it confirmed; music never counts", async () => {
  const distribution = createSmartDistribution();
  const off = distribution.subscribe("t", "commercial", "s1", () => {});
  distribution.subscribe("t", "music", "s1", () => {});
  assert.deepEqual(distribution.delivered("t", "s1"), { sending: false, receivedAt: null });
  distribution.publish("t", "music");
  assert.equal(distribution.delivered("t", "s1").sending, false);
  distribution.publish("t", "commercial");
  assert.equal(distribution.delivered("t", "s1").sending, true);
  distribution.received("t", "commercial", "s1");
  assert.equal(distribution.delivered("t", "s1").sending, false);
  assert.ok(distribution.delivered("t", "s1").receivedAt > 0);
  distribution.publish("t", "commercial"); off();
  assert.equal(distribution.delivered("t", "s1").sending, false);
});
