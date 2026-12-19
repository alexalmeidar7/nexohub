// Highest authority epoch this workstation has observed, plus the successor's
// takeover proof when one exists. Every LAN request carries both, so a former
// writer that comes back learns it was replaced and fences itself.
const epochPattern = /^[1-9]\d{0,18}$/;

function createEpochTracker() {
  let epoch = null;
  let takeover = null;
  const raise = value => {
    if (typeof value === "string" && epochPattern.test(value) && (epoch === null || BigInt(value) > BigInt(epoch))) epoch = value;
  };
  return {
    get epoch() { return epoch; },
    get takeover() { return takeover; },
    observe(headers) {
      const read = name => typeof headers?.get === "function" ? headers.get(name) : headers?.[name];
      raise(read("x-housemix-epoch"));
      raise(read("x-housemix-superseded-by"));
    },
    adopt(record, nextEpoch) {
      if (!record?.takeover || !record.proof?.transfer) return;
      takeover = record;
      raise(nextEpoch);
    },
    restore(state) {
      if (state?.takeover) takeover = state.takeover;
      raise(state?.epoch);
    },
    snapshot() { return { epoch, takeover }; },
    headers() {
      const out = {};
      if (epoch) out["x-housemix-epoch"] = epoch;
      if (takeover) out["x-housemix-takeover"] = Buffer.from(JSON.stringify(takeover)).toString("base64url");
      return out;
    },
  };
}

const shared = createEpochTracker();
module.exports = { createEpochTracker, authorityEpoch: shared };
