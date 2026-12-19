const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { createWeatherReplica, weatherReplicaConfig } = require("./weather-replica.cjs");
const { snapshotMaxAge, validReplicaXml } = require("./xml-replica-policy.cjs");

const env = {
  HOUSEMIX_WEATHER_API_URL: "http://127.0.0.1:8080",
  HOUSEMIX_WEATHER_STATION: "alpha",
  HOUSEMIX_WEATHER_DEVICE_KEY: "x".repeat(43),
};
const xml = "<previsao><cidade>Alpha</cidade></previsao>";

test("weather transport requires HTTPS for private non-loopback targets", () => {
  assert.ok(weatherReplicaConfig(env));
  assert.ok(weatherReplicaConfig({ ...env, HOUSEMIX_WEATHER_API_URL: "https://192.168.1.8:8080" }));
  for (const endpoint of ["http://192.168.1.8:8080", "https://8.8.8.8", "https://x@y:8080", "http://127.0.0.1:8080/v1"]) {
    assert.throws(() => weatherReplicaConfig({ ...env, HOUSEMIX_WEATHER_API_URL: endpoint }));
  }
});

test("replica admits portable XML for the expected feed and rejects local paths and unlisted feeds", () => {
  assert.equal(validReplicaXml("roteiro.xml", "<?xml version=\"1.0\"?><programaExpress><roteiro/></programaExpress>"), true);
  assert.equal(validReplicaXml("quiz.xml", "<items><dados><pergunta>Exemplo</pergunta></dados></items>"), true);
  assert.equal(validReplicaXml("quiz.xml", "<items><enquete><pergunta>Exemplo</pergunta></enquete></items>"), false);
  assert.equal(validReplicaXml("cenarios-estudio.xml", "<cenarios_estudio><url>file:///temp/png</url></cenarios_estudio>"), false);
  assert.equal(validReplicaXml("broadcast.xml", "<items></items>"), false);
  const music = "<items><dados><musica_atual>Faixa</musica_atual><artista_atual>Artista</artista_atual><info_music>Curiosidade</info_music></dados></items>";
  assert.equal(validReplicaXml("musica.xml", music), true);
  assert.equal(validReplicaXml("musica.xml", music.replace("<dados>", "<dados><programa_nome>Programa</programa_nome>")), false);
  assert.equal(snapshotMaxAge("musica.xml"), 3000);
});

test("weather queue resumes with the same idempotency key after a lost response and restart", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "housemix-weather-test-"));
  const keys = [];
  let offline = true;
  const options = {
    config: weatherReplicaConfig(env), directory,
    encryption: { encryptString: s => Buffer.from(s, "utf8"), decryptString: b => b.toString("utf8") },
    transport: async (_url, request) => {
      assert.equal(request.redirect, "error");
      if (request.method === "GET") return Response.json({ xml, observed_at: new Date().toISOString() });
      const event = JSON.parse(request.body);
      keys.push(event.idempotency_key);
      if (offline) throw new Error("simulated lost response");
      return Response.json({ accepted: true, idempotency_key: event.idempotency_key });
    },
  };
  let replica = createWeatherReplica(options);
  try {
    assert.equal(await replica.publish("beta", xml), false);
    assert.equal(await replica.publish("alpha", xml), true);
    for (let n = 0; !keys.length && n < 100; n++) await delay(10);
    assert.equal(keys.length, 1);
    replica.stop();
    offline = false;
    replica = createWeatherReplica(options);
    for (let n = 0; keys.length < 2 && n < 100; n++) await delay(10);
    assert.deepEqual(keys, [keys[0], keys[0]]);
    assert.equal(await replica.read("alpha"), xml);
    assert.equal(await replica.read("beta"), null);
  } finally {
    replica.stop();
    await delay(50);
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("a permanent snapshot rejection is retained across restart without blocking later feeds", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "housemix-weather-rejection-"));
  const delivered = [];
  const options = {
    config: weatherReplicaConfig(env), directory,
    encryption: { encryptString: s => Buffer.from(s, "utf8"), decryptString: b => b.toString("utf8") },
    transport: async (_url, request) => {
      const item = JSON.parse(request.body);
      if (!item.filename) return Response.json({ error: "idempotency_conflict" }, { status: 409 });
      delivered.push(item.filename);
      return Response.json({ accepted: true, idempotency_key: item.idempotency_key });
    },
  };
  let replica = createWeatherReplica(options);
  try {
    await replica.publish("alpha", xml);
    await replica.publish("alpha", "<programaExpress><programa>Local</programa></programaExpress>", "roteiro.xml");
    for (let n = 0; !delivered.length && n < 100; n++) await delay(10);
    assert.deepEqual(delivered, ["roteiro.xml"]);
    assert.equal(replica.status().rejectedSnapshots, 1);
    const queueFile=path.join(directory,(await fs.readdir(directory)).find(name=>name.endsWith(".enc")));
    let persisted;
    for(let n=0;n<200;n++){
      persisted=JSON.parse(await fs.readFile(queueFile,"utf8"));
      if(persisted.items.length===0)break;
      await delay(10);
    }
    assert.deepEqual(persisted.items,[]);
    replica.stop();
    replica = createWeatherReplica(options);
    for (let n = 0; !replica.status().rejectedSnapshots && n < 100; n++) await delay(10);
    assert.equal(replica.status().rejectedSnapshots, 1);
    const files = await fs.readdir(directory);
    const queue = JSON.parse(await fs.readFile(path.join(directory, files.find(name => name.endsWith(".enc"))), "utf8"));
    assert.deepEqual(queue.items, []);
    assert.equal(queue.rejected[0].item.xml, xml);
    assert.equal(queue.rejected[0].status, 409);
  } finally {
    replica.stop();
    await delay(50);
    await fs.rm(directory, { recursive: true, force: true });
  }
});
