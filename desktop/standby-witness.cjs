// Workstation witness for the automatic takeover rule. It probes the paired
// primary (A) on the LAN and, only after repeated failures while the standby (B)
// answers, sends B a fresh attestation. Internet reachability is never used.
const MIN_PROBES = 3;
const MIN_DOWN_MS = 20_000;

function createStandbyWitness({
  probePrimary, standbyFetch, standbyUrl, deviceKey, tracker, onTakeover = () => {},
  minProbes = MIN_PROBES, minDownMs = MIN_DOWN_MS, now = Date.now,
}) {
  if (minProbes < MIN_PROBES || minDownMs < MIN_DOWN_MS) throw Error("invalid_witness_threshold");
  let failures = 0, downSince = null, running = false, done = false;
  const auth = { authorization: `Bearer ${deviceKey}`, "content-type": "application/json" };
  const call = async (route, options = {}) => {
    const response = await standbyFetch(new URL(route, standbyUrl), {
      ...options, headers: { ...auth, ...options.headers }, signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, json: await response.json().catch(() => null) };
  };
  async function tick() {
    if (running || done) return { state: done ? "takeover" : "busy" };
    running = true;
    try {
      if (await probePrimary().catch(() => false)) {
        failures = 0; downSince = null;
        return { state: "primary_ok" };
      }
      failures += 1;
      downSince ??= now();
      if (failures < minProbes || now() - downSince < minDownMs) return { state: "primary_unreachable", failures };
      const offer = await call("/v1/takeover/nonce").catch(() => null);
      if (offer?.status !== 200 || !offer.json?.nonce) return { state: "standby_unreachable", failures };
      const known = tracker.epoch;
      const sourceEpoch = offer.json.sourceEpoch;
      // The standby must hold the epoch this workstation last saw on A.
      if (!sourceEpoch || (known && BigInt(known) > BigInt(sourceEpoch))) return { state: "standby_behind", failures };
      const result = await call("/v1/takeover/attest", {
        method: "POST",
        body: JSON.stringify({ attestation: {
          nonce: offer.json.nonce, sourceEpoch, sourceFingerprint: offer.json.sourceFingerprint,
          probes: failures, downForMs: now() - downSince,
        } }),
      });
      if (![200, 201].includes(result.status) || !result.json?.record) {
        return { state: "takeover_refused", error: result.json?.error ?? "unknown", failures };
      }
      tracker.adopt(result.json.record, result.json.epoch);
      done = true;
      await onTakeover(result.json);
      return { state: "takeover", epoch: result.json.epoch };
    } finally {
      running = false;
    }
  }
  let timer;
  return {
    tick,
    start(intervalMs = 5000) { timer = setInterval(() => { tick().catch(() => {}); }, intervalMs); timer.unref?.(); },
    stop() { clearInterval(timer); },
  };
}

module.exports = { createStandbyWitness, MIN_PROBES, MIN_DOWN_MS };
