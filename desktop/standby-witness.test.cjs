const assert = require("node:assert/strict");
const { createStandbyWitness } = require("./standby-witness.cjs");
const { createEpochTracker } = require("./authority-epoch.cjs");
const { validStandby } = require("./witness-controller.cjs");

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

(async () => {
  let clock = 1_000_000, primaryUp = true, nonceCalls = 0, sent = null, standbyUp = true;
  const tracker = createEpochTracker();
  tracker.observe({ "x-housemix-epoch": "1" });
  const standbyFetch = async (url, options) => {
    if (!standbyUp) throw Object.assign(new Error("down"), { code: "ECONNREFUSED" });
    assert.equal(options.headers.authorization, "Bearer " + "k".repeat(43));
    if (url.pathname === "/v1/takeover/nonce") { nonceCalls++; return json(200, { nonce: "n".repeat(43), sourcePlan: "A", sourceEpoch: "1", sourceFingerprint: "f".repeat(64) }); }
    sent = JSON.parse(options.body);
    return json(201, { epoch: "2", plan: "B", record: { takeover: true, proof: { transfer: { from: "A", to: "B", epoch: "1" } }, attestation: {} } });
  };
  let takeovers = 0;
  const witness = createStandbyWitness({
    probePrimary: async () => primaryUp, standbyFetch, standbyUrl: new URL("https://192.168.0.20:8790/"),
    deviceKey: "k".repeat(43), tracker, now: () => clock, onTakeover: () => { takeovers++; },
  });
  assert.throws(() => createStandbyWitness({ probePrimary: async () => true, minProbes: 1, tracker }), /invalid_witness_threshold/);

  assert.equal((await witness.tick()).state, "primary_ok");
  primaryUp = false;
  assert.equal((await witness.tick()).state, "primary_unreachable");
  clock += 5_000; assert.equal((await witness.tick()).state, "primary_unreachable");
  // A recovers: counters reset, nothing is sent.
  primaryUp = true; clock += 5_000; assert.equal((await witness.tick()).state, "primary_ok");
  primaryUp = false;
  for (let i = 0; i < 3; i++) { clock += 5_000; assert.equal((await witness.tick()).state, "primary_unreachable"); }
  assert.equal(nonceCalls, 0, "no attestation before 20 s of continuous absence");
  // Standby unreachable too: no takeover, no state change.
  standbyUp = false; clock += 10_000;
  assert.equal((await witness.tick()).state, "standby_unreachable");
  standbyUp = true; clock += 5_000;
  const done = await witness.tick();
  assert.equal(done.state, "takeover");
  assert.equal(sent.attestation.sourceEpoch, "1");
  assert.ok(sent.attestation.probes >= 3 && sent.attestation.downForMs >= 20_000);
  assert.equal(tracker.epoch, "2");
  assert.ok(tracker.headers()["x-housemix-takeover"]);
  assert.equal(takeovers, 1);
  assert.equal((await witness.tick()).state, "takeover");
  assert.equal(takeovers, 1);
  console.log("PASS witness attests only after continuous LAN absence of A while B answers");

  // Workstation saw a newer epoch than the standby holds: never attest.
  const ahead = createEpochTracker(); ahead.observe({ "x-housemix-epoch": "3" });
  let t = 0;
  const behind = createStandbyWitness({ probePrimary: async () => false, standbyFetch, standbyUrl: new URL("https://192.168.0.20:8790/"),
    deviceKey: "k".repeat(43), tracker: ahead, now: () => t });
  for (let i = 0; i < 4; i++) { t += 10_000; await behind.tick(); }
  assert.equal((await behind.tick()).state, "standby_behind");
  console.log("PASS witness refuses a standby behind the observed epoch");

  const tracked = createEpochTracker();
  tracked.observe(new Headers({ "x-housemix-epoch": "5" })); tracked.observe({ "x-housemix-epoch": "4" });
  assert.equal(tracked.epoch, "5");
  tracked.observe({ "x-housemix-epoch": "abc" }); assert.equal(tracked.epoch, "5");
  assert.equal(validStandby({ certificate: "x", url: "https://192.168.0.2/", apiPort: 8787 }), null);
  assert.equal(validStandby({ certificate: "x", url: "https://8.8.8.8/", apiPort: 8787 }), null);
  console.log("PASS epoch tracker never lowers and standby profile requires LAN and certificate");
})().catch(error => { console.error(error); process.exitCode = 1; });
